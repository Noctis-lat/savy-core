import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { remainingPrincipal } from "../card-statements/financed-principal.util";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { formatMoney, roundMoney } from "../common/utils/money.util";
import { localToday, resolveTimeZone, toUtcDayStart } from "../common/utils/timezone.util";
import type { InstallmentPlan, Transaction } from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
	CreateInstallmentPlanRefundDto,
	InstallmentPlanRefundDto,
	InstallmentPlanRefundResponseDto,
	InstallmentPlanResponseDto,
} from "./dto/installment-plan.dto";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

/** Every plan read carries its purchase and the refunds recorded against it. */
const PLAN_INCLUDE = {
	transaction: true,
	refunds: { select: { amount: true, date: true } },
} as const;

type PlanWithPurchase = InstallmentPlan & {
	transaction: Transaction;
	refunds: Array<{ amount: Decimal; date: Date }>;
};

/** Default description of the purchase when it has none (same as its INSTALLMENT rows). */
const DEFAULT_PURCHASE_DESCRIPTION = "Installment purchase";

/**
 * Installment plans (MSI/MSCI) of a credit card and their early payoff.
 *
 * A payoff request only marks the plan: the next statement cut bills the whole
 * remaining principal as the final installment and the plan becomes PAID_OFF (see
 * StatementGenerationService). Until that cut the request can be cancelled.
 *
 * Refunds (devoluciones) of the purchase are INCOME rows on the card linked to the
 * plan. A partial refund is a plain credit and the plan keeps billing; once the
 * cumulative refunds reach the purchase amount the plan is CANCELLED at the refund
 * date and bills nothing more (see recordRefund).
 */
