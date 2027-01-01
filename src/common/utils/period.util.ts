import { SPANISH_MONTHS } from "./date-labels";
import {
	addLocalDays,
	type LocalDate,
	localDateInMonth,
	localToday,
	toUtcDayEnd,
	toUtcDayStart,
} from "./timezone.util";

export const PERIODS = [
	"day",
	"week",
	"month",
	"other_month",
	"quarter",
	"semester",
	"year",
] as const;

export type Period = (typeof PERIODS)[number];

export interface PeriodRange {
	start: Date;
	end: Date;
	label: string;
	periodLabel: string;
}

/** Day count of each rolling window, today included. */
const ROLLING_DAYS: Record<string, { days: number; periodLabel: string }> = {
	week: { days: 7, periodLabel: "Últimos 7 días" },
	quarter: { days: 90, periodLabel: "Últimos 3 meses" },
	semester: { days: 180, periodLabel: "Últimos 6 meses" },
	year: { days: 365, periodLabel: "Últimos 12 meses" },
};

const pad = (value: number): string => String(value).padStart(2, "0");
const dayLabel = (d: LocalDate): string => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
const monthKey = (year: number, month: number): string => `${year}-${pad(month)}`;
const monthLabel = (year: number, month: number): string => `${SPANISH_MONTHS[month - 1]} ${year}`;

function monthRange(year: number, month: number): PeriodRange {
	const first = localDateInMonth(year, month, 1);
	const last = localDateInMonth(year, month, 31);
	return {
		start: toUtcDayStart(first),
		end: toUtcDayEnd(last),
		label: monthKey(first.year, first.month),
		periodLabel: monthLabel(first.year, first.month),
	};
}

/**
 * Range of calendar days for a named period, with "today" being the local date in
 * `timeZone`. Bounds follow the calendar-day storage rule: `[first 00:00Z, last
 * 23:59:59.999Z]`. Rolling windows span N days ending today, inclusive.
 */
export function computePeriodRange(
	period: string,
	timeZone: string,
	now: Date = new Date(),
): PeriodRange {
	const today = localToday(timeZone, now);

	if (period === "day") {
		return {
			start: toUtcDayStart(today),
			end: toUtcDayEnd(today),
			label: dayLabel(today),
			periodLabel: monthLabel(today.year, today.month),
		};
	}

	if (period === "other_month") return monthRange(today.year, today.month - 1);

	const rolling = ROLLING_DAYS[period];
	if (rolling) {
		const label =
			period === "week"
				? dayLabel(today)
				: period === "year"
					? `${today.year}`
					: monthKey(today.year, today.month);
		return {
			start: toUtcDayStart(addLocalDays(today, -(rolling.days - 1))),
			end: toUtcDayEnd(today),
			label,
			periodLabel: rolling.periodLabel,
		};
	}

	// "month" and any unknown value.
	return monthRange(today.year, today.month);
}
