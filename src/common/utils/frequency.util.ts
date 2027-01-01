import type { IncomeFrequency, RecurringExpenseFrequency } from "../../generated/prisma/client";

/**
 * Multipliers to normalize income frequency to a monthly estimate. BIWEEKLY means two
 * fixed days of the month, so exactly 2 payments per month.
 */
export const INCOME_MONTHLY_MULTIPLIER: Record<IncomeFrequency, number> = {
	WEEKLY: 4.33,
	BIWEEKLY: 2,
	MONTHLY: 1,
};

/**
 * Multipliers to normalize a recurring expense amount to a monthly estimate. BIWEEKLY
 * means two fixed days of the month (2 charges per month); YEARLY spreads one charge
 * over 12 months.
 */
export const RECURRING_MONTHLY_MULTIPLIER: Record<RecurringExpenseFrequency, number> = {
	WEEKLY: 4.33,
	BIWEEKLY: 2,
	MONTHLY: 1,
	YEARLY: 1 / 12,
};

/** Multipliers to normalize a recurring expense amount to an annual estimate. */
export const RECURRING_ANNUAL_MULTIPLIER: Record<RecurringExpenseFrequency, number> = {
	WEEKLY: 52,
	BIWEEKLY: 24,
	MONTHLY: 12,
	YEARLY: 1,
};

/** Monthly estimate of a recurring expense amount. Not rounded: callers round the final sum. */
export function toMonthlyAmount(amount: number, frequency: RecurringExpenseFrequency): number {
	return amount * RECURRING_MONTHLY_MULTIPLIER[frequency];
}

/** Annual estimate of a recurring expense amount. Not rounded: callers round the final sum. */
export function toAnnualAmount(amount: number, frequency: RecurringExpenseFrequency): number {
	return amount * RECURRING_ANNUAL_MULTIPLIER[frequency];
}

/** Monthly estimate of an income source amount. Not rounded: callers round the final sum. */
export function toMonthlyIncome(amount: number, frequency: IncomeFrequency): number {
	return amount * INCOME_MONTHLY_MULTIPLIER[frequency];
}