@Injectable()
export class InstallmentPlansService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly statementGeneration: StatementGenerationService,
	) {}

	/** ACTIVE plans of the card, oldest purchase first. */
	async findActive(cardId: string, profileId: string): Promise<InstallmentPlanResponseDto[]> {
		return this.prisma.$transaction(async (tx) => {
			const card = await this.syncCard(tx, cardId, profileId);
			const plans = await tx.installmentPlan.findMany({
				where: { status: "ACTIVE", transaction: { accountId: card.accountId } },
				include: PLAN_INCLUDE,
				orderBy: { transaction: { date: "asc" } },
			});
			return plans.map((plan) => this.toResponseDto(plan));
		});
	}

	/** Requests the early payoff of an ACTIVE plan, billed at the next cut. */
	async requestPayoff(
		cardId: string,
		planId: string,
		profileId: string,
	): Promise<InstallmentPlanResponseDto> {
		return this.prisma.$transaction(async (tx) => {
			const card = await this.syncCard(tx, cardId, profileId);
			if (!card.isActive) {
				throw new BadRequestException("Installment plans of an inactive card cannot be paid off");
			}
			const plan = await this.findPlan(tx, card.accountId, planId);
			if (plan.status !== "ACTIVE") {
				throw new BadRequestException("Only active installment plans can be paid off");
			}
			if (plan.payoffRequestedAt) {
				throw new BadRequestException("A payoff is already requested for this installment plan");
			}
			if (remainingPrincipal(plan).lte(0)) {
				throw new BadRequestException("This installment plan has no remaining principal");
			}
			const updated = await tx.installmentPlan.update({
				where: { id: plan.id },
				data: { payoffRequestedAt: new Date(Date.now()) },
				include: PLAN_INCLUDE,
			});
			return this.toResponseDto(updated);
		});
	}

	/** Withdraws a payoff request the next cut has not billed yet. */
	async cancelPayoff(
		cardId: string,
		planId: string,
		profileId: string,
	): Promise<InstallmentPlanResponseDto> {
		return this.prisma.$transaction(async (tx) => {
			const card = await this.syncCard(tx, cardId, profileId);
			const plan = await this.findPlan(tx, card.accountId, planId);
			if (!plan.payoffRequestedAt) {
				throw new BadRequestException("No payoff is requested for this installment plan");
			}
			if (plan.status !== "ACTIVE") {
				throw new BadRequestException(
					"The payoff can only be cancelled while the installment plan is active",
				);
			}
			const updated = await tx.installmentPlan.update({
				where: { id: plan.id },
				data: { payoffRequestedAt: null },
				include: PLAN_INCLUDE,
			});
			return this.toResponseDto(updated);
		});
	}

	/**
	 * Records a refund of the purchase financed by an ACTIVE plan: an INCOME on the
	 * card account (no category, so budgets keep counting the billed installments as
	 * spending), dated after the last cut so no frozen statement changes. The credit
	 * lowers the card debt exactly like any other INCOME into a credit card and, like
	 * it, never triggers the automatic payoff of the card's plans.
	 *
	 * When the cumulative refunds reach the purchase amount the plan is CANCELLED,
	 * effective at the latest refund date: it bills no more installments (nor MSCI
	 * interest/IVA) and its unbilled principal stops being financed that day, the same
	 * day the credit lowers the debt, so revolving debt drops by the principal already
	 * billed. Installments and MSCI interest already billed stay on their statements;
	 * whatever was paid for them ends up as saldo a favor. A pending payoff request is
	 * kept: generation ignores CANCELLED plans, and it applies again if the plan reopens.
	 */
	async recordRefund(
		cardId: string,
		planId: string,
		profileId: string,
		dto: CreateInstallmentPlanRefundDto,
		timeZone?: string,
	): Promise<InstallmentPlanRefundResponseDto> {
		return this.prisma.$transaction(async (tx) => {
			const card = await this.syncCard(tx, cardId, profileId);
			if (!card.isActive) {
				throw new BadRequestException("Installment plans of an inactive card cannot be refunded");
			}
			const owned = await this.findPlan(tx, card.accountId, planId);
			// Serializes concurrent refunds (and refund deletions) of the plan, then re-reads
			// it so the status and the refunds summed below include every committed refund.
			await tx.$queryRaw`SELECT id FROM installment_plans WHERE id = ${owned.id} FOR UPDATE`;
			const plan = await this.findPlan(tx, card.accountId, owned.id);
			if (plan.status !== "ACTIVE") {
				throw new BadRequestException(
					`Only active installment plans can be refunded (this plan is ${plan.status}). ` +
						"Record a refund of a finished plan as an ordinary INCOME on the card through /transactions",
				);
			}

			const now = new Date(Date.now());
			let date: Date;
			if (dto.date) {
				date = new Date(dto.date);
				await this.assertRefundDate(tx, card.id, plan, date, now);
			} else {
				date = await this.defaultRefundDate(tx, card.id, plan, resolveTimeZone(timeZone), now);
			}

			const purchaseAmount = new Decimal(plan.transaction.amount);
			const amount = new Decimal(dto.amount);
			const refundedBefore = sumRefunds(plan.refunds);
			const refundable = purchaseAmount.sub(refundedBefore);
			if (amount.gt(refundable)) {
				throw new BadRequestException(
					`The refunds of this installment plan cannot exceed the purchase amount: at most ${formatMoney(refundable)} can still be refunded`,
				);
			}

			const refund = await tx.transaction.create({
				data: {
					accountId: card.accountId,
					type: "INCOME",
					amount,
					description:
						dto.description ||
						`${plan.transaction.description || DEFAULT_PURCHASE_DESCRIPTION} (refund)`,
					date,
					categoryId: null,
					refundedPlanId: plan.id,
				},
			});
			// Same effect as TransactionsService.applyBalance for an INCOME into a liability
			await tx.account.update({
				where: { id: card.accountId },
				data: { balance: { decrement: amount.toNumber() } },
			});

			const refunds = [...plan.refunds, { amount, date }];
			let current: PlanWithPurchase = { ...plan, refunds };
			if (refundedBefore.add(amount).gte(purchaseAmount)) {
				// A refund sent without a date cancels at the real instant, not its calendar day
				const refundedAt = dto.date ? date : now;
				const cancelledAt = refunds.reduce(
					(latest, r) => (r.date > latest ? r.date : latest),
					refundedAt,
				);
				current = await tx.installmentPlan.update({
					where: { id: plan.id },
					data: { status: "CANCELLED", cancelledAt },
					include: PLAN_INCLUDE,
				});
			}

			return { refund: toRefundDto(refund, plan.id), plan: this.toResponseDto(current) };
		});
	}

	/**
	 * A refund lands in the open period: after the last generated cut (frozen
	 * statements never change), not after now and not before the purchase.
	 */
	/**
	 * Date of a refund sent without one: the local today in the profile timezone,
	 * stored as `D 00:00:00.000Z` (calendar-day rule). Falls back to `now` when that
	 * day start breaks a refund rule: it is after `now` (zones ahead of UTC early in
	 * the day), before a purchase made earlier today, or on a cut that closed today.
	 */
	private async defaultRefundDate(
		tx: Prisma.TransactionClient,
		cardId: string,
		plan: PlanWithPurchase,
		timeZone: string,
		now: Date,
	): Promise<Date> {
		const dayStart = toUtcDayStart(localToday(timeZone, now));
		try {
			await this.assertRefundDate(tx, cardId, plan, dayStart, now);
			return dayStart;
		} catch (error) {
			if (!(error instanceof BadRequestException)) throw error;
		}
		await this.assertRefundDate(tx, cardId, plan, now, now);
		return now;
	}

	private async assertRefundDate(
		tx: Prisma.TransactionClient,
		cardId: string,
		plan: PlanWithPurchase,
		date: Date,
		now: Date,
	): Promise<void> {
		if (date.getTime() > now.getTime()) {
			throw new BadRequestException("The refund date cannot be in the future");
		}
		if (date.getTime() < plan.transaction.date.getTime()) {
			throw new BadRequestException("The refund date cannot be before the purchase date");
		}
		const lastCut = await tx.cardStatement.findFirst({
			where: { creditCardId: cardId, isActive: true },
			orderBy: { periodEnd: "desc" },
			select: { periodEnd: true },
		});
		if (lastCut && date.getTime() <= lastCut.periodEnd.getTime()) {
			throw new BadRequestException(
				`The refund date must be after the last statement cut (${lastCut.periodEnd.toISOString()})`,
			);
		}
	}

	/**
	 * Loads the owned card and generates its missing statements first, so plans are
	 * read after every passed cut billed them and a request never lands on a past cut.
	 */
	private async syncCard(
		tx: Prisma.TransactionClient,
		cardId: string,
		profileId: string,
	): Promise<{ id: string; accountId: string; isActive: boolean }> {
		const card = await tx.creditCard.findFirst({
			where: { id: cardId, account: { profileId } },
			select: { id: true, accountId: true, isActive: true },
		});
		if (!card) {
			throw new NotFoundException("Credit card not found");
		}
		await this.statementGeneration.generateForAccount(tx, card.accountId);
		return card;
	}

	private async findPlan(
		tx: Prisma.TransactionClient,
		accountId: string,
		planId: string,
	): Promise<PlanWithPurchase> {
		const plan = await tx.installmentPlan.findFirst({
			where: { id: planId, transaction: { accountId } },
			include: PLAN_INCLUDE,
		});
		if (!plan) {
			throw new NotFoundException("Installment plan not found");
		}
		return plan;
	}

	private toResponseDto(plan: PlanWithPurchase): InstallmentPlanResponseDto {
		return {
			id: plan.id,
			purchaseTransactionId: plan.transactionId,
			description: plan.transaction.description,
			purchaseDate: plan.transaction.date,
			purchaseAmount: plan.transaction.amount.toNumber(),
			type: plan.type,
			amortization: plan.type === "MSCI" ? plan.amortization : null,
			status: plan.status,
			totalMonths: plan.totalMonths,
			billedInstallments: plan.currentMonth,
			remainingInstallments: Math.max(plan.totalMonths - plan.currentMonth, 0),
			monthlyAmount: plan.monthlyAmount.toNumber(),
			interestRate: plan.interestRate === null ? null : plan.interestRate.toNumber(),
			remainingPrincipal: roundMoney(remainingPrincipal(plan)).toNumber(),
			payoffRequestedAt: plan.payoffRequestedAt,
			refundedAmount: sumRefunds(plan.refunds).toNumber(),
			cancelledAt: plan.cancelledAt,
		};
	}
}

function sumRefunds(refunds: Array<{ amount: Decimal }>): Decimal {
	return refunds.reduce((sum, r) => sum.add(r.amount), new Decimal(0));
}

function toRefundDto(refund: Transaction, planId: string): InstallmentPlanRefundDto {
	return {
		id: refund.id,
		accountId: refund.accountId,
		type: refund.type,
		amount: new Decimal(refund.amount).toNumber(),
		description: refund.description,
		date: refund.date,
		refundedPlanId: planId,
		statementId: refund.statementId,
		createdAt: refund.createdAt,
	};
}
