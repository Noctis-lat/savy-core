/** Pure payment-due-days utilities. Calendar dates are local dates in `timeZone`. */

import type { LocalDate } from "../../common/utils/timezone.util";
import {
	compareLocalDates,
	localDateInMonth,
	toLocalDate,
	zonedInstant,
} from "../../common/utils/timezone.util";

const MS_PER_DAY = 1000 * 60 * 60 * 24;

/**
 * Converts a fixed payment day of the month into a payment-due-days offset (calendar days
 * from the cut date), the model used by `calculatePaymentDueDate(cutDate, paymentDueDays)`.
 *
 * 1. Finds the next cut date on or after the local date of `referenceDate` in `timeZone`
 *    (cut day clamped to month length).
 * 2. Finds the next occurrence of `paymentDay` strictly after that cut date (clamped to
 *    month length). When `paymentDay === cutDay` this is the same day next month.
 * 3. Returns the calendar-day difference between both dates.
 *
 * Examples: cut 5 / pay 25 → 20; cut 15 / pay 5 → 15th to the 5th of next month (20 or 21).
 */
export function calculatePaymentDueDays(
	cutDay: number,
	paymentDay: number,
	timeZone: string,
	referenceDate: Date = new Date(),
): number {
	const cutDate = nextLocalCut(cutDay, toLocalDate(referenceDate, timeZone));

	let paymentDate = localDateInMonth(cutDate.year, cutDate.month, paymentDay);
	if (compareLocalDates(paymentDate, cutDate) <= 0) {
		paymentDate = localDateInMonth(cutDate.year, cutDate.month + 1, paymentDay);
	}

	return Math.round(compareLocalDates(paymentDate, cutDate) / MS_PER_DAY);
}

/**
 * Computes the next upcoming cut date (end of the current billing cycle) on or after
 * the local date of `referenceDate` in `timeZone`, returned as local midnight of the
 * cut day. The cut day is clamped to the month length.
 *
 * Examples: cutDay 7, ref Nov 2 → Nov 7.
 *           cutDay 31, ref Feb 1 (non-leap) → Feb 28 (clamped).
 *           cutDay 7, ref Nov 7 18:00 → Nov 7 (same day counts as upcoming).
 */
export function nextCutDate(
	cutDay: number,
	timeZone: string,
	referenceDate: Date = new Date(),
): Date {
	return zonedInstant(nextLocalCut(cutDay, toLocalDate(referenceDate, timeZone)), timeZone);
}

function nextLocalCut(cutDay: number, reference: LocalDate): LocalDate {
	const cutDate = localDateInMonth(reference.year, reference.month, cutDay);
	if (compareLocalDates(cutDate, reference) >= 0) {
		return cutDate;
	}
	return localDateInMonth(reference.year, reference.month + 1, cutDay);
}
