import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { remainingPrincipal } from "../card-statements/financed-principal.util";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import type { InstallmentPlan, Prisma, Transaction } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { InstallmentPlanResponseDto } from "./dto/installment-plan.dto";

type PlanWithPurchase = InstallmentPlan & { transaction: Transaction };

/**
 * Installment plans (MSI/MSCI) of a credit card and their early payoff.
 *
 * A payoff request only marks the plan: the next statement cut bills the whole
 * remaining principal as the final installment and the plan becomes PAID_OFF (see
 * StatementGenerationService). Until that cut the request can be cancelled.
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
				include: { transaction: true },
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
				include: { transaction: true },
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
				include: { transaction: true },
			});
			return this.toResponseDto(updated);
		});
	}

	/**
	 * Loads the owned card and generates its missing statements first, so plans are
	 * read after every passed cut billed them and a request never lands on a past cut.
	 */
	private async syncCard(
		tx: Prisma.TransactionClient,
		cardId: string,
		profileId: string,
	): Promise<{ accountId: string; isActive: boolean }> {
		const card = await tx.creditCard.findFirst({
			where: { id: cardId, account: { profileId } },
			select: { accountId: true, isActive: true },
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
			include: { transaction: true },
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
			remainingPrincipal: remainingPrincipal(plan).toDecimalPlaces(2).toNumber(),
			payoffRequestedAt: plan.payoffRequestedAt,
		};
	}
}
