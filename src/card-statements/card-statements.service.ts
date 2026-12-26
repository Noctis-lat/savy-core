import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { splitLiabilityBalance } from "../common/utils/net-worth.util";
import { resolveTimeZone } from "../common/utils/timezone.util";
import type { CardStatement, Transaction } from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { UpdateCardStatementDto } from "./dto/card-statement.dto";
import {
	buildInstallmentDetail,
	type InstallmentDetail,
	type InstallmentPlanForDetail,
} from "./installment-billing.util";
import { computeStatementStatus, type StatementStatus } from "./statement-status.util";

/** A statement transaction; INSTALLMENT rows carry their plan summary. */
export type StatementTransaction = Transaction & { installment: InstallmentDetail | null };

/** Reconciliation fields read with every statement, for its summary. */
const RECONCILIATION_SUMMARY_INCLUDE = {
	reconciliation: { select: { bankBalance: true, computedBalance: true, adoptedAt: true } },
} as const;

type StatementWithReconciliation = CardStatement & {
	reconciliation?: {
		bankBalance: Prisma.Decimal;
		computedBalance: Prisma.Decimal;
		adoptedAt: Date | null;
	} | null;
};

/** Summary of the bank figures recorded for a statement (see StatementReconciliationModule). */
export interface StatementReconciliationSummary {
	isAdopted: boolean;
	/** Bank balance − computed balance snapshot. */
	balanceDifference: number;
}

/** Response shape with computed fields. */
export type CardStatementWithComputed = CardStatement & {
	status: StatementStatus;
	/** minPayment + the mensualidades billed on this statement (+ IVA of FRENCH MSCI interest). */
	minPaymentWithInstallments: number;
	isReconciled: boolean;
	reconciliation: StatementReconciliationSummary | null;
	/** max(-balance, 0): credit balance (saldo a favor) at the cut. */
	creditBalance: number;
};

@Injectable()
export class CardStatementsService {
	constructor(private readonly prisma: PrismaService) {}

	async findAllByProfile(
		profileId: string,
		filters?: {
			creditCardId?: string;
			isPaid?: boolean;
			sortBy?: "periodEnd" | "balance" | "createdAt";
			order?: "asc" | "desc";
		},
		timeZone?: string,
	): Promise<CardStatementWithComputed[]> {
		const sortBy = filters?.sortBy ?? "createdAt";
		const order = filters?.order ?? "desc";
		const statements = await this.prisma.cardStatement.findMany({
			where: {
				creditCard: {
					account: { profileId },
				},
				...(filters?.creditCardId ? { creditCardId: filters.creditCardId } : {}),
				...(filters?.isPaid !== undefined ? { isPaid: filters.isPaid } : {}),
			},
			orderBy: { [sortBy]: order },
			include: RECONCILIATION_SUMMARY_INCLUDE,
		});
		const installments = await this.installmentTotals(statements.map((s) => s.id));
		return statements.map((s) => this.toResponseDto(s, installments.get(s.id), timeZone));
	}

	async findOne(
		id: string,
		profileId: string,
		timeZone?: string,
	): Promise<CardStatementWithComputed> {
		return this.withInstallments(await this.findOwned(id, profileId), timeZone);
	}

	private async findOwned(id: string, profileId: string): Promise<StatementWithReconciliation> {
		const statement = await this.prisma.cardStatement.findFirst({
			where: {
				id,
				creditCard: { account: { profileId } },
			},
			include: RECONCILIATION_SUMMARY_INCLUDE,
		});
		if (!statement) {
			throw new NotFoundException("Card statement not found");
		}
		return statement;
	}

	/**
	 * Returns the transactions that compose a statement (installments, purchases,
	 * payments, commissions and interest charges), linked via Transaction.statementId
	 * at generation time.
	 *
	 * INSTALLMENT rows come first (by installment number, then date) and include an
	 * `installment` summary of their plan; every other row follows chronologically
	 * with `installment: null`. Plans, purchases and installment history are loaded
	 * in a single batch query (no N+1).
	 */
	async findTransactions(id: string, profileId: string): Promise<StatementTransaction[]> {
		await this.findOwned(id, profileId);
		const rows = await this.prisma.transaction.findMany({
			where: { statementId: id },
			orderBy: [{ date: "asc" }, { createdAt: "asc" }],
		});

		const installmentRows = rows.filter((r) => r.type === "INSTALLMENT");
		const otherRows = rows
			.filter((r) => r.type !== "INSTALLMENT")
			.map((r) => ({ ...r, installment: null }));
		if (installmentRows.length === 0) {
			return otherRows;
		}

		const plansById = await this.loadPlansForDetail(installmentRows);
		const detailed = installmentRows
			.map((r) => {
				const plan = r.installmentPlanId ? plansById.get(r.installmentPlanId) : undefined;
				return {
					...r,
					installment:
						plan && r.installmentNumber !== null
							? buildInstallmentDetail(r.installmentNumber, plan, r)
							: null,
				};
			})
			.sort(
				(a, b) =>
					(a.installmentNumber ?? 0) - (b.installmentNumber ?? 0) ||
					a.date.getTime() - b.date.getTime(),
			);

		return [...detailed, ...otherRows];
	}

