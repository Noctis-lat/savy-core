import {
	BadRequestException,
	Injectable,
	NotFoundException,
	UnprocessableEntityException,
} from "@nestjs/common";
import { drawnFromCreditLine, isCashAdvance } from "../card-statements/card-debt-delta.util";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { roundMoney } from "../common/utils/money.util";
import type { Period } from "../common/utils/period.util";
import { computePeriodRange, PERIODS } from "../common/utils/period.util";
import { computePreviousRange, effectiveRangeEnd } from "../common/utils/period-comparison.util";
import {
	endOfLocalDay,
	localToday,
	resolveTimeZone,
	toLocalDate,
	toUtcDayStart,
} from "../common/utils/timezone.util";
import { CreditCalculationService } from "../credit-cards/calculations/credit-calculation.service";
import type {
	Account,
	AccountType,
	InstallmentAmortization,
	InstallmentPlan,
	InstallmentPlanType,
	Transaction,
	TransactionType,
} from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { TransactionsInfoDto } from "./dto/transaction.dto";
import { CreateTransactionDto, UpdateTransactionDto } from "./dto/transaction.dto";

/** Account types that represent money you OWE (positive balance = liability). */
const LIABILITY_TYPES: AccountType[] = ["CREDIT", "LOAN"];

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

/** A PAYMENT being applied to a credit card statement. */
export interface PaymentToApply {
	id: string;
	date: Date;
	amount: number;
	destinationAccountId: string;
}

/** Breakdown fields stored on a PAYMENT applied to a statement. */
type AppliedBreakdown = Pick<
	Transaction,
	"appliedCommissions" | "appliedInterest" | "appliedPrincipal" | "appliedInstallments"
>;

const CLEARED_APPLICATION = {
	appliedStatementId: null,
	appliedCommissions: 0,
	appliedInterest: 0,
	appliedPrincipal: 0,
	appliedInstallments: 0,
};

function appliedTotal(b: AppliedBreakdown): Decimal {
	return new Decimal(b.appliedCommissions)
		.add(b.appliedInterest)
		.add(b.appliedPrincipal)
		.add(b.appliedInstallments);
}

/** Decimal → number in whole cents, never `-0`. */
function toMoney(value: Decimal): number {
	return roundMoney(value).toNumber() || 0;
}

function toCashFlowNumbers(totals: {
	totalIncome: Decimal;
	totalExpenses: Decimal;
	netFlow: Decimal;
}): { totalIncome: number; totalExpenses: number; netFlow: number } {
	return {
		totalIncome: toMoney(totals.totalIncome),
		totalExpenses: toMoney(totals.totalExpenses),
		netFlow: toMoney(totals.netFlow),
	};
}

/** ((current − previous) / |previous|) × 100 rounded to 2 decimals; null when previous is 0. */
function percentChange(current: Decimal, previous: Decimal): number | null {
	if (previous.isZero()) return null;
	return current.sub(previous).div(previous.abs()).mul(100).toDecimalPlaces(2).toNumber() || 0;
}

