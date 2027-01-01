/**
 * Previous-period ranges used to compare cash-flow KPIs ("same point in time").
 *
 * Follows the calendar-day rule of `timezone.util`: transaction dates are calendar
 * days stored as `D 00:00:00.000Z`, "today" is the local date in the profile
 * timezone, and every range is a span of whole calendar days
 * `[first 00:00:00.000Z, last 23:59:59.999Z]`.
 */

import {
	addLocalDays,
	compareLocalDates,
	localDateInMonth,
	localToday,
	toUtcDayEnd,
	toUtcDayStart,
	utcCalendarDay,
} from "./timezone.util";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A date range whose upper bound is either inclusive (`lte`) or exclusive (`lt`).
 * Ranges built here are always inclusive; the flag is kept for callers.
 */
export interface ComparisonRange {
	from: Date;
	to: Date;
	toInclusive: boolean;
}

/**
 * End of the current range as seen by the KPIs: an in-progress range is only
 * considered up to the end of today (local date in `timeZone`). A range that
 * starts after today is not in progress, so its own end is kept.
 */
export function effectiveRangeEnd(start: Date, end: Date, timeZone: string, now: Date): Date {
	const todayEnd = toUtcDayEnd(localToday(timeZone, now));
	if (start.getTime() > todayEnd.getTime()) return end;
	return end.getTime() < todayEnd.getTime() ? end : todayEnd;
}

/**
 * Previous range to compare the current one against, or `null` when there is no
 * bounded current range (missing `start` or `end`) or the range is inverted.
 *
 * - `day`: the whole calendar day before the start day.
 * - `month`: previous calendar month from day 1 up to the same day of month as the
 *   effective end, clamped to the month's last day (e.g. Mar 31 → Feb 28).
 * - `other_month`: the whole calendar month before it (closed period).
 * - rolling windows (week, quarter, semester, year) and custom ranges: the N
 *   calendar days right before the start day, N being the inclusive day count from
 *   the start day to the effective end day.
 */
export function computePreviousRange(input: {
	period?: string;
	start?: Date;
	end?: Date;
	timeZone: string;
	now: Date;
}): ComparisonRange | null {
	const { period, start, end, timeZone, now } = input;
	if (!start || !end || end.getTime() < start.getTime()) return null;

	const startDay = utcCalendarDay(start);
	const effEndDay = utcCalendarDay(effectiveRangeEnd(start, end, timeZone, now));

	if (period === "day") {
		const previous = addLocalDays(startDay, -1);
		return { from: toUtcDayStart(previous), to: toUtcDayEnd(previous), toInclusive: true };
	}

	if (period === "month" || period === "other_month") {
		const first = localDateInMonth(startDay.year, startDay.month - 1, 1);
		const lastDay = period === "other_month" ? 31 : effEndDay.day;
		const last = localDateInMonth(first.year, first.month, lastDay);
		return { from: toUtcDayStart(first), to: toUtcDayEnd(last), toInclusive: true };
	}

	const days = Math.max(1, compareLocalDates(effEndDay, startDay) / DAY_MS + 1);
	return {
		from: toUtcDayStart(addLocalDays(startDay, -days)),
		to: toUtcDayEnd(addLocalDays(startDay, -1)),
		toInclusive: true,
	};
}
