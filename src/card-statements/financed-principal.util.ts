import type {
	InstallmentAmortization,
	InstallmentPlanStatus,
	InstallmentPlanType,
} from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { planRemainingPrincipal } from "./installment-billing.util";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

export interface FinancedPlan {
	status: InstallmentPlanStatus;
	totalMonths: number;
	currentMonth: number;
	updatedAt: Date;
	/** Effective cancellation date of a CANCELLED plan (null on plans cancelled before it existed). */
	cancelledAt?: Date | null;
	/** Date a PAID_OFF plan's payoff took effect (null on plans paid off before it existed). */
	paidOffAt?: Date | null;
	transaction: { amount: Decimal; date: Date };
	/** FRENCH MSCI plans need type, amortization, interestRate and monthlyAmount; others are linear. */
	type?: InstallmentPlanType;
	amortization?: InstallmentAmortization;
	interestRate?: Decimal | null;
	monthlyAmount?: Decimal;
}

export interface FinancedPrincipal {
	/** Financed principal already outstanding when the period opens. */
	opening: Decimal;
	/** Day-level changes inside the period (negative = principal becomes financed). */
	movements: Array<{ date: Date; delta: Decimal }>;
}

/**
 * Principal not billed yet after currentMonth installments: the French schedule
 * balance for FRENCH MSCI plans, purchase × (totalMonths - currentMonth) / totalMonths
 * for MSI and LEGACY_FLAT MSCI.
 */
export function remainingPrincipal(
	plan: Omit<FinancedPlan, "status" | "updatedAt" | "cancelledAt" | "paidOffAt">,
): Decimal {
	return planRemainingPrincipal(
		{
			type: plan.type ?? "MSI",
			amortization: plan.amortization,
			interestRate: plan.interestRate,
			monthlyAmount: plan.monthlyAmount,
			purchaseAmount: plan.transaction.amount,
			totalMonths: plan.totalMonths,
		},
		plan.currentMonth,
	);
}

/**
 * Installment principal that must not accrue ordinary interest during a period,
 * expressed as adjustments to the average daily balance walk.
 *
 * Rule per plan (currentMonth is read BEFORE this cut's billing, so the
 * mensualidad billed at this cut is still financed during the period):
 * - ACTIVE: the remaining principal is financed from the purchase day on.
 * - PAID_OFF: financed from the purchase day until `paidOffAt`: the date of the
 *   PAYMENT that paid it off automatically, or the cut that billed a requested payoff.
 * - CANCELLED (full refund): financed until `cancelledAt`, the refund date, which is
 *   the same day the refund credit enters the walk.
 * `updatedAt` is only a fallback for plans closed before those dates were stored: any
 * later write moves it, so it is never trusted when the stored date exists.
 * From the release day the principal is revolving again, so it goes back into the
 * walk. currentMonth is frozen at the status change, so periods caught up after it
 * may treat already-due mensualidades as financed (undercharges, never overcharges).
 * - COMPLETED: everything was billed, the remaining principal is 0.
 */
export function financedPrincipalForPeriod(
	plans: FinancedPlan[],
	periodStart: Date,
	periodEnd: Date,
): FinancedPrincipal {
	let opening = new Decimal(0);
	const movements: FinancedPrincipal["movements"] = [];

	for (const plan of plans) {
		const remaining = remainingPrincipal(plan);
		const from = plan.transaction.date;
		const until = releaseDate(plan);
		if (
			plan.status === "COMPLETED" ||
			remaining.lte(0) ||
			from > periodEnd ||
			(until && (until < periodStart || until <= from))
		) {
			continue;
		}

		if (from < periodStart) {
			opening = opening.add(remaining);
		} else {
			movements.push({ date: from, delta: remaining.neg() });
		}
		if (until && until <= periodEnd) {
			movements.push({ date: until, delta: remaining });
		}
	}

	return { opening, movements };
}

/** When the financed principal of a plan stops being financed (null = still financed). */
function releaseDate(plan: FinancedPlan): Date | null {
	if (plan.status === "ACTIVE") {
		return null;
	}
	if (plan.status === "CANCELLED") {
		return plan.cancelledAt ?? plan.updatedAt;
	}
	if (plan.status === "PAID_OFF") {
		return plan.paidOffAt ?? plan.updatedAt;
	}
	return plan.updatedAt;
}
