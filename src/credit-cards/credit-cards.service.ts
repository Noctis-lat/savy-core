import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { formatMoney, roundMoney } from "../common/utils/money.util";
import { computeNetWorth, splitLiabilityBalance } from "../common/utils/net-worth.util";
import {
	compareLocalDates,
	parseIsoLocalDate,
	resolveTimeZone,
	toLocalDate,
	zonedInstant,
} from "../common/utils/timezone.util";
import type { Account, CreditCard } from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { CreditCalculationService } from "./calculations/credit-calculation.service";
import { calculatePaymentDueDays, nextCutDate } from "./calculations/payment-due-days.util";
import { CreateCreditCardDto, UpdateCreditCardDto } from "./dto/credit-card.dto";
import { importOpeningStatement } from "./opening-statement";

const Decimal = Prisma.Decimal;

/** Decimal total as a number in whole cents, normalizing -0 to 0. */
function toAmount(value: Prisma.Decimal): number {
	const rounded = roundMoney(value).toNumber();
	return rounded === 0 ? 0 : rounded;
}

/** Card account plus its profile timezone: cycle dates are local dates of the profile. */
const ACCOUNT_WITH_TIMEZONE = { include: { profile: { select: { timezone: true } } } } as const;
type AccountWithTimezone = Account & { profile?: { timezone: string } | null };

/**
 * Response shape with computed fields (availableCredit, currentBalance, debt,
 * creditBalance, cycle dates).
 */
export interface CreditCardWithComputed extends Omit<CreditCard, "paymentDay"> {
	account?: Account;
	paymentAccount?: Account | null;
	/** creditLimit - balance, uncapped: includes the credit balance (saldo a favor). */
	availableCredit: number;
	/** Signed account balance: positive = owed, negative = saldo a favor. */
	currentBalance: number;
	/** max(balance, 0). */
	debt: number;
	/** max(-balance, 0): saldo a favor. */
	creditBalance: number;
	nextPaymentDueDate: Date | null;
	currentCycleCutDate: Date;
	currentCyclePaymentDueDate: Date;
}

/** Aggregated info across all credit cards for a profile. */
export interface CreditCardInfo {
	totalAvailableCredit: number;
	totalNoInterestPayment: number;
	totalMinPayment: number;
	/** Σ debt of each card: a card in favor never offsets another card's debt. */
	totalDebt: number;
	/** Σ creditBalance of each card. */
	totalCreditBalance: number;
	total: number;
}

export interface CreditCardPaginatedResult {
	data: CreditCardWithComputed[];
	info: CreditCardInfo;
	page: number;
	perPage: number;
	total: number;
	totalPages: number;
}

const LIMIT_EFFECTIVE_DATE_WITHOUT_CHANGE =
	"creditLimitEffectiveDate requires a creditLimit different from the current one";