@Injectable()
export class TransactionsService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly calculationService: CreditCalculationService,
		private readonly statementGeneration: StatementGenerationService,
	) {}

	async findAllByProfile(
		profileId: string,
		filters: {
			accountId?: string;
			type?: TransactionType;
			categoryId?: string;
			bankId?: string;
			search?: string;
			from?: Date;
			to?: Date;
			page?: number;
			limit?: number;
			sortBy?: "date" | "amount" | "createdAt";
			order?: "asc" | "desc";
			includeInfo?: boolean;
			period?: string;
			/** Profile IANA timezone; "today" for `period` and the KPIs is its local date. */
			timeZone?: string;
			now?: Date;
		},
	): Promise<{
		data: Transaction[];
		info?: TransactionsInfoDto;
		total: number;
		page: number;
		limit: number;
		totalPages: number;
	}> {
		// Validate and resolve period (overrides from/to when provided)
		let from = filters.from;
		let to = filters.to;
		const timeZone = resolveTimeZone(filters.timeZone);
		const now = filters.now ?? new Date();

		if (filters.period) {
			if (!PERIODS.includes(filters.period as Period)) {
				throw new UnprocessableEntityException("Invalid period value");
			}
			const range = computePeriodRange(filters.period, timeZone, now);
			from = range.start;
			to = range.end;
		}

		const page = filters.page ?? 1;
		const limit = Math.min(filters.limit ?? 50, 100);
		const skip = (page - 1) * limit;
		const sortBy = filters.sortBy ?? "date";
		const order = filters.order ?? "desc";

		// Find all accounts owned by the profile (source or destination)
		const ownedAccountIds = await this.prisma.account
			.findMany({
				where: { profileId },
				select: { id: true },
			})
			.then((accounts) => accounts.map((a) => a.id));

		// If a bank filter is provided, intersect owned accounts with those of the bank
		let scopedAccountIds = ownedAccountIds;
		if (filters.bankId) {
			const bankAccountIds = await this.prisma.account
				.findMany({
					where: { profileId, bankId: filters.bankId },
					select: { id: true },
				})
				.then((accounts) => accounts.map((a) => a.id));
			scopedAccountIds = ownedAccountIds.filter((id) => bankAccountIds.includes(id));
		}

		// Every filter except the date range; the KPIs reuse them with their own ranges.
		const filterConditions: Prisma.TransactionWhereInput[] = [
			{
				OR: [
					{ accountId: { in: scopedAccountIds } },
					{ destinationAccountId: { in: scopedAccountIds } },
				],
			},
			filters.accountId
				? {
						OR: [{ accountId: filters.accountId }, { destinationAccountId: filters.accountId }],
					}
				: {},
			filters.type ? { type: filters.type } : {},
			filters.categoryId ? { categoryId: filters.categoryId } : {},
			filters.search ? { description: { contains: filters.search, mode: "insensitive" } } : {},
		];

		const where: Prisma.TransactionWhereInput = {
			AND: [
				...filterConditions,
				from || to
					? {
							date: {
								...(from ? { gte: from } : {}),
								...(to ? { lte: to } : {}),
							},
						}
					: {},
			],
		};

		const promises: [
			Promise<Transaction[]>,
			Promise<number>,
			Promise<TransactionsInfoDto | undefined>,
		] = [
			this.prisma.transaction.findMany({
				where,
				skip,
				take: limit,
				orderBy: { [sortBy]: order },
			}),
			this.prisma.transaction.count({ where }),
			filters.includeInfo
				? this.computeCashFlowInfo(filterConditions, {
						period: filters.period,
						from,
						to,
						subtractRefunds: !filters.type,
						timeZone,
						now,
					})
				: Promise.resolve(undefined),
		];

		const [data, total, info] = await Promise.all(promises);

		const totalPages = limit > 0 ? Math.ceil(total / limit) : 0;

		const result: {
			data: Transaction[];
			info?: TransactionsInfoDto;
			total: number;
			page: number;
			limit: number;
			totalPages: number;
		} = { data, total, page, limit, totalPages };

		if (info) {
			result.info = info;
		}

		return result;
	}

	async findOne(id: string, profileId: string): Promise<Transaction> {
		const transaction = await this.prisma.transaction.findFirst({
			where: {
				id,
				OR: [{ account: { profileId } }, { destinationAccount: { profileId } }],
			},
		});
		if (!transaction) {
			throw new NotFoundException("Transaction not found");
		}
		return transaction;
	}

	/**
	 * `timeZone` is the profile IANA zone: a transaction sent without `date` is dated
	 * on its local today (calendar-day rule, stored as `D 00:00:00.000Z`).
	 */
	async create(
		profileId: string,
		dto: CreateTransactionDto,
		timeZone?: string,
		now: Date = new Date(),
	): Promise<Transaction> {
		return this.prisma.$transaction((tx) =>
			this.createWithin(tx, profileId, dto, { timeZone, now }),
		);
	}

	/**
	 * `create` inside the caller's transaction: same validations, balance effects,
	 * installment plan, cash-advance fee and card payment application. Lets other
	 * modules record a movement atomically with their own reads and row locks.
	 */
	async createWithin(
		tx: Prisma.TransactionClient,
		profileId: string,
		dto: CreateTransactionDto,
		options: { timeZone?: string; now?: Date } = {},
	): Promise<Transaction> {
		const account = await this.validateAccountOwnership(tx, dto.accountId, profileId);
		this.validateTypeRules(dto.type, dto.destinationAccountId);

		let destinationAccount: Account | null = null;
		if (dto.destinationAccountId) {
			destinationAccount = await this.validateAccountOwnership(
				tx,
				dto.destinationAccountId,
				profileId,
			);
			this.validateDestinationType(dto.type, destinationAccount.type);
		}

		await this.validateCategoryOwnership(tx, dto.categoryId, profileId, dto.type);
		const date = dto.date
			? new Date(dto.date)
			: toUtcDayStart(localToday(resolveTimeZone(options.timeZone), options.now));

		// Statements must exist before the payment is stored and its balance effect
		// applied: generation rebuilds each cut by rolling back the current balance.
		if (dto.type === "PAYMENT" && destinationAccount?.type === "CREDIT") {
			await this.assertCardPaymentNotFuture(tx, profileId, date);
			await this.statementGeneration.generateForAccount(tx, destinationAccount.id);
		}

		if (this.usesCreditLine(dto)) {
			await this.validateOverLimit(tx, dto.accountId, dto.amount, account);
		}

		const transaction = await tx.transaction.create({
			data: {
				accountId: dto.accountId,
				destinationAccountId: dto.destinationAccountId ?? null,
				categoryId: dto.categoryId ?? null,
				type: dto.type,
				amount: dto.amount,
				description: dto.description,
				note: dto.note,
				date,
				commissionType: dto.commissionType ?? null,
			},
		});

		// Installment plan creation
		if (dto.msiMonths && dto.msiType) {
			await this.createInstallmentPlan(tx, transaction.id, dto);
		}

		await this.applyBalance(
			tx,
			dto.type,
			dto.accountId,
			dto.destinationAccountId ?? null,
			dto.amount,
			1,
			account.type,
			destinationAccount?.type ?? null,
		);
		await this.createCashAdvanceFee(tx, transaction, account);

		if (dto.type === "PAYMENT" && dto.destinationAccountId) {
			const applied = await this.applyCardPayment(
				tx,
				{
					id: transaction.id,
					date,
					amount: dto.amount,
					destinationAccountId: dto.destinationAccountId,
				},
				destinationAccount,
			);
			return applied ?? transaction;
		}

		return transaction;
	}

	async update(id: string, profileId: string, dto: UpdateTransactionDto): Promise<Transaction> {
		return this.prisma.$transaction(async (tx) => {
			const existing = await this.findOne(id, profileId);
			this.assertUserManaged(existing);
			if (existing.refundedPlanId) {
				throw new BadRequestException(
					"Refunds of installment purchases cannot be edited. Delete it and record it again " +
						"through the installment plan refund flow (POST /credit-cards/:id/installment-plans/:planId/refunds)",
				);
			}
			const hasPlan = await this.assertPlanPurchaseEditable(tx, existing);
			const amountChanged =
				dto.amount !== undefined && !new Decimal(dto.amount).eq(existing.amount);
			const planTermsChanged =
				hasPlan &&
				(amountChanged ||
					(dto.date !== undefined && new Date(dto.date).getTime() !== existing.date.getTime()) ||
					(dto.accountId !== undefined && dto.accountId !== existing.accountId) ||
					(dto.type !== undefined && dto.type !== existing.type));

			// Generate pending statements of every card the payment touches before any
			// balance effect is reversed or applied (see create)
			const cardAccountIds = new Set<string>();
			// A plan purchase's financial edit depends on whether a cut already billed it
			if (planTermsChanged) {
				cardAccountIds.add(existing.accountId);
				if (dto.accountId !== undefined && dto.accountId !== existing.accountId) {
					await this.validateAccountOwnership(tx, dto.accountId, profileId);
					cardAccountIds.add(dto.accountId);
				}
			}
			if (existing.type === "PAYMENT" && existing.destinationAccountId) {
				cardAccountIds.add(existing.destinationAccountId);
			}
			const nextDestinationId =
				dto.destinationAccountId !== undefined
					? dto.destinationAccountId
					: existing.destinationAccountId;
			const nextType = dto.type ?? existing.type;
			if (nextType === "PAYMENT" && nextDestinationId) {
				const nextDestination = await this.validateAccountOwnership(
					tx,
					nextDestinationId,
					profileId,
				);
				// A card payment moved to a later date, or turned into one (see create)
				const dateChanged =
					dto.date !== undefined && new Date(dto.date).getTime() !== existing.date.getTime();
				const becomesCardPayment =
					nextType !== existing.type || nextDestinationId !== existing.destinationAccountId;
				if (nextDestination.type === "CREDIT" && (dateChanged || becomesCardPayment)) {
					await this.assertCardPaymentNotFuture(
						tx,
						profileId,
						dto.date ? new Date(dto.date) : existing.date,
					);
				}
				cardAccountIds.add(nextDestinationId);
			}
			for (const accountId of cardAccountIds) {
				await this.statementGeneration.generateForAccount(tx, accountId);
			}
			const unbilledPlan = planTermsChanged
				? await this.assertPlanTermsEditable(tx, existing, dto)
				: null;

			// A fee follows its advance's monetary fields; other edits keep the fee row as is
			const feeInputsChanged =
				(dto.accountId !== undefined && dto.accountId !== existing.accountId) ||
				(dto.destinationAccountId !== undefined &&
					dto.destinationAccountId !== existing.destinationAccountId) ||
				(dto.type !== undefined && dto.type !== existing.type) ||
				(dto.amount !== undefined && !new Decimal(dto.amount).eq(existing.amount)) ||
				(dto.date !== undefined && new Date(dto.date).getTime() !== existing.date.getTime());

			// Reverse old balance effect — need old account types
			const oldAccount = await this.validateAccountOwnership(tx, existing.accountId, profileId);
			let oldDestType: string | null = null;
			if (existing.destinationAccountId) {
				const oldDest = await this.validateAccountOwnership(
					tx,
					existing.destinationAccountId,
					profileId,
				);
				oldDestType = oldDest.type;
			}
			await this.applyBalance(
				tx,
				existing.type,
				existing.accountId,
				existing.destinationAccountId,
				Number(existing.amount),
				-1,
				oldAccount.type,
				oldDestType,
			);
			if (feeInputsChanged) {
				await this.removeCashAdvanceFee(tx, existing, oldAccount);
			}
			if (existing.type === "PAYMENT") {
				await this.reverseCardPayment(tx, existing);
			}

			// Build new values
			const accountId = dto.accountId ?? existing.accountId;
			const destinationAccountId =
				dto.destinationAccountId !== undefined
					? dto.destinationAccountId
					: existing.destinationAccountId;
			const type = dto.type ?? existing.type;
			const amount = dto.amount ?? Number(existing.amount);
			const categoryId = dto.categoryId !== undefined ? dto.categoryId : existing.categoryId;

			// Validate new values
			const newAccount = await this.validateAccountOwnership(tx, accountId, profileId);
			this.validateTypeRules(type, destinationAccountId);

			let destinationAccount: Account | null = null;
			if (destinationAccountId) {
				destinationAccount = await this.validateAccountOwnership(
					tx,
					destinationAccountId,
					profileId,
				);
				this.validateDestinationType(type, destinationAccount.type);
			}

			await this.validateCategoryOwnership(tx, categoryId, profileId, type);

			// Only edits that can grow the debt are limit-checked, so a card already over
			// its limit can still fix a description. newAccount has the old effect reversed.
			const commissionType = existing.commissionType;
			const usesLine = this.usesCreditLine({
				type,
				accountId,
				destinationAccountId,
				commissionType,
			});
			const growsDebt =
				accountId !== existing.accountId ||
				type !== existing.type ||
				!this.usesCreditLine(existing) ||
				new Decimal(amount).gt(existing.amount);
			if (usesLine && growsDebt) {
				await this.validateOverLimit(tx, accountId, amount, newAccount);
			}

			const updated = await tx.transaction.update({
				where: { id },
				data: {
					accountId,
					destinationAccountId,
					categoryId,
					type,
					amount,
					description: dto.description !== undefined ? dto.description : existing.description,
					note: dto.note !== undefined ? dto.note : existing.note,
					date: dto.date ? new Date(dto.date) : existing.date,
				},
			});
			// Nothing billed yet: the plan follows the new purchase amount, as on creation
			if (unbilledPlan && amountChanged) {
				await tx.installmentPlan.update({
					where: { id: unbilledPlan.id },
					data: this.installmentPlanTerms(
						amount,
						unbilledPlan.type,
						unbilledPlan.totalMonths,
						unbilledPlan.interestRate,
					),
				});
			}

			// Apply new balance effect
			await this.applyBalance(
				tx,
				type,
				accountId,
				destinationAccountId,
				amount,
				1,
				newAccount.type,
				destinationAccount?.type ?? null,
			);
			if (feeInputsChanged) {
				await this.createCashAdvanceFee(tx, updated, newAccount);
			}

			// Edit = reverse (above) then reapply with the new values
			if (type === "PAYMENT" && destinationAccountId) {
				const applied = await this.applyCardPayment(
					tx,
					{ id, date: updated.date, amount, destinationAccountId },
					destinationAccount,
				);
				return applied ?? updated;
			}

			return updated;
		});
	}

	async remove(id: string, profileId: string): Promise<void> {
		return this.prisma.$transaction(async (tx) => {
			const transaction = await this.findOne(id, profileId);
			if (transaction.refundedPlanId) {
				await this.assertRefundDeletable(tx, transaction);
				// Taken after the pending cuts (same account-then-plan order as recordRefund):
				// serializes with concurrent refunds so the reopen check reads the final sum
				await this.lockPlan(tx, transaction.refundedPlanId);
			}
			this.assertUserManaged(transaction);
			await this.assertNoPlanRefunds(tx, transaction);

			// Need account types to reverse balance correctly
			const account = await this.validateAccountOwnership(tx, transaction.accountId, profileId);
			let destType: string | null = null;
			if (transaction.destinationAccountId) {
				const dest = await this.validateAccountOwnership(
					tx,
					transaction.destinationAccountId,
					profileId,
				);
				destType = dest.type;
			}
			await this.applyBalance(
				tx,
				transaction.type,
				transaction.accountId,
				transaction.destinationAccountId,
				Number(transaction.amount),
				-1,
				account.type,
				destType,
			);
			await this.removeCashAdvanceFee(tx, transaction, account);
			if (transaction.type === "PAYMENT") {
				await this.reverseCardPayment(tx, transaction);
			}

			await tx.transaction.delete({ where: { id } });
			if (transaction.refundedPlanId) {
				await this.reopenRefundedPlan(tx, transaction.refundedPlanId);
			}
		});
	}

	// ── Installment plan refunds ──────────────────────────────────────

	/**
	 * A refund of an installment purchase can be deleted only while no statement cut
	 * was generated on or after its date: the cut freezes it into a statement and, if it
	 * cancelled the plan, already stopped billing the plan. Pending cuts are generated
	 * first, before any balance effect is reversed.
	 */
	private async assertRefundDeletable(
		tx: Prisma.TransactionClient,
		refund: Transaction,
	): Promise<void> {
		await this.statementGeneration.generateForAccount(tx, refund.accountId);
		const lastCut = await tx.cardStatement.findFirst({
			where: { creditCard: { accountId: refund.accountId }, isActive: true },
			orderBy: { periodEnd: "desc" },
			select: { periodEnd: true },
		});
		if (refund.statementId !== null || (lastCut && lastCut.periodEnd >= refund.date)) {
			throw new BadRequestException(
				"This refund was already included in a statement cut and can no longer be deleted",
			);
		}
	}

	/**
	 * The purchase of a plan with refunds cannot be deleted: the plan (and with it the
	 * link of its refunds) would go away while the credits stay on the card.
	 */
	private async assertNoPlanRefunds(
		tx: Prisma.TransactionClient,
		transaction: Transaction,
	): Promise<void> {
		if (transaction.type !== "EXPENSE") {
			return;
		}
		const refunds = await tx.transaction.count({
			where: { refundedPlan: { transactionId: transaction.id } },
		});
		if (refunds > 0) {
			throw new BadRequestException(
				"This purchase has refunds recorded against its installment plan. Delete the refunds first",
			);
		}
	}

	/**
	 * The purchase of a plan with refunds, or of a plan they cancelled, cannot be edited:
	 * its amount is what the refunds are measured against and what cancelled the plan.
	 * Returns whether the transaction is the purchase of an installment plan.
	 */
	private async assertPlanPurchaseEditable(
		tx: Prisma.TransactionClient,
		transaction: Transaction,
	): Promise<boolean> {
		if (transaction.type !== "EXPENSE") {
			return false;
		}
		const plan = await tx.installmentPlan.findUnique({
			where: { transactionId: transaction.id },
			select: { status: true },
		});
		if (!plan) {
			return false;
		}
		if (plan.status === "CANCELLED") {
			throw new BadRequestException(
				"The installment plan of this purchase was cancelled by its refunds, so the purchase can no longer be edited",
			);
		}
		await this.assertNoPlanRefunds(tx, transaction);
		return true;
	}

	/**
	 * Financial edit (amount, date, account or type) of an installment purchase. Runs
	 * after the card's pending cuts are generated, so "billed" is up to date.
	 * - The purchase stays an EXPENSE: another type would leave the plan on a credit.
	 * - Once the plan billed an installment (a row, or currentMonth past the imported
	 *   ones), has a payoff request or is no longer ACTIVE, its schedule is fixed: 400.
	 * - A LEGACY_FLAT plan cannot change its amount (it would become FRENCH): 400.
	 * - The resulting (account, date) must fall after the resulting card's last generated
	 *   cut, or the purchase would land in an already closed period: 400.
	 * - Otherwise the edit is allowed; the caller recomputes the plan terms. Returns it.
	 */
	private async assertPlanTermsEditable(
		tx: Prisma.TransactionClient,
		transaction: Transaction,
		dto: UpdateTransactionDto,
	): Promise<InstallmentPlan> {
		if (dto.type !== undefined && dto.type !== transaction.type) {
			throw new BadRequestException(
				"The purchase of an installment plan must stay an EXPENSE. Delete it and record it again instead",
			);
		}
		const plan = await tx.installmentPlan.findUnique({
			where: { transactionId: transaction.id },
			include: { _count: { select: { installments: true } } },
		});
		if (!plan) {
			throw new NotFoundException("Installment plan not found");
		}
		const billed = plan._count.installments > 0 || plan.currentMonth > plan.importedMonths;
		if (billed || plan.payoffRequestedAt !== null || plan.status !== "ACTIVE") {
			throw new BadRequestException(
				"The installment plan of this purchase already billed installments, has a payoff request " +
					"or is no longer active, so its amount, date, account and type can no longer change. " +
					"Only non-financial fields (description, category, note) can be edited",
			);
		}
		const amountChanged =
			dto.amount !== undefined && !new Decimal(dto.amount).eq(transaction.amount);
		if (amountChanged && plan.amortization === "LEGACY_FLAT") {
			throw new BadRequestException(
				"Legacy installment plans cannot change their amount; delete and recreate the purchase",
			);
		}
		const accountId = dto.accountId ?? transaction.accountId;
		const date = dto.date !== undefined ? new Date(dto.date) : transaction.date;
		if (accountId !== transaction.accountId || date.getTime() !== transaction.date.getTime()) {
			// Same rule as refunds: a cut on or after the date already closed that period
			const lastCut = await tx.cardStatement.findFirst({
				where: { creditCard: { accountId }, isActive: true },
				orderBy: { periodEnd: "desc" },
				select: { periodEnd: true },
			});
			if (lastCut && lastCut.periodEnd >= date) {
				throw new BadRequestException(
					"The new date of this installment purchase falls in a period whose statement was " +
						"already generated on that card. Pick a date after the last statement cut",
				);
			}
		}
		const { _count, ...unbilled } = plan;
		return unbilled;
	}

	/** Row lock on the plan, the same one recordRefund takes before summing refunds. */
	private async lockPlan(tx: Prisma.TransactionClient, planId: string): Promise<void> {
		await tx.$queryRaw`SELECT id FROM installment_plans WHERE id = ${planId} FOR UPDATE`;
	}

	/**
	 * After a refund is deleted, a plan it had cancelled reopens when the refunds left
	 * no longer cover the purchase. Safe because the refund was dated after the last
	 * cut (see assertRefundDeletable), so no cut ever saw the plan cancelled.
	 */
	private async reopenRefundedPlan(tx: Prisma.TransactionClient, planId: string): Promise<void> {
		const plan = await tx.installmentPlan.findFirst({
			where: { id: planId },
			include: { transaction: true, refunds: { select: { amount: true } } },
		});
		if (plan?.status !== "CANCELLED") {
			return;
		}
		const refunded = plan.refunds.reduce((sum, r) => sum.add(r.amount), new Decimal(0));
		if (refunded.lt(plan.transaction.amount)) {
			// Defensive: a plan whose last installment was already billed has nothing left to
			// bill, so it completes instead of reopening
			const status = plan.currentMonth >= plan.totalMonths ? "COMPLETED" : "ACTIVE";
			await tx.installmentPlan.update({
				where: { id: plan.id },
				data: { status, cancelledAt: null },
			});
		}
	}

	// ── Cash-flow info ────────────────────────────────────────────────

	/**
	 * Cash-flow KPIs over the same filters as the list, plus the same KPIs over the
	 * previous period (see `computePreviousRange`). The current KPI range ends at
	 * `min(to, end of today)`, today being the local date in the profile timezone, so
	 * an in-progress period is compared "up to today".
	 */
	private async computeCashFlowInfo(
		filterConditions: Prisma.TransactionWhereInput[],
		range: {
			period?: string;
			from?: Date;
			to?: Date;
			subtractRefunds: boolean;
			timeZone: string;
			now: Date;
		},
	): Promise<TransactionsInfoDto> {
		const { timeZone, now } = range;
		const previous = computePreviousRange({
			period: range.period,
			start: range.from,
			end: range.to,
			timeZone,
			now,
		});

		let currentDate: Prisma.DateTimeFilter | undefined;
		if (range.from && range.to && previous) {
			currentDate = {
				gte: range.from,
				lte: effectiveRangeEnd(range.from, range.to, timeZone, now),
			};
		} else if (range.from || range.to) {
			currentDate = {
				...(range.from ? { gte: range.from } : {}),
				...(range.to ? { lte: range.to } : {}),
			};
		}

		const previousDate: Prisma.DateTimeFilter | undefined = previous
			? {
					gte: previous.from,
					...(previous.toInclusive ? { lte: previous.to } : { lt: previous.to }),
				}
			: undefined;

		const [current, prev] = await Promise.all([
			this.sumCashFlow(filterConditions, currentDate, range.subtractRefunds),
			previous && previousDate
				? this.sumCashFlow(filterConditions, previousDate, range.subtractRefunds)
				: Promise.resolve(null),
		]);

		return {
			...toCashFlowNumbers(current),
			comparison:
				previous && prev
					? {
							from: previous.from,
							to: previous.to,
							...toCashFlowNumbers(prev),
							change: {
								totalIncome: percentChange(current.totalIncome, prev.totalIncome),
								totalExpenses: percentChange(current.totalExpenses, prev.totalExpenses),
								netFlow: percentChange(current.netFlow, prev.netFlow),
							},
						}
					: null,
		};
	}

	/**
	 * Counting rules:
	 * - income   = Σ INCOME, excluding installment plan refunds (`refundedPlanId` set).
	 * - expenses = Σ EXPENSE (cash advance fee rows included) − Σ plan refunds.
	 * - TRANSFER, PAYMENT and INSTALLMENT never count (an INSTALLMENT row bills a
	 *   purchase already counted in full as an EXPENSE).
	 *
	 * The user's filters are AND-composed with each bucket. Refunds only reduce
	 * expenses when there is no type filter: with `type=EXPENSE` refunds are not part
	 * of the filtered set, and with `type=INCOME` there are no expenses to reduce
	 * (subtracting would produce negative expenses), so expenses stay 0 and refunds
	 * are simply left out of income. Amounts are stored positive for every type.
	 */
	private async sumCashFlow(
		filterConditions: Prisma.TransactionWhereInput[],
		date: Prisma.DateTimeFilter | undefined,
		subtractRefunds: boolean,
	): Promise<{ totalIncome: Decimal; totalExpenses: Decimal; netFlow: Decimal }> {
		const base: Prisma.TransactionWhereInput[] = [...filterConditions, date ? { date } : {}];

		const [groups, refunds] = await Promise.all([
			this.prisma.transaction.groupBy({
				by: ["type"],
				where: {
					AND: [...base, { type: { in: ["INCOME", "EXPENSE"] } }, { refundedPlanId: null }],
				},
				_sum: { amount: true },
			}),
			subtractRefunds
				? this.prisma.transaction.aggregate({
						where: { AND: [...base, { type: "INCOME" }, { refundedPlanId: { not: null } }] },
						_sum: { amount: true },
					})
				: Promise.resolve(null),
		]);

		const sumOf = (type: TransactionType): Decimal =>
			new Decimal(groups.find((g) => g.type === type)?._sum.amount ?? 0);

		const totalIncome = sumOf("INCOME");
		const totalExpenses = sumOf("EXPENSE").sub(refunds?._sum.amount ?? 0);
		return { totalIncome, totalExpenses, netFlow: totalIncome.sub(totalExpenses) };
	}

	// ── Balance helpers ────────────────────────────────────────────────

	/**
	 * Applies the balance effect of a transaction to the origin (and optionally
	 * destination) account.
	 *
	 * Sign convention:
	 * - DEBIT/CASH (assets): positive balance = money you have.
	 *   EXPENSE decrements, INCOME increments, TRANSFER/PAYMENT origin decrements.
	 * - CREDIT/LOAN (liabilities): positive balance = debt you owe.
	 *   EXPENSE increments (more debt), INCOME decrements (refund / paying down),
	 *   TRANSFER/PAYMENT origin increments (more debt when credit is the source).
	 *   For PAYMENT/TRANSFER destination: CREDIT decrements (less debt), others increment.
	 */
	private async applyBalance(
		tx: Prisma.TransactionClient,
		type: TransactionType,
		accountId: string,
		destinationAccountId: string | null,
		amount: number,
		sign: 1 | -1,
		originType: string,
		destinationType: string | null,
	): Promise<void> {
		const delta = amount * sign;
		const originIsLiability = LIABILITY_TYPES.includes(originType as AccountType);

		if (type === "INCOME") {
			// Asset: increment. Liability: decrement (paying down / refund).
			const op = originIsLiability ? "decrement" : "increment";
			await tx.account.update({
				where: { id: accountId },
				data: { balance: { [op]: delta } },
			});
		} else if (type === "EXPENSE") {
			// Asset: decrement. Liability: increment (more debt).
			const op = originIsLiability ? "increment" : "decrement";
			await tx.account.update({
				where: { id: accountId },
				data: { balance: { [op]: delta } },
			});
		} else if (type === "TRANSFER" || type === "PAYMENT") {
			// Origin: asset decrements, liability increments.
			const originOp = originIsLiability ? "increment" : "decrement";
			await tx.account.update({
				where: { id: accountId },
				data: { balance: { [originOp]: delta } },
			});
			if (destinationAccountId && destinationType) {
				// Destination: liability decrements (less debt), asset increments.
				const destIsLiability = LIABILITY_TYPES.includes(destinationType as AccountType);
				const destOp = destIsLiability ? "decrement" : "increment";
				await tx.account.update({
					where: { id: destinationAccountId },
					data: { balance: { [destOp]: delta } },
				});
			}
		}
	}

	/**
	 * INSTALLMENT rows, fee rows generated for another transaction and transactions
	 * linked to a generated statement are system-managed and cannot be edited or deleted.
	 */
	private assertUserManaged(transaction: Transaction): void {
		if (transaction.type === "INSTALLMENT") {
			throw new BadRequestException(
				"INSTALLMENT transactions are generated by the statement engine and are read-only",
			);
		}
		if (transaction.parentTransactionId) {
			throw new BadRequestException(
				"Fee transactions are generated from their parent transaction and are read-only. " +
					"Edit or delete the parent transaction instead.",
			);
		}
		if (transaction.statementId !== null) {
			throw new BadRequestException(
				"Transactions linked to a generated statement are read-only. " +
					"Delete the statement first if you need to modify this transaction.",
			);
		}
	}

	private validateTypeRules(type: TransactionType, destinationAccountId?: string | null): void {
		if ((type === "INCOME" || type === "EXPENSE") && destinationAccountId) {
			throw new BadRequestException(`destinationAccountId must be null for ${type} transactions`);
		}
		if ((type === "TRANSFER" || type === "PAYMENT") && !destinationAccountId) {
			throw new BadRequestException(`destinationAccountId is required for ${type} transactions`);
		}
	}

	private validateDestinationType(type: TransactionType, destType: string): void {
		if (type === "TRANSFER") {
			if (!["DEBIT", "CASH"].includes(destType)) {
				throw new BadRequestException(
					`TRANSFER destination must be DEBIT or CASH, got ${destType}`,
				);
			}
		} else if (type === "PAYMENT") {
			if (!["CREDIT", "LOAN"].includes(destType)) {
				throw new BadRequestException(
					`PAYMENT destination must be CREDIT or LOAN, got ${destType}`,
				);
			}
		}
	}

	/**
	 * A PAYMENT into a CREDIT card cannot be dated after today in the profile's timezone.
	 * Cuts are generated lazily, once their day is over, so a future-dated payment could
	 * pay the card's plans off before a cut that is not generated yet, and be counted
	 * against debt that did not exist on its date. Any time of today is valid: the limit
	 * is the end of the local day, not the current instant.
	 */
	private async assertCardPaymentNotFuture(
		tx: Prisma.TransactionClient,
		profileId: string,
		date: Date,
	): Promise<void> {
		const now = new Date(Date.now());
		// Never after the end of today in any timezone: skip the profile lookup
		if (date.getTime() <= now.getTime()) {
			return;
		}
		const profile = await tx.profile.findFirst({
			where: { id: profileId },
			select: { timezone: true },
		});
		const timeZone = resolveTimeZone(profile?.timezone);
		const endOfToday = endOfLocalDay(toLocalDate(now, timeZone), timeZone);
		if (date.getTime() > endOfToday.getTime()) {
			throw new BadRequestException(
				"A credit card payment cannot be dated after today. Record it on the day it is made",
			);
		}
	}

	private async validateAccountOwnership(
		tx: Prisma.TransactionClient,
		accountId: string,
		profileId: string,
	): Promise<Account> {
		const account = await tx.account.findFirst({
			where: { id: accountId, profileId },
		});
		if (!account) {
			throw new NotFoundException("Account not found");
		}
		return account;
	}

	private async validateCategoryOwnership(
		tx: Prisma.TransactionClient,
		categoryId: string | null | undefined,
		profileId: string,
		type: TransactionType,
	): Promise<void> {
		if (!categoryId) return;

		const category = await tx.category.findFirst({
			where: { id: categoryId, profileId },
		});
		if (!category) {
			throw new NotFoundException("Category not found");
		}

		const expectedType = type === "INCOME" ? "INCOME" : "EXPENSE";
		if (category.type !== expectedType) {
			throw new BadRequestException(
				`Category type ${category.type} does not match transaction type ${type}`,
			);
		}
	}

	// ── Credit card reactive behavior ────────────────────────────────────

	/**
	 * Movements that draw on a credit line and must fit the limit: user purchases
	 * (EXPENSE without commissionType) and cash advances (TRANSFER or PAYMENT out of
	 * the account). Bank charges (commissions, interest, installments) are exempt.
	 * validateOverLimit ignores non-CREDIT accounts.
	 */
	private usesCreditLine(t: {
		type: TransactionType;
		accountId: string;
		destinationAccountId?: string | null;
		commissionType?: string | null;
	}): boolean {
		if (t.type === "EXPENSE") {
			return !t.commissionType;
		}
		return isCashAdvance(
			{
				type: t.type,
				accountId: t.accountId,
				destinationAccountId: t.destinationAccountId ?? null,
			},
			t.accountId,
		);
	}

	/**
	 * Posts the commission of a cash advance (TRANSFER or PAYMENT out of an active
	 * credit card): drawn amount × cashAdvanceFeeRate + IVA, as a CASH_ADVANCE EXPENSE
	 * on the card dated like the advance and linked to it. Withdrawing a saldo a favor
	 * does not use the credit line, so only the part beyond it is charged. Like any
	 * bank charge the fee may exceed the credit limit, so it is not over-limit checked.
	 * No-op at rate 0. `origin` is the card account as it was right before the advance.
	 */
	private async createCashAdvanceFee(
		tx: Prisma.TransactionClient,
		advance: Transaction,
		origin: Pick<Account, "type" | "balance">,
	): Promise<void> {
		if (origin.type !== "CREDIT" || !isCashAdvance(advance, advance.accountId)) {
			return;
		}
		const card = await tx.creditCard.findFirst({
			where: { accountId: advance.accountId, isActive: true },
		});
		if (!card) {
			return;
		}
		const fee = this.calculationService.calculateCashAdvanceFee(
			drawnFromCreditLine(advance.amount, origin.balance),
			card.cashAdvanceFeeRate,
		);
		if (fee.lte(0)) {
			return;
		}
		const percent = new Decimal(card.cashAdvanceFeeRate).mul(100).toDecimalPlaces(2);
		await tx.transaction.create({
			data: {
				accountId: advance.accountId,
				type: "EXPENSE",
				amount: fee,
				description: `Cash advance fee (${percent}% + IVA)`,
				date: advance.date,
				commissionType: "CASH_ADVANCE",
				parentTransactionId: advance.id,
			},
		});
		// Liability: a fee is more debt
		await tx.account.update({
			where: { id: advance.accountId },
			data: { balance: { increment: fee.toNumber() } },
		});
	}

	/** Deletes the fee rows generated for a cash advance and reverses their balance effect. */
	private async removeCashAdvanceFee(
		tx: Prisma.TransactionClient,
		advance: Transaction,
		origin: Pick<Account, "type">,
	): Promise<void> {
		if (origin.type !== "CREDIT" || !isCashAdvance(advance, advance.accountId)) {
			return;
		}
		const parentTransactionId = advance.id;
		const fees = await tx.transaction.findMany({ where: { parentTransactionId } });
		for (const fee of fees) {
			await tx.account.update({
				where: { id: fee.accountId },
				data: { balance: { decrement: Number(fee.amount) } },
			});
		}
		if (fees.length > 0) {
			await tx.transaction.deleteMany({ where: { parentTransactionId } });
		}
	}

	/**
	 * Validates that a movement drawing on a CREDIT account (purchase or cash
	 * advance) does not exceed the credit limit plus tolerance.
	 *
	 * Saldo a favor (negative balance) naturally reduces the effective debt:
	 * balance + amount is the check, and a negative balance means the result
	 * is lower.
	 */
	private async validateOverLimit(
		tx: Prisma.TransactionClient,
		accountId: string,
		amount: number,
		account: Account,
	): Promise<void> {
		if (account.type !== "CREDIT") {
			return;
		}

		const creditCard = await tx.creditCard.findFirst({
			where: { accountId },
		});
		if (!creditCard) {
			return;
		}

		const currentBalance = new Prisma.Decimal(account.balance);
		const creditLimit = new Prisma.Decimal(creditCard.creditLimit);
		const tolerance = new Prisma.Decimal(creditCard.overLimitTolerance);
		const txAmount = new Prisma.Decimal(amount);

		const resultingBalance = currentBalance.add(txAmount);
		const maxAllowed = creditLimit.add(tolerance);

		if (resultingBalance.gt(maxAllowed)) {
			throw new BadRequestException(
				`Transaction of ${amount} exceeds available credit. ` +
					`Current balance: ${currentBalance}, credit limit: ${creditLimit}, tolerance: ${tolerance}.`,
			);
		}
	}

	/**
	 * Creates an InstallmentPlan linked to the transaction when msiMonths
	 * and msiType are provided.
	 *
	 * MSI: monthlyAmount = amount / msiMonths, interestRate = null
	 * MSCI: FRENCH amortization; monthlyAmount = French fixed payment via
	 * calculateMsciMonthlyAmount, interestRate = msiRate (annual, required and > 0).
	 * The IVA of each period's interest is billed on top at each cut.
	 *
	 * The full purchase amount still hits account.balance (credit consumed
	 * immediately) — this is the existing EXPENSE behavior, not changed here.
	 */
	private async createInstallmentPlan(
		tx: Prisma.TransactionClient,
		transactionId: string,
		dto: CreateTransactionDto,
	): Promise<void> {
		if (!dto.msiMonths || !dto.msiType) {
			return;
		}

		await tx.installmentPlan.create({
			data: {
				transactionId,
				type: dto.msiType,
				totalMonths: dto.msiMonths,
				currentMonth: 0,
				...this.installmentPlanTerms(dto.amount, dto.msiType, dto.msiMonths, dto.msiRate),
				status: "ACTIVE",
			},
		});
	}

	/**
	 * Terms of a plan for a purchase amount (creation, and edits of a purchase whose plan
	 * billed nothing yet). MSI: amount / months, no rate. MSCI: FRENCH fixed payment
	 * (calculateMsciMonthlyAmount) at the annual rate, required and > 0 (400 otherwise).
	 */
	private installmentPlanTerms(
		amount: Decimal | number,
		type: InstallmentPlanType,
		totalMonths: number,
		annualRate: Decimal | number | null | undefined,
	): {
		monthlyAmount: Decimal;
		interestRate: Decimal | null;
		amortization: InstallmentAmortization;
	} {
		const principal = new Decimal(amount);
		if (type !== "MSCI") {
			return {
				monthlyAmount: roundMoney(principal.div(totalMonths)),
				interestRate: null,
				amortization: "FRENCH",
			};
		}
		if (annualRate === undefined || annualRate === null || new Decimal(annualRate).lte(0)) {
			throw new BadRequestException(
				"msiRate is required for MSCI plans and must be an annual rate greater than 0 (0.24 = 24% annual)",
			);
		}
		const rate = new Decimal(annualRate);
		return {
			monthlyAmount: roundMoney(
				this.calculationService.calculateMsciMonthlyAmount(principal, rate, totalMonths),
			),
			interestRate: rate.toDecimalPlaces(4),
			amortization: "FRENCH",
		};
	}

	/**
	 * Applies a PAYMENT to its credit card statement and settles installment plans
	 * if the card is cleared. Returns the payment row with its applied breakdown,
	 * or null when it was not applied to any statement.
	 */
	private async applyCardPayment(
		tx: Prisma.TransactionClient,
		payment: PaymentToApply,
		destAccount: Account | null,
	): Promise<Transaction | null> {
		if (destAccount?.type !== "CREDIT") {
			return null;
		}
		const applied = await this.applyPaymentToStatement(tx, payment);
		await this.payOffInstallmentPlans(tx, payment);
		return applied;
	}

	/**
	 * Applies a PAYMENT to the most recent active statement cut before the payment
	 * date. Each statement's PNGI already carries every older unpaid balance, so the
	 * latest statement is the one a payment settles; paying an older one instead
	 * would leave the latest unpaid even after its PNGI was covered.
	 *
	 * Amounts owed come from the statement itself:
	 * - commissions: linked EXPENSE rows with a commissionType other than INTEREST_CHARGE
	 * - interest: statement.interestAmount (IVA included)
	 * - mensualidades: linked INSTALLMENT rows (MSCI before MSI); MSCI rows add their
	 *   installmentIva (FRENCH plans), billed on top of the row amount
	 * - revolving principal: PNGI − the above, floored at 0 (includes carried-over debt)
	 *
	 * Previous payments' stored breakdowns are subtracted first. Only up to the
	 * PNGI still owed is applied; any excess only lowers the card balance (future
	 * debt or saldo a favor). The breakdown is stored on the payment so it can be reversed.
	 *
	 * Public so the statement backfill re-applies payments with this same routine.
	 */
	async applyPaymentToStatement(
		tx: Prisma.TransactionClient,
		payment: PaymentToApply,
	): Promise<Transaction | null> {
		const statement = await tx.cardStatement.findFirst({
			where: {
				creditCard: { accountId: payment.destinationAccountId },
				isActive: true,
				periodEnd: { lt: payment.date },
			},
			orderBy: { periodEnd: "desc" },
		});
		if (!statement || statement.isPaid) {
			return null;
		}

		const linked = await tx.transaction.findMany({
			where: { statementId: statement.id, type: { in: ["EXPENSE", "INSTALLMENT"] } },
			include: { billedPlan: { select: { type: true } } },
		});
		const sum = (rows: typeof linked): Decimal =>
			rows.reduce((total, t) => total.add(t.amount), new Decimal(0));
		const installments = linked.filter((t) => t.type === "INSTALLMENT");
		const commissions = sum(
			linked.filter(
				(t) =>
					t.type === "EXPENSE" &&
					t.commissionType !== null &&
					t.commissionType !== "INTEREST_CHARGE",
			),
		);
		// MSCI bucket includes the IVA billed on top of FRENCH interest, so it is never
		// mistaken for revolving principal
		const msciRows = installments.filter((t) => t.billedPlan?.type === "MSCI");
		const msci = msciRows.reduce(
			(total, t) => total.add(t.amount).add(t.installmentIva ?? 0),
			new Decimal(0),
		);
		const msi = sum(installments.filter((t) => t.billedPlan?.type !== "MSCI"));
		const interest = new Decimal(statement.interestAmount);
		const pngi = new Decimal(statement.noInterestPayment);
		const revolving = Decimal.max(pngi.sub(interest).sub(commissions).sub(msci).sub(msi), 0);

		const prior = await tx.transaction.aggregate({
			where: { appliedStatementId: statement.id },
			_sum: {
				appliedCommissions: true,
				appliedInterest: true,
				appliedPrincipal: true,
				appliedInstallments: true,
			},
		});
		const priorOf = (value: Decimal | null | undefined): Decimal => new Decimal(value ?? 0);
		const priorInstallments = priorOf(prior._sum.appliedInstallments);

		const waterfall = this.calculationService.applyPaymentWaterfall({
			paymentAmount: Decimal.min(payment.amount, Decimal.max(pngi.sub(statement.paidAmount), 0)),
			commissionTotal: commissions.sub(priorOf(prior._sum.appliedCommissions)),
			interestAmount: interest.sub(priorOf(prior._sum.appliedInterest)),
			revolvingPrincipal: revolving.sub(priorOf(prior._sum.appliedPrincipal)),
			msciMensualidadTotal: msci.sub(priorInstallments),
			msiMensualidadTotal: msi.sub(Decimal.max(priorInstallments.sub(msci), 0)),
		});
		const breakdown = {
			appliedCommissions: waterfall.commissionsApplied,
			appliedInterest: waterfall.interestApplied,
			appliedPrincipal: waterfall.principalApplied,
			appliedInstallments: waterfall.msciApplied.add(waterfall.msiApplied),
		};

		const applied = await tx.transaction.update({
			where: { id: payment.id },
			data: { appliedStatementId: statement.id, ...breakdown },
		});
		await this.setStatementPaidAmount(
			tx,
			statement,
			new Decimal(statement.paidAmount).add(appliedTotal(breakdown)),
		);
		return applied;
	}

	/** Derives remainingBalance and isPaid from the PNGI for a new paidAmount. */
	private async setStatementPaidAmount(
		tx: Prisma.TransactionClient,
		statement: { id: string; noInterestPayment: Decimal },
		paidAmount: Decimal,
	): Promise<void> {
		const paid = Decimal.max(paidAmount, 0);
		const pngi = new Decimal(statement.noInterestPayment);
		await tx.cardStatement.update({
			where: { id: statement.id },
			data: {
				paidAmount: paid,
				remainingBalance: Decimal.max(pngi.sub(paid), 0),
				isPaid: paid.gte(pngi),
			},
		});
	}

	/**
	 * Undoes what a PAYMENT did to its credit card: removes its stored breakdown
	 * from the statement, re-applies the other payments of that statement's window
	 * that were left unapplied, and handles the plans it paid off. Runs after the
	 * balance effect has been reversed.
	 */
	private async reverseCardPayment(
		tx: Prisma.TransactionClient,
		payment: Transaction,
	): Promise<void> {
		if (payment.appliedStatementId) {
			const statement = await tx.cardStatement.findFirst({
				where: { id: payment.appliedStatementId },
			});
			await tx.transaction.update({ where: { id: payment.id }, data: CLEARED_APPLICATION });
			if (statement) {
				await this.setStatementPaidAmount(
					tx,
					statement,
					new Decimal(statement.paidAmount).sub(appliedTotal(payment)),
				);
				await this.reapplyStatementWindow(tx, statement, payment.id);
			}
		}

		if (payment.destinationAccountId) {
			await this.reassignPaidOffPlans(tx, payment.id, payment.destinationAccountId);
		}
	}

	/**
	 * Re-applies every PAYMENT of a statement from scratch after its PNGI changed (e.g.
	 * the bank figures were adopted): clears the breakdowns applied to it, resets its
	 * paidAmount to 0 and re-applies, oldest first, the payments of its window with the
	 * same routine as a new payment. Payments left unapplied because the statement was
	 * already paid are applied too when the new PNGI leaves room for them.
	 *
	 * Only for the latest active statement of the card: older statements' windows end
	 * at the next cut, whose figures were generated from the old payment application.
	 */
	async reapplyStatementPayments(tx: Prisma.TransactionClient, statementId: string): Promise<void> {
		const statement = await tx.cardStatement.findFirst({ where: { id: statementId } });
		if (!statement) {
			return;
		}
		await tx.transaction.updateMany({
			where: { appliedStatementId: statement.id },
			data: CLEARED_APPLICATION,
		});
		await this.setStatementPaidAmount(tx, statement, new Decimal(0));
		await this.reapplyStatementWindow(tx, statement);
	}

	/**
	 * Re-applies, oldest first, the unapplied PAYMENTs dated in a statement's
	 * window (after its cut, up to the next cut), so application does not depend
	 * on the order payments were recorded or removed. `excludeId` is a payment being
	 * removed, never re-applied.
	 */
	private async reapplyStatementWindow(
		tx: Prisma.TransactionClient,
		statement: { creditCardId: string; periodEnd: Date },
		excludeId?: string,
	): Promise<void> {
		const next = await tx.cardStatement.findFirst({
			where: {
				creditCardId: statement.creditCardId,
				isActive: true,
				periodEnd: { gt: statement.periodEnd },
			},
			orderBy: { periodEnd: "asc" },
		});
		const card = await tx.creditCard.findFirst({ where: { id: statement.creditCardId } });
		if (!card) {
			return;
		}
		const pending = await tx.transaction.findMany({
			where: {
				...(excludeId ? { id: { not: excludeId } } : {}),
				type: "PAYMENT",
				destinationAccountId: card.accountId,
				appliedStatementId: null,
				date: { gt: statement.periodEnd, ...(next ? { lte: next.periodEnd } : {}) },
			},
			orderBy: [{ date: "asc" }, { createdAt: "asc" }],
		});
		for (const p of pending) {
			await this.applyPaymentToStatement(tx, {
				id: p.id,
				date: p.date,
				amount: Number(p.amount),
				destinationAccountId: card.accountId,
			});
		}
	}

	/**
	 * Plans paid off by a payment being undone reopen when the card owes money
	 * again. Otherwise the card is still cleared, so they stay PAID_OFF and are
	 * re-stamped to the most recent remaining PAYMENT into the card instead of losing
	 * the stamp to SetNull. The re-stamp keeps paidOffAt: the principal was released
	 * then, and moving it to another payment's date would rewrite past interest (a
	 * reopen clears it).
	 * Only a PAYMENT triggers the automatic payoff, so an INCOME
	 * (a refund included) is never the stamp: with no PAYMENT left, nothing that pays
	 * plans off remains and they reopen like in the balance > 0 branch.
	 */
	private async reassignPaidOffPlans(
		tx: Prisma.TransactionClient,
		paymentId: string,
		cardAccountId: string,
	): Promise<void> {
		const card = await tx.account.findFirst({
			where: { id: cardAccountId },
			select: { balance: true },
		});
		if (!card) {
			return;
		}
		const where = { paidOffByTransactionId: paymentId, status: "PAID_OFF" as const };
		const latestPayment = new Decimal(card.balance).gt(0)
			? null
			: await tx.transaction.findFirst({
					where: { id: { not: paymentId }, type: "PAYMENT", destinationAccountId: cardAccountId },
					orderBy: [{ date: "desc" }, { createdAt: "desc" }],
					select: { id: true },
				});
		if (!latestPayment) {
			await this.reopenPaidOffPlans(tx, where, cardAccountId);
			return;
		}
		// Only the stamp moves: paidOffAt stays the date the plan was actually paid off
		await tx.installmentPlan.updateMany({
			where,
			data: { paidOffByTransactionId: latestPayment.id },
		});
	}

	/**
	 * Reopens plans paid off automatically (ACTIVE, stamp and paidOffAt cleared) and
	 * records the installments they skipped, so the next cut bills them together with its
	 * own and the plan ends on its original schedule.
	 *
	 * missedInstallments is recomputed from the statements, not accumulated:
	 * max(eligible − billed, 0), where eligible = the card's active, non-imported
	 * statements that should have billed the plan (cut on or after the purchase date and
	 * generated after the plan existed: a plan recorded after a cut was never billed
	 * there, even while ACTIVE) and billed = the plan's INSTALLMENT rows on those same
	 * statements. Counting rows, not statements without a row, matters because a
	 * catch-up bills the earlier skipped installments on the catch-up statement, so the
	 * skipped statements stay empty; counting them would bill them again on every later
	 * reopen. It stays right across several payoff/reopen rounds and backdated payments.
	 * Capped at totalMonths − currentMonth − 1 so the next cut's own installment still fits.
	 * A plan whose last installment was already billed is written COMPLETED instead.
	 */
	private async reopenPaidOffPlans(
		tx: Prisma.TransactionClient,
		where: Prisma.InstallmentPlanWhereInput,
		cardAccountId: string,
	): Promise<void> {
		const plans = await tx.installmentPlan.findMany({
			where,
			include: { transaction: { select: { date: true } } },
		});
		for (const plan of plans) {
			const eligibleStatement: Prisma.CardStatementWhereInput = {
				creditCard: { accountId: cardAccountId },
				isActive: true,
				isImported: false,
				periodEnd: { gte: plan.transaction.date },
				createdAt: { gt: plan.createdAt },
			};
			const eligible = await tx.cardStatement.count({ where: eligibleStatement });
			const billed = await tx.transaction.count({
				where: { installmentPlanId: plan.id, type: "INSTALLMENT", statement: eligibleStatement },
			});
			const skipped = Math.max(eligible - billed, 0);
			await tx.installmentPlan.update({
				where: { id: plan.id },
				data: {
					// Defensive: with its last installment billed there is nothing to reopen
					status: plan.currentMonth >= plan.totalMonths ? "COMPLETED" : "ACTIVE",
					paidOffByTransactionId: null,
					paidOffAt: null,
					missedInstallments: Math.min(
						skipped,
						Math.max(plan.totalMonths - plan.currentMonth - 1, 0),
					),
				},
			});
		}
	}

	/**
	 * Early payoff: when a PAYMENT leaves the CREDIT card balance at <= 0 (debt fully
	 * paid, or saldo a favor), every ACTIVE installment plan of that card is settled
	 * as PAID_OFF and stamped with the payment, so undoing the payment can reopen it.
	 * paidOffAt is the payment date: the financed principal is released from then on.
	 * PAID_OFF plans stop billing installments and are excluded from PNGI.
	 * missedInstallments is kept: a payment dated after a cut that is not generated yet
	 * leaves the plan billable at that cut (see isBillableAtCut), which must still bill
	 * the catch-up of a reopened plan. Generation resets it after billing and a later
	 * reopen recomputes it from the statements; nothing else reads it on a PAID_OFF plan.
	 *
	 * Per-card setting: a card with autoPayOffPlans = false never pays its plans off
	 * here; they keep billing and the overpayment stays as saldo a favor. Changing the
	 * setting does not reopen plans already paid off.
	 *
	 * The balance is read back inside the same Prisma transaction, after applyBalance.
	 */
	private async payOffInstallmentPlans(
		tx: Prisma.TransactionClient,
		payment: PaymentToApply,
	): Promise<void> {
		const current = await tx.account.findFirst({
			where: { id: payment.destinationAccountId },
			select: { balance: true },
		});
		if (!current || new Decimal(current.balance).gt(0)) {
			return;
		}
		const card = await tx.creditCard.findFirst({
			where: { accountId: payment.destinationAccountId },
			select: { autoPayOffPlans: true },
		});
		if (card?.autoPayOffPlans === false) {
			return;
		}

		await tx.installmentPlan.updateMany({
			where: { status: "ACTIVE", transaction: { accountId: payment.destinationAccountId } },
			data: {
				status: "PAID_OFF",
				paidOffByTransactionId: payment.id,
				paidOffAt: payment.date,
			},
		});
	}
}
