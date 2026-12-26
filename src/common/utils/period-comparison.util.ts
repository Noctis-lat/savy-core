/**
 * Previous-period ranges used to compare cash-flow KPIs ("same point in time").
 *
 * All calendar math is done in UTC, consistent with `computePeriodRange`.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** A date range whose upper bound is either inclusive (`lte`) or exclusive (`lt`). */
export interface ComparisonRange {
	from: Date;
	to: Date;
	toInclusive: boolean;
}

/**
 * End of the current range as seen by the KPIs: an in-progress range is only
 * considered up to `now`. A range that starts in the future is not in progress,
 * so its own end is kept.
 */
export function effectiveRangeEnd(start: Date, end: Date, now: Date): Date {
	if (now.getTime() < start.getTime()) return end;
	return end.getTime() < now.getTime() ? end : now;
}

function endOfUtcDay(year: number, month: number, day: number): Date {
	return new Date(Date.UTC(year, month, day, 23, 59, 59, 999));
}

/**
 * Previous range to compare the current one against, or `null` when there is no
 * bounded current range (missing `start` or `end`) or the range is inverted.
 *
 * - `day`: yesterday from 00:00 up to the same time of day as the effective end.
 * - `month`: previous calendar month from day 1 up to the same day of month and
 *   time as the effective end; when that day does not exist in the previous month
 *   (e.g. Mar 31 → Feb), it is clamped to the end of the month's last day.
 * - `other_month`: the whole calendar month before it (closed period).
 * - rolling windows (week, quarter, semester, year) and custom ranges: a window
 *   of the same length right before the current one, `[start − length, start)`,
 *   with an exclusive end so the boundary instant is not counted twice.
 */
export function computePreviousRange(input: {
	period?: string;
	start?: Date;
	end?: Date;
	now: Date;
}): ComparisonRange | null {
	const { period, start, end, now } = input;
	if (!start || !end || end.getTime() < start.getTime()) return null;

	const effEnd = effectiveRangeEnd(start, end, now);

	if (period === "day") {
		return {
			from: new Date(start.getTime() - DAY_MS),
			to: new Date(effEnd.getTime() - DAY_MS),
			toInclusive: true,
		};
	}

	if (period === "month" || period === "other_month") {
		const year = start.getUTCFullYear();
		const month = start.getUTCMonth();
		const from = new Date(Date.UTC(year, month - 1, 1));
		const prevYear = from.getUTCFullYear();
		const prevMonth = from.getUTCMonth();
		const lastDayOfPrev = new Date(Date.UTC(year, month, 0)).getUTCDate();

		if (period === "other_month") {
			return { from, to: endOfUtcDay(prevYear, prevMonth, lastDayOfPrev), toInclusive: true };
		}

		const day = effEnd.getUTCDate();
		const to =
			day > lastDayOfPrev
				? endOfUtcDay(prevYear, prevMonth, lastDayOfPrev)
				: new Date(
						Date.UTC(
							prevYear,
							prevMonth,
							day,
							effEnd.getUTCHours(),
							effEnd.getUTCMinutes(),
							effEnd.getUTCSeconds(),
							effEnd.getUTCMilliseconds(),
						),
					);
		return { from, to, toInclusive: true };
	}

	const length = effEnd.getTime() - start.getTime();
	return {
		from: new Date(start.getTime() - length),
		to: new Date(start.getTime()),
		toInclusive: false,
	};
}
