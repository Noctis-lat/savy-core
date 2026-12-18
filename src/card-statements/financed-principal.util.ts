import type { InstallmentPlanStatus } from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

export interface FinancedPlan {
	status: InstallmentPlanStatus;
	totalMonths: number;
	currentMonth: number;
	updatedAt: Date;
	transaction: { amount: Decimal; date: Date };
}

export interface FinancedPrincipal {
	/** Financed principal already outstanding when the period opens. */
	opening: Decimal;
	/** Day-level changes inside the period (negative = principal becomes financed). */
	movements: Array<{ date: Date; delta: Decimal }>;
}

/** Principal not billed yet: purchase × (totalMonths - currentMonth) / totalMonths. */
export function remainingPrincipal(plan: Omit<FinancedPlan, "status" | "updatedAt">): Decimal {
	return new Decimal(plan.transaction.amount)
		.mul(plan.totalMonths - plan.currentMonth)
		.div(plan.totalMonths);
}

/**
 * Installment principal that must not accrue ordinary interest during a period,
 * expressed as adjustments to the average daily balance walk.
 *
 * Rule per plan (currentMonth is read BEFORE this cut's billing, so the
 * mensualidad billed at this cut is still financed during the period):
 * - ACTIVE: the remaining principal is financed from the purchase day on.
 * - PAID_OFF / CANCELLED: financed from the purchase day until `updatedAt` (the
 *   moment the status changed; nothing updates these plans afterwards). From that
 *   day the principal is revolving again, so it is released back into the walk.
 *   Their currentMonth is frozen, so periods caught up after the status change may
 *   treat already-due mensualidades as financed (undercharges, never overcharges).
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
		const until = plan.status === "ACTIVE" ? null : plan.updatedAt;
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