	private async loadPlansForDetail(
		installmentRows: Transaction[],
	): Promise<Map<string, InstallmentPlanForDetail>> {
		const planIds = [
			...new Set(
				installmentRows
					.map((r) => r.installmentPlanId)
					.filter((planId): planId is string => planId !== null),
			),
		];
		const plans = await this.prisma.installmentPlan.findMany({
			where: { id: { in: planIds } },
			include: {
				transaction: {
					select: {
						id: true,
						description: true,
						amount: true,
						date: true,
						statement: { select: { isPaid: true } },
					},
				},
				installments: {
					select: { installmentNumber: true, statement: { select: { isPaid: true } } },
				},
			},
		});
		return new Map(plans.map((p) => [p.id, p]));
	}

	async update(
		id: string,
		profileId: string,
		dto: UpdateCardStatementDto,
		timeZone?: string,
	): Promise<CardStatementWithComputed> {
		await this.findOwned(id, profileId);
		const statement = await this.prisma.cardStatement.update({
			where: { id },
			data: dto,
			include: RECONCILIATION_SUMMARY_INCLUDE,
		});
		return this.withInstallments(statement, timeZone);
	}

	async remove(id: string, profileId: string): Promise<void> {
		await this.findOwned(id, profileId);
		await this.prisma.cardStatement.update({ where: { id }, data: { isActive: false } });
	}

	async activate(
		id: string,
		profileId: string,
		timeZone?: string,
	): Promise<CardStatementWithComputed> {
		await this.findOwned(id, profileId);
		const statement = await this.prisma.cardStatement.update({
			where: { id },
			data: { isActive: true },
			include: RECONCILIATION_SUMMARY_INCLUDE,
		});
		return this.withInstallments(statement, timeZone);
	}

	/**
	 * Only for manual statements without system rows. Deleting a generated or imported
	 * statement would unlink its interest, fees and installments (onDelete: SetNull),
	 * and the next generation would count and post them again.
	 */
	async removePermanent(id: string, profileId: string): Promise<void> {
		const statement = await this.findOwned(id, profileId);
		const systemRows = await this.prisma.transaction.count({
			where: {
				statementId: id,
				OR: [{ commissionType: { not: null } }, { type: "INSTALLMENT" }],
			},
		});
		if (statement.isGenerated || statement.isImported || systemRows > 0) {
			throw new BadRequestException(
				"Generated or imported statements cannot be permanently deleted; deactivate it instead",
			);
		}
		await this.prisma.cardStatement.delete({ where: { id } });
	}

	/**
	 * Sum of the INSTALLMENT rows (mensualidades) billed on each statement, plus the
	 * IVA billed on top of FRENCH MSCI interest (null on other rows).
	 */
	private async installmentTotals(statementIds: string[]): Promise<Map<string, Prisma.Decimal>> {
		if (statementIds.length === 0) {
			return new Map();
		}
		const rows = await this.prisma.transaction.groupBy({
			by: ["statementId"],
			where: { statementId: { in: statementIds }, type: "INSTALLMENT" },
			_sum: { amount: true, installmentIva: true },
		});
		return new Map(
			rows
				.filter((r) => r.statementId !== null)
				.map((r) => [
					r.statementId as string,
					new Prisma.Decimal(r._sum.amount ?? 0).add(r._sum.installmentIva ?? 0),
				]),
		);
	}

	private async withInstallments(
		statement: StatementWithReconciliation,
		timeZone?: string,
	): Promise<CardStatementWithComputed> {
		const installments = await this.installmentTotals([statement.id]);
		return this.toResponseDto(statement, installments.get(statement.id), timeZone);
	}

	private toResponseDto(
		{ reconciliation, ...statement }: StatementWithReconciliation,
		installments: Prisma.Decimal = new Prisma.Decimal(0),
		timeZone?: string,
	): CardStatementWithComputed {
		return {
			...statement,
			isReconciled: Boolean(reconciliation),
			reconciliation: reconciliation
				? {
						isAdopted: reconciliation.adoptedAt !== null,
						balanceDifference: new Prisma.Decimal(reconciliation.bankBalance)
							.sub(reconciliation.computedBalance)
							.toNumber(),
					}
				: null,
			// The due day ends at local midnight of the owner's profile timezone
			status: computeStatementStatus(statement, new Date(), resolveTimeZone(timeZone)),
			minPaymentWithInstallments: new Prisma.Decimal(statement.minPayment)
				.add(installments)
				.toNumber(),
			creditBalance: splitLiabilityBalance(statement.balance).creditInFavor,
		};
	}
}
