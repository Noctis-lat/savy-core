import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import {
	compareLocalDates,
	type LocalDate,
	localDateInMonth,
	parseIsoLocalDate,
	resolveTimeZone,
	toLocalDate,
	wallClockMs,
	zonedInstant,
} from "../common/utils/timezone.util";
import type { CardStatement, StatementReconciliation } from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { TransactionsService } from "../transactions/transactions.service";
import type {
	StatementReconciliationResponseDto,
	UpsertStatementReconciliationDto,
} from "./dto/statement-reconciliation.dto";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

const DAY_MS = 24 * 60 * 60 * 1000;

type Db = Prisma.TransactionClient | PrismaService;

type OwnedStatement = CardStatement & { creditCard: { accountId: string; cutDay: number } };

/**
 * Statement reconciliation: the user records the real bank figures of a generated
 * cut and Savy shows the per-field differences against a snapshot of the figures it
 * computed. The statement balance is never adjusted: a balance difference caused by
 * movements is fixed by recording the missing movement.
 *
 * Adoption copies the bank PNGI, minimum payment and due date onto the statement, so
 * they drive its status, the payments applied to it and the next period (interest
 * trigger, late fee). Only the latest active statement of the card can be adopted or
 * restored: later cuts were generated from the figures in place.
 */