@Injectable()
export class CreditCardsService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly calculationService: CreditCalculationService,
	) {}

	async findAllByProfile(
		profileId: string,
		filters?: {
			sortBy?: "createdAt" | "creditLimit";
			order?: "asc" | "desc";
			page?: number;
			perPage?: number;
			search?: string;
			isActive?: boolean;
			bankId?: string;
			hasUnpaidStatement?: boolean;
		},
	): Promise<CreditCardPaginatedResult> {
		const sortBy = filters?.sortBy ?? "createdAt";
		const order = filters?.order ?? "desc";
		const page = filters?.page ?? 1;
		const perPage = filters?.perPage ?? 10;

		const where = {
			...(filters?.search
				? { name: { contains: filters.search, mode: "insensitive" as const } }
				: {}),
			account: {
				profileId,
				...(filters?.isActive !== undefined ? { isActive: filters.isActive } : {}),
				...(filters?.bankId ? { bankId: filters.bankId } : {}),
			},
			...(filters?.hasUnpaidStatement === true
				? { statements: { some: { isPaid: false } } }
				: filters?.hasUnpaidStatement === false
					? { statements: { none: { isPaid: false } } }
					: {}),
		};

		const cards = await this.prisma.creditCard.findMany({
			where,
			include: { account: ACCOUNT_WITH_TIMEZONE, paymentAccount: true },
			orderBy: { [sortBy]: order },
		});

		const total = cards.length;

		if (total === 0) {
			return {
				data: [],
				info: {
					totalAvailableCredit: 0,
					totalNoInterestPayment: 0,
					totalMinPayment: 0,
					totalDebt: 0,
					totalCreditBalance: 0,
					total: 0,
				},
				page,
				perPage,
				total: 0,
				totalPages: 1,
			};
		}

		// Batch-fetch latest unpaid statement per card (eliminates N+1)
		const cardIds = cards.map((c) => c.id);
		const unpaidStatements = await this.prisma.cardStatement.findMany({
			where: { creditCardId: { in: cardIds }, isPaid: false },
			orderBy: { periodEnd: "desc" },
			select: {
				creditCardId: true,
				paymentDueDate: true,
				noInterestPayment: true,
				minPayment: true,
			},
		});

		// Keep only the latest unpaid statement per card (already ordered by periodEnd desc)
		const latestUnpaidByCard = new Map<string, (typeof unpaidStatements)[number]>();
		for (const stmt of unpaidStatements) {
			if (!latestUnpaidByCard.has(stmt.creditCardId)) {
				latestUnpaidByCard.set(stmt.creditCardId, stmt);
			}
		}

		const cardsWithAccount = cards as unknown as Array<
			CreditCard & { account: AccountWithTimezone; paymentAccount: Account | null }
		>;

		// Compute info from ALL cards. Debt and credit balance are split per card
		// (computeNetWorth), so a card in favor never offsets another card's debt.
		// Summed as Decimal and converted once, so float drift never reaches the response.
		let totalAvailableCredit = new Decimal(0);
		let totalNoInterestPayment = new Decimal(0);
		let totalMinPayment = new Decimal(0);
		const { debt: totalDebt, creditInFavor: totalCreditBalance } = computeNetWorth(
			cardsWithAccount.map((c) => ({ type: "CREDIT" as const, balance: c.account.balance })),
		);

		for (const c of cardsWithAccount) {
			const creditLimit = new Decimal(c.creditLimit.toString());
			const balance = new Decimal(c.account.balance.toString());
			totalAvailableCredit = totalAvailableCredit.add(creditLimit.sub(balance));
			const stmt = latestUnpaidByCard.get(c.id);
			if (stmt) {
				totalNoInterestPayment = totalNoInterestPayment.add(stmt.noInterestPayment.toString());
				totalMinPayment = totalMinPayment.add(stmt.minPayment.toString());
			}
		}

		// Paginate
		const start = (page - 1) * perPage;
		const pageCards = cardsWithAccount.slice(start, start + perPage);
		const data = pageCards.map((c) =>
			this.toResponseDto(c, c.account, latestUnpaidByCard.get(c.id) ?? null),
		);

		return {
			data,
			info: {
				totalAvailableCredit: toAmount(totalAvailableCredit),
				totalNoInterestPayment: toAmount(totalNoInterestPayment),
				totalMinPayment: toAmount(totalMinPayment),
				totalDebt,
				totalCreditBalance,
				total,
			},
			page,
			perPage,
			total,
			totalPages: Math.ceil(total / perPage) || 1,
		};
	}

	async findOne(id: string, profileId: string): Promise<CreditCardWithComputed> {
		const card = await this.prisma.creditCard.findFirst({
			where: { id, account: { profileId } },
			include: { account: ACCOUNT_WITH_TIMEZONE, paymentAccount: true },
		});
		if (!card) {
			throw new NotFoundException("Credit card not found");
		}

		const latestUnpaid = await this.prisma.cardStatement.findFirst({
			where: { creditCardId: card.id, isPaid: false },
			orderBy: { periodEnd: "desc" },
			select: { paymentDueDate: true, noInterestPayment: true, minPayment: true },
		});

		return this.toResponseDto(
			card as unknown as CreditCard & { account: Account },
			card.account,
			latestUnpaid,
		);
	}

	async findByAccount(accountId: string, profileId: string): Promise<CreditCardWithComputed> {
		const card = await this.prisma.creditCard.findUnique({
			where: { accountId },
			include: { account: ACCOUNT_WITH_TIMEZONE, paymentAccount: true },
		});
		if (!card || card.account.profileId !== profileId) {
			throw new NotFoundException("Credit card not found for this account");
		}

		const latestUnpaid = await this.prisma.cardStatement.findFirst({
			where: { creditCardId: card.id, isPaid: false },
			orderBy: { periodEnd: "desc" },
			select: { paymentDueDate: true, noInterestPayment: true, minPayment: true },
		});

		return this.toResponseDto(
			card as unknown as CreditCard & { account: Account },
			card.account,
			latestUnpaid,
		);
	}

	async create(profileId: string, dto: CreateCreditCardDto): Promise<CreditCardWithComputed> {
		const account = await this.validateAccount(dto.accountId, profileId);

		const existing = await this.prisma.creditCard.findUnique({
			where: { accountId: dto.accountId },
			select: { id: true },
		});
		if (existing) {
			throw new BadRequestException("This account already has a credit card associated");
		}

		if (dto.paymentAccountId) {
			await this.validatePaymentAccount(dto.paymentAccountId, profileId, dto.accountId);
		}
		this.validateAnnualFee(dto.annualFee ?? 0, dto.annualFeeMonth ?? null);

		// Entity-superior: the card takes its identity from the account once, then owns it.
		// paymentDay is converted to the paymentDueDays offset and not persisted.
		const timeZone = resolveTimeZone(account.profile?.timezone);
		const { lastStatement } = dto;
		const card = lastStatement
			? await this.prisma.$transaction(async (tx) => {
					const created = await this.createCard(tx, dto, account, timeZone);
					await importOpeningStatement(
						tx,
						lastStatement,
						{ card: created, account, timeZone },
						this.calculationService,
					);
					return created;
				})
			: await this.createCard(this.prisma, dto, account, timeZone);

		return this.toResponseDto(card, card.account, null);
	}

	/**
	 * Credit limit history of an owned card, oldest first. Each row is the limit in force
	 * from its effectiveAt until the next row.
	 */
	async findCreditLimitHistory(
		id: string,
		profileId: string,
	): Promise<Array<{ creditLimit: number; effectiveAt: Date }>> {
		const card = await this.prisma.creditCard.findFirst({
			where: { id, account: { profileId } },
			select: { id: true },
		});
		if (!card) {
			throw new NotFoundException("Credit card not found");
		}
		const changes = await this.prisma.creditLimitChange.findMany({
			where: { creditCardId: id },
			orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }],
			select: { creditLimit: true, effectiveAt: true },
		});
		return changes.map((c) => ({
			creditLimit: new Decimal(c.creditLimit).toNumber(),
			effectiveAt: c.effectiveAt,
		}));
	}

	private createCard(
		tx: Prisma.TransactionClient,
		dto: CreateCreditCardDto,
		account: Pick<Account, "name" | "color" | "icon">,
		timeZone: string,
	) {
		return tx.creditCard.create({
			data: {
				accountId: dto.accountId,
				name: account.name,
				color: account.color,
				icon: account.icon,
				creditLimit: dto.creditLimit,
				cutDay: dto.cutDay,
				paymentDueDays: calculatePaymentDueDays(dto.cutDay, dto.paymentDay, timeZone),
				interestRate: dto.interestRate,
				...(dto.cashAdvanceFeeRate !== undefined
					? { cashAdvanceFeeRate: dto.cashAdvanceFeeRate }
					: {}),
				...(dto.annualFee !== undefined ? { annualFee: dto.annualFee } : {}),
				...(dto.annualFeeMonth !== undefined ? { annualFeeMonth: dto.annualFeeMonth } : {}),
				...(dto.lateFee !== undefined ? { lateFee: dto.lateFee } : {}),
				...(dto.autoPayOffPlans !== undefined ? { autoPayOffPlans: dto.autoPayOffPlans } : {}),
				...(dto.partialPngiInterestMode !== undefined
					? { partialPngiInterestMode: dto.partialPngiInterestMode }
					: {}),
				...(dto.paymentAccountId ? { paymentAccountId: dto.paymentAccountId } : {}),
				// The credit limit history starts with the initial limit, effective at creation
				creditLimitChanges: {
					create: { creditLimit: dto.creditLimit, effectiveAt: new Date(Date.now()) },
				},
			},
			include: { account: ACCOUNT_WITH_TIMEZONE, paymentAccount: true },
		});
	}

	async update(
		id: string,
		profileId: string,
		dto: UpdateCreditCardDto,
	): Promise<CreditCardWithComputed> {
		const existing = await this.findOne(id, profileId);
		const { paymentDay, name, color, icon, paymentAccountId, creditLimitEffectiveDate, ...rest } =
			dto;
		this.validateAnnualFee(
			dto.annualFee !== undefined ? dto.annualFee : existing.annualFee,
			dto.annualFeeMonth !== undefined ? dto.annualFeeMonth : existing.annualFeeMonth,
		);

		const limitSent = dto.creditLimit !== undefined;
		if (creditLimitEffectiveDate !== undefined && !limitSent) {
			throw new BadRequestException(LIMIT_EFFECTIVE_DATE_WITHOUT_CHANGE);
		}
		const needsTimeZone = paymentDay !== undefined || creditLimitEffectiveDate !== undefined;
		const timeZone = needsTimeZone ? await this.ownerTimeZone(existing.accountId) : null;

		const data: Prisma.CreditCardUpdateInput = { ...rest };
		// paymentDay recomputes the offset; a cut-day-only change keeps the offset as-is.
		if (paymentDay !== undefined && timeZone) {
			data.paymentDueDays = calculatePaymentDueDays(
				dto.cutDay ?? existing.cutDay,
				paymentDay,
				timeZone,
			);
		}
		// paymentAccountId: null clears it, a string sets it (with ownership validation)
		if (paymentAccountId !== undefined) {
			if (paymentAccountId === null) {
				data.paymentAccount = { disconnect: true };
			} else {
				await this.validatePaymentAccount(paymentAccountId, profileId, existing.accountId);
				data.paymentAccount = { connect: { id: paymentAccountId } };
			}
		}

		const identity = {
			...(name !== undefined ? { name } : {}),
			...(color !== undefined ? { color } : {}),
			...(icon !== undefined ? { icon } : {}),
		};

		const hasIdentity = Object.keys(identity).length > 0;
		let updated: CreditCard & { account: AccountWithTimezone; paymentAccount: Account | null };
		if (!hasIdentity && !limitSent) {
			updated = await this.prisma.creditCard.update({
				where: { id },
				data,
				include: { account: ACCOUNT_WITH_TIMEZONE, paymentAccount: true },
			});
		} else {
			// Entity-superior: identity changes sync one-way card -> account, atomically. A
			// changed limit is recorded in the history in the same transaction.
			updated = await this.prisma.$transaction(async (tx) => {
				const effectiveAt =
					dto.creditLimit !== undefined
						? await this.lockedCreditLimitChange(tx, {
								id,
								accountId: existing.accountId,
								creditLimit: dto.creditLimit,
								localDate: creditLimitEffectiveDate,
								timeZone,
							})
						: null;
				const card = await tx.creditCard.update({
					where: { id },
					data: { ...data, ...identity },
					include: { account: ACCOUNT_WITH_TIMEZONE, paymentAccount: true },
				});
				if (hasIdentity) {
					await tx.account.update({ where: { id: existing.accountId }, data: identity });
				}
				if (effectiveAt && dto.creditLimit !== undefined) {
					await tx.creditLimitChange.create({
						data: { creditCardId: id, creditLimit: dto.creditLimit, effectiveAt },
					});
				}
				return card;
			});
		}

		const latestUnpaid = await this.prisma.cardStatement.findFirst({
			where: { creditCardId: id, isPaid: false },
			orderBy: { periodEnd: "desc" },
			select: { paymentDueDate: true, noInterestPayment: true, minPayment: true },
		});

		return this.toResponseDto(updated, updated.account, latestUnpaid);
	}

	async remove(id: string, profileId: string): Promise<void> {
		// Entity-superior: the card controls its linked account. Deactivating the
		// card also deactivates the account atomically, so the user's financial
		// picture stops including both, but the historical transactions remain.
		await this.prisma.$transaction(async (tx) => {
			const card = await this.findClosable(tx, id, profileId);
			await tx.creditCard.update({ where: { id }, data: { isActive: false } });
			await tx.account.update({ where: { id: card.accountId }, data: { isActive: false } });
		});
	}

	async activate(id: string, profileId: string): Promise<CreditCardWithComputed> {
		const existing = await this.findOne(id, profileId);
		// Entity-superior: reactivating the card also reactivates its linked
		// account atomically, so both re-enter the user's financial picture.
		await this.prisma.$transaction(async (tx) => {
			await tx.creditCard.update({ where: { id }, data: { isActive: true } });
			await tx.account.update({ where: { id: existing.accountId }, data: { isActive: true } });
		});
		return this.findOne(id, profileId);
	}

	async removePermanent(id: string, profileId: string): Promise<void> {
		// Cascade: deleting the account removes the credit card, its statements
		// and every transaction that originated on it (onDelete: Cascade).
		await this.prisma.$transaction(async (tx) => {
			const card = await this.findClosable(tx, id, profileId);
			await tx.account.delete({ where: { id: card.accountId } });
		});
	}

	/**
	 * Loads the owned card and rejects closing it (deactivate or delete) while it holds
	 * a credit balance (saldo a favor): that money belongs to the user and must be
	 * refunded first. Runs inside the closing transaction and locks the card account row
	 * before reading its balance, so a concurrent payment or refund cannot change the
	 * credit balance between the check and the close. Uses the current balance without
	 * generating pending statements (CardStatementsModule imports this module):
	 * generation only posts charges, so the current credit balance is never below the
	 * real one and a card in favor is never closed by mistake.
	 */
	private async findClosable(
		tx: Prisma.TransactionClient,
		id: string,
		profileId: string,
	): Promise<{ id: string; accountId: string }> {
		const card = await tx.creditCard.findFirst({
			where: { id, account: { profileId } },
			select: { id: true, accountId: true },
		});
		if (!card) {
			throw new NotFoundException("Credit card not found");
		}
		await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${card.accountId} FOR UPDATE`;
		const { balance } = await tx.account.findUniqueOrThrow({
			where: { id: card.accountId },
			select: { balance: true },
		});
		const { creditInFavor } = splitLiabilityBalance(balance);
		if (creditInFavor > 0) {
			throw new BadRequestException(
				`This card holds a credit balance of ${formatMoney(creditInFavor)}. ` +
					"Refund it first with POST /credit-cards/:id/credit-balance/refund",
			);
		}
		return card;
	}

	/**
	 * Maps a CreditCard + its Account to the response DTO with computed fields.
	 * - availableCredit = creditLimit - account.balance (number, 2dp, uncapped): a credit
	 *   balance adds to it because new charges consume the saldo a favor first
	 * - currentBalance = account.balance (number, 2dp, signed)
	 * - debt = max(balance, 0), creditBalance = max(-balance, 0)
	 * - nextPaymentDueDate = latest unpaid statement's paymentDueDate (null if none)
	 * - currentCycleCutDate = next upcoming cut date from cutDay (always present)
	 * - currentCyclePaymentDueDate = cutDate + paymentDueDays, adjusted to next business day
	 *
	 * Accepts a pre-fetched statement to avoid N+1 queries in list endpoints.
	 */
	private toResponseDto(
		card: CreditCard & { paymentAccount?: Account | null },
		account: AccountWithTimezone,
		latestUnpaid: {
			paymentDueDate: Date | null;
			noInterestPayment: Prisma.Decimal;
			minPayment: Prisma.Decimal;
		} | null,
	): CreditCardWithComputed {
		const creditLimit = new Decimal(card.creditLimit.toString());
		const balance = new Decimal(account.balance.toString());
		const availableCredit = roundMoney(creditLimit.sub(balance));

		const { debt, creditInFavor } = splitLiabilityBalance(balance);

		const timeZone = resolveTimeZone(account.profile?.timezone);
		const cutDate = nextCutDate(card.cutDay, timeZone);
		const paymentDueDate = this.calculationService.calculatePaymentDueDate(
			cutDate,
			card.paymentDueDays ?? 20,
			timeZone,
		);

		// paymentDay is a legacy column — strip it from the response
		const { paymentDay: _paymentDay, ...cardWithoutLegacy } = card;
		// The profile is joined only for its timezone: keep it out of the JSON contract
		const { profile: _profile, ...accountWithoutProfile } = account;

		return {
			...cardWithoutLegacy,
			account: accountWithoutProfile,
			availableCredit: availableCredit.toNumber(),
			currentBalance: roundMoney(balance).toNumber(),
			debt,
			creditBalance: creditInFavor,
			nextPaymentDueDate: latestUnpaid?.paymentDueDate ?? null,
			currentCycleCutDate: cutDate,
			currentCyclePaymentDueDate: paymentDueDate,
		};
	}

	/** IANA timezone of the card owner's profile: local days are days of that zone. */
	private async ownerTimeZone(accountId: string): Promise<string> {
		const owner = await this.prisma.account.findFirst({
			where: { id: accountId },
			select: { profile: { select: { timezone: true } } },
		});
		return resolveTimeZone(owner?.profile?.timezone);
	}

	/**
	 * Decides, inside the update transaction, whether `creditLimit` changes the card's
	 * limit and returns the instant the change takes effect (null when unchanged). Locks
	 * the card account row before reading the stored limit, so concurrent PATCHes with the
	 * same new limit serialize: only the first sees a change and writes a history row.
	 */
	private async lockedCreditLimitChange(
		tx: Prisma.TransactionClient,
		input: {
			id: string;
			accountId: string;
			creditLimit: number;
			localDate: string | undefined;
			timeZone: string | null;
		},
	): Promise<Date | null> {
		await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${input.accountId} FOR UPDATE`;
		const current = await tx.creditCard.findUniqueOrThrow({
			where: { id: input.id },
			select: { creditLimit: true, createdAt: true },
		});
		if (new Decimal(input.creditLimit).eq(current.creditLimit)) {
			if (input.localDate !== undefined) {
				throw new BadRequestException(LIMIT_EFFECTIVE_DATE_WITHOUT_CHANGE);
			}
			return null;
		}
		return this.creditLimitEffectiveAt(
			tx,
			{ id: input.id, createdAt: current.createdAt },
			input.localDate,
			input.timeZone,
		);
	}

	/**
	 * Instant a changed credit limit takes effect: now, or the local midnight of
	 * `localDate` (YYYY-MM-DD in the owner's timezone) to record a change made earlier.
	 * A backdated change must not be in the future and must be after the latest generated
	 * statement's cut (its frozen minimum payment used the limit in force then) and after
	 * the latest recorded change (otherwise that later row would shadow it), or after the
	 * card's creation when it has no history rows.
	 */
	private async creditLimitEffectiveAt(
		tx: Prisma.TransactionClient,
		card: { id: string; createdAt: Date },
		localDate: string | undefined,
		timeZone: string | null,
	): Promise<Date> {
		const creditCardId = card.id;
		if (localDate === undefined || !timeZone) {
			return new Date(Date.now());
		}
		const day = parseIsoLocalDate(localDate);
		if (!day) {
			throw new BadRequestException("creditLimitEffectiveDate must be a valid YYYY-MM-DD date");
		}
		if (compareLocalDates(day, toLocalDate(new Date(Date.now()), timeZone)) > 0) {
			throw new BadRequestException("creditLimitEffectiveDate cannot be in the future");
		}
		const effectiveAt = zonedInstant(day, timeZone);
		const lastStatement = await tx.cardStatement.findFirst({
			where: { creditCardId, isActive: true },
			orderBy: { periodEnd: "desc" },
			select: { periodEnd: true },
		});
		if (lastStatement && effectiveAt.getTime() <= lastStatement.periodEnd.getTime()) {
			throw new BadRequestException(
				"creditLimitEffectiveDate must be after the cut of the latest generated statement",
			);
		}
		const lastChange = await tx.creditLimitChange.findFirst({
			where: { creditCardId },
			orderBy: { effectiveAt: "desc" },
			select: { effectiveAt: true },
		});
		if (lastChange && effectiveAt.getTime() <= lastChange.effectiveAt.getTime()) {
			throw new BadRequestException(
				"creditLimitEffectiveDate must be after the latest recorded credit limit change",
			);
		}
		if (!lastChange && effectiveAt.getTime() <= card.createdAt.getTime()) {
			throw new BadRequestException("creditLimitEffectiveDate must be after the card's creation");
		}
		return effectiveAt;
	}

	/** A card with an annual fee must say in which month's cut it is charged. */
	private validateAnnualFee(annualFee: Prisma.Decimal | number, month: number | null): void {
		if (new Decimal(annualFee).gt(0) && month === null) {
			throw new BadRequestException("annualFeeMonth is required when annualFee is greater than 0");
		}
	}

	private async validateAccount(
		accountId: string,
		profileId: string,
	): Promise<
		Pick<Account, "id" | "type" | "name" | "color" | "icon" | "createdAt"> & {
			profile?: { timezone: string };
		}
	> {
		const account = await this.prisma.account.findFirst({
			where: { id: accountId, profileId },
			select: {
				id: true,
				type: true,
				createdAt: true,
				name: true,
				color: true,
				icon: true,
				profile: { select: { timezone: true } },
			},
		});
		if (!account) {
			throw new NotFoundException("Account not found");
		}
		if (account.type !== "CREDIT") {
			throw new BadRequestException("Account must be of type CREDIT");
		}
		return account;
	}

	/**
	 * Validates that a payment account belongs to the profile and is not the card's
	 * own account (you can't pay a credit card with itself).
	 */
	private async validatePaymentAccount(
		paymentAccountId: string,
		profileId: string,
		cardAccountId: string,
	): Promise<void> {
		if (paymentAccountId === cardAccountId) {
			throw new BadRequestException("Payment account cannot be the same as the card account");
		}
		const account = await this.prisma.account.findFirst({
			where: { id: paymentAccountId, profileId },
			select: { id: true },
		});
		if (!account) {
			throw new NotFoundException("Payment account not found");
		}
	}
}