@Injectable()
export class StatementReconciliationService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly statementGeneration: StatementGenerationService,
		private readonly transactions: TransactionsService,
	) {}

	async findOne(
		statementId: string,
		profileId: string,
		timeZone?: string,
	): Promise<StatementReconciliationResponseDto> {
		await this.findOwnedStatement(this.prisma, statementId, profileId);
		const reconciliation = await this.findReconciliation(this.prisma, statementId);
		return toResponseDto(reconciliation, resolveTimeZone(timeZone));
	}

	/**
	 * Creates or replaces the bank figures of an active generated statement. The
	 * computed snapshot is taken on create and kept on replace. Rejected while the
	 * figures are adopted: undo the adoption first, so the snapshot and the statement
	 * never disagree about which figures drive it.
	 *
	 * A concurrent first PUT that creates the row between this request's read and its
	 * create fails it with a unique violation (P2002). The failed statement aborts the
	 * Postgres transaction, so the whole transaction is retried once: it then finds the
	 * row and replaces it.
	 */
	async upsert(
		statementId: string,
		profileId: string,
		dto: UpsertStatementReconciliationDto,
		timeZone?: string,
	): Promise<StatementReconciliationResponseDto> {
		assertBankFigures(dto);
		const zone = resolveTimeZone(timeZone);
		try {
			return await this.upsertOnce(statementId, profileId, dto, zone);
		} catch (error) {
			if (!isUniqueViolation(error)) {
				throw error;
			}
			return this.upsertOnce(statementId, profileId, dto, zone);
		}
	}

	/**
	 * Locks the card account (like adopt/undo) before reading `adoptedAt`, so a replace
	 * never interleaves with an adoption of the same statement.
	 */
	private upsertOnce(
		statementId: string,
		profileId: string,
		dto: UpsertStatementReconciliationDto,
		zone: string,
	): Promise<StatementReconciliationResponseDto> {
		return this.prisma.$transaction(async (tx) => {
			const owned = await this.findOwnedStatement(tx, statementId, profileId);
			await lockCardAccount(tx, owned.creditCard.accountId);
			const statement = await this.findOwnedStatement(tx, statementId, profileId);
			assertReconcilable(statement);
			const existing = await tx.statementReconciliation.findUnique({ where: { statementId } });
			if (existing?.adoptedAt) {
				throw new BadRequestException(
					"The bank figures of this statement are adopted; undo the adoption before replacing them",
				);
			}
			const bank = {
				bankBalance: new Decimal(dto.balance),
				bankNoInterestPayment: new Decimal(dto.noInterestPayment),
				bankMinPayment: new Decimal(dto.minPayment),
				bankPaymentDueDate: await this.bankDueDate(tx, statement, dto.paymentDueDate, zone),
				bankInterestAmount: optionalDecimal(dto.interestAmount),
				bankInterestIva: optionalDecimal(dto.interestIva),
				bankFees: optionalDecimal(dto.fees),
				notes: dto.notes ?? null,
			};
			const saved = existing
				? await tx.statementReconciliation.update({ where: { id: existing.id }, data: bank })
				: await tx.statementReconciliation.create({
						data: { statementId, ...bank, ...computedSnapshot(statement) },
					});
			return toResponseDto(saved, zone);
		});
	}

	/**
	 * Adopts the bank PNGI, minimum payment and due date: the statement takes them (its
	 * balance and interest are untouched) and its payments are re-applied from scratch
	 * against the new PNGI. The computed snapshot is refreshed from the statement right
	 * before adoption, so undo restores exactly the figures that were replaced.
	 */
	async adopt(
		statementId: string,
		profileId: string,
		timeZone?: string,
	): Promise<StatementReconciliationResponseDto> {
		return this.prisma.$transaction(async (tx) => {
			const { statement, reconciliation } = await this.lockLatest(tx, statementId, profileId);
			if (reconciliation.adoptedAt) {
				throw new BadRequestException("The bank figures of this statement are already adopted");
			}
			const adopted = await tx.statementReconciliation.update({
				where: { id: reconciliation.id },
				data: { ...computedSnapshot(statement), adoptedAt: new Date(Date.now()) },
			});
			await tx.cardStatement.update({
				where: { id: statement.id },
				data: {
					noInterestPayment: reconciliation.bankNoInterestPayment,
					minPayment: reconciliation.bankMinPayment,
					paymentDueDate: reconciliation.bankPaymentDueDate,
				},
			});
			await this.transactions.reapplyStatementPayments(tx, statement.id);
			return toResponseDto(adopted, resolveTimeZone(timeZone));
		});
	}

	/** Restores the computed PNGI, minimum payment and due date and re-applies the payments. */
	async undoAdopt(
		statementId: string,
		profileId: string,
		timeZone?: string,
	): Promise<StatementReconciliationResponseDto> {
		return this.prisma.$transaction(async (tx) => {
			const { statement, reconciliation } = await this.lockLatest(tx, statementId, profileId);
			if (!reconciliation.adoptedAt) {
				throw new BadRequestException("The bank figures of this statement are not adopted");
			}
			await tx.cardStatement.update({
				where: { id: statement.id },
				data: {
					noInterestPayment: reconciliation.computedNoInterestPayment,
					minPayment: reconciliation.computedMinPayment,
					paymentDueDate: reconciliation.computedPaymentDueDate,
				},
			});
			const restored = await tx.statementReconciliation.update({
				where: { id: reconciliation.id },
				data: { adoptedAt: null },
			});
			await this.transactions.reapplyStatementPayments(tx, statement.id);
			return toResponseDto(restored, resolveTimeZone(timeZone));
		});
	}

	/**
	 * Generates the card's missing statements first, then requires the statement to be
	 * the latest active one of its card. Locks the card account like every balance-moving
	 * write, so no payment is applied concurrently while its payments are re-applied.
	 */
	private async lockLatest(
		tx: Prisma.TransactionClient,
		statementId: string,
		profileId: string,
	): Promise<{ statement: CardStatement; reconciliation: StatementReconciliation }> {
		const owned = await this.findOwnedStatement(tx, statementId, profileId);
		const accountId = owned.creditCard.accountId;
		await lockCardAccount(tx, accountId);
		await this.statementGeneration.generateForAccount(tx, accountId);
		const statement = await this.findOwnedStatement(tx, statementId, profileId);
		assertReconcilable(statement);
		const latest = await tx.cardStatement.findFirst({
			where: { creditCardId: statement.creditCardId, isActive: true },
			orderBy: { periodEnd: "desc" },
			select: { id: true },
		});
		if (latest?.id !== statement.id) {
			throw new BadRequestException(
				"Only the latest statement of the card can adopt or restore figures: later cuts were generated from the figures in place",
			);
		}
		const reconciliation = await this.findReconciliation(tx, statementId);
		return { statement, reconciliation };
	}

	/**
	 * Deletes the bank figures; rejected while they are adopted (undo first). Locks the
	 * card account before reading `adoptedAt`, like adopt/undo.
	 */
	async remove(statementId: string, profileId: string): Promise<void> {
		await this.prisma.$transaction(async (tx) => {
			const owned = await this.findOwnedStatement(tx, statementId, profileId);
			await lockCardAccount(tx, owned.creditCard.accountId);
			const reconciliation = await this.findReconciliation(tx, statementId);
			if (reconciliation.adoptedAt) {
				throw new BadRequestException(
					"The bank figures of this statement are adopted; undo the adoption before deleting them",
				);
			}
			await tx.statementReconciliation.delete({ where: { id: reconciliation.id } });
		});
	}

	private async findOwnedStatement(
		db: Db,
		statementId: string,
		profileId: string,
	): Promise<OwnedStatement> {
		const statement = await db.cardStatement.findFirst({
			where: { id: statementId, creditCard: { account: { profileId } } },
			include: { creditCard: { select: { accountId: true, cutDay: true } } },
		});
		if (!statement) {
			throw new NotFoundException("Card statement not found");
		}
		return statement;
	}

	private async findReconciliation(db: Db, statementId: string): Promise<StatementReconciliation> {
		const reconciliation = await db.statementReconciliation.findUnique({
			where: { statementId },
		});
		if (!reconciliation) {
			throw new NotFoundException("Statement reconciliation not found");
		}
		return reconciliation;
	}

	/**
	 * Start of the local due day (generation's convention), after the cut and before the
	 * next cut: the next active statement's cut when one exists (it may follow an older
	 * cut day), otherwise the next cut computed from the card's current cut day.
	 */
	private async bankDueDate(
		tx: Prisma.TransactionClient,
		statement: OwnedStatement,
		value: string,
		timeZone: string,
	): Promise<Date> {
		const due = parseIsoLocalDate(value);
		if (!due) {
			throw new BadRequestException("paymentDueDate must be a valid YYYY-MM-DD date");
		}
		const cut = toLocalDate(statement.periodEnd, timeZone);
		const next = await tx.cardStatement.findFirst({
			where: {
				creditCardId: statement.creditCardId,
				isActive: true,
				periodEnd: { gt: statement.periodEnd },
			},
			orderBy: { periodEnd: "asc" },
			select: { periodEnd: true },
		});
		const nextCut = next
			? toLocalDate(next.periodEnd, timeZone)
			: localDateInMonth(cut.year, cut.month + 1, statement.creditCard.cutDay);
		if (compareLocalDates(due, cut) <= 0 || compareLocalDates(due, nextCut) >= 0) {
			throw new BadRequestException(
				"paymentDueDate must be after the statement cut and before the next cut",
			);
		}
		return zonedInstant(due, timeZone);
	}
}

/** Row lock on the card account shared by every balance-moving and reconciliation write. */
async function lockCardAccount(tx: Prisma.TransactionClient, accountId: string): Promise<void> {
	await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${accountId} FOR UPDATE`;
}

/** Cross-field rules of the bank figures (the DTO validates each field alone). */
function assertBankFigures(dto: UpsertStatementReconciliationDto): void {
	if (new Decimal(dto.minPayment).gt(dto.noInterestPayment)) {
		throw new BadRequestException("minPayment cannot exceed noInterestPayment");
	}
	if (dto.interestIva !== undefined && dto.interestAmount === undefined) {
		throw new BadRequestException("interestIva requires interestAmount");
	}
}

function isUniqueViolation(error: unknown): boolean {
	return (
		typeof error === "object" &&
		error !== null &&
		"code" in error &&
		(error as { code: unknown }).code === "P2002"
	);
}

/**
 * Only active generated statements are reconciled. Imported statements already hold
 * the bank figures, and manual ones have no computed figures to compare.
 */
function assertReconcilable(statement: CardStatement): void {
	if (!statement.isActive) {
		throw new BadRequestException("Inactive statements cannot be reconciled");
	}
	if (statement.isImported) {
		throw new BadRequestException("Imported statements already hold the bank figures");
	}
	if (!statement.isGenerated) {
		throw new BadRequestException("Only generated statements can be reconciled");
	}
}

function computedSnapshot(statement: CardStatement) {
	return {
		computedBalance: statement.balance,
		computedNoInterestPayment: statement.noInterestPayment,
		computedMinPayment: statement.minPayment,
		computedPaymentDueDate: statement.paymentDueDate,
		computedInterestAmount: statement.interestAmount,
	};
}

function optionalDecimal(value: number | undefined): Decimal | null {
	return value === undefined ? null : new Decimal(value);
}

function toNumber(value: Decimal | null): number | null {
	return value === null ? null : new Decimal(value).toNumber();
}

function difference(bank: Decimal, computed: Decimal): number {
	return new Decimal(bank).sub(computed).toNumber();
}

/**
 * Local calendar date of a stored due date. Due dates stored before the
 * profile-timezone change hold 00:00Z, which is the previous local day west of UTC:
 * those keep their UTC calendar date.
 */
function dueLocalDate(date: Date, timeZone: string): LocalDate {
	const legacy = date.getTime() % DAY_MS === 0 && wallClockMs(date, timeZone) % DAY_MS !== 0;
	return legacy
		? { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
		: toLocalDate(date, timeZone);
}

function toResponseDto(
	r: StatementReconciliation,
	timeZone: string,
): StatementReconciliationResponseDto {
	const bankInterest =
		r.bankInterestAmount === null
			? null
			: new Decimal(r.bankInterestAmount).add(r.bankInterestIva ?? 0);
	return {
		id: r.id,
		statementId: r.statementId,
		bank: {
			balance: new Decimal(r.bankBalance).toNumber(),
			noInterestPayment: new Decimal(r.bankNoInterestPayment).toNumber(),
			minPayment: new Decimal(r.bankMinPayment).toNumber(),
			paymentDueDate: r.bankPaymentDueDate,
			interestAmount: toNumber(r.bankInterestAmount),
			interestIva: toNumber(r.bankInterestIva),
			fees: toNumber(r.bankFees),
		},
		computed: {
			balance: new Decimal(r.computedBalance).toNumber(),
			noInterestPayment: new Decimal(r.computedNoInterestPayment).toNumber(),
			minPayment: new Decimal(r.computedMinPayment).toNumber(),
			paymentDueDate: r.computedPaymentDueDate,
			interestAmount: new Decimal(r.computedInterestAmount).toNumber(),
		},
		differences: {
			balance: difference(r.bankBalance, r.computedBalance),
			noInterestPayment: difference(r.bankNoInterestPayment, r.computedNoInterestPayment),
			minPayment: difference(r.bankMinPayment, r.computedMinPayment),
			paymentDueDays:
				r.computedPaymentDueDate === null
					? null
					: compareLocalDates(
							dueLocalDate(r.bankPaymentDueDate, timeZone),
							dueLocalDate(r.computedPaymentDueDate, timeZone),
						) / DAY_MS,
			interestAmount:
				bankInterest === null ? null : bankInterest.sub(r.computedInterestAmount).toNumber(),
		},
		notes: r.notes,
		isAdopted: r.adoptedAt !== null,
		adoptedAt: r.adoptedAt,
		createdAt: r.createdAt,
		updatedAt: r.updatedAt,
	};
}
