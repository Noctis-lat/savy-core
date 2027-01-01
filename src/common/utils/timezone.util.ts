/**
 * Pure helpers for calendar math in a profile's IANA timezone. Nothing here reads
 * the process timezone: every result depends only on the arguments.
 */

/** Matches the `Profile.timezone` default in prisma/schema.prisma. */
export const DEFAULT_TIMEZONE = "America/Mexico_City";

const DAY_MS = 24 * 60 * 60 * 1000;

/** A calendar date with a 1-based month, independent of any timezone. */
export interface LocalDate {
	year: number;
	month: number;
	day: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
	let formatter = formatters.get(timeZone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat("en-US", {
			timeZone,
			hourCycle: "h23",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
		formatters.set(timeZone, formatter);
	}
	return formatter;
}

/** Returns `timeZone` when it is a valid IANA zone, otherwise DEFAULT_TIMEZONE. */
export function resolveTimeZone(timeZone: string | null | undefined): string {
	if (!timeZone) return DEFAULT_TIMEZONE;
	try {
		formatterFor(timeZone);
		return timeZone;
	} catch {
		return DEFAULT_TIMEZONE;
	}
}

/** Local wall-clock time of `instant` in `timeZone`, as milliseconds of a UTC-based clock. */
export function wallClockMs(instant: Date, timeZone: string): number {
	const values: Record<string, number> = {};
	for (const part of formatterFor(timeZone).formatToParts(instant)) {
		if (part.type !== "literal") values[part.type] = Number(part.value);
	}
	return Date.UTC(
		values.year,
		values.month - 1,
		values.day,
		values.hour % 24,
		values.minute,
		values.second,
		instant.getUTCMilliseconds(),
	);
}

/** Local calendar date of `instant` in `timeZone`. */
export function toLocalDate(instant: Date, timeZone: string): LocalDate {
	const wall = new Date(wallClockMs(instant, timeZone));
	return { year: wall.getUTCFullYear(), month: wall.getUTCMonth() + 1, day: wall.getUTCDate() };
}

/** UTC instant of the local wall-clock time `date` hh:mm:ss.ms in `timeZone`. */
export function zonedInstant(
	date: LocalDate,
	timeZone: string,
	hours = 0,
	minutes = 0,
	seconds = 0,
	ms = 0,
): Date {
	const wall = Date.UTC(date.year, date.month - 1, date.day, hours, minutes, seconds, ms);
	const offset = (instant: number) => wallClockMs(new Date(instant), timeZone) - instant;
	// Second pass corrects for an offset change (DST) between the guess and the result.
	const guess = wall - offset(wall);
	return new Date(wall - offset(guess));
}

/** End of the local day `date` (23:59:59.999) in `timeZone`. */
export function endOfLocalDay(date: LocalDate, timeZone: string): Date {
	return zonedInstant(date, timeZone, 23, 59, 59, 999);
}

/**
 * Calendar-day storage rule: a calendar day `D` (e.g. `Transaction.date`) is stored as
 * `D 00:00:00.000Z`, whatever the profile timezone. Ranges over such values go from
 * `toUtcDayStart(first)` to `toUtcDayEnd(last)`; local instants never filter them.
 */

/** `date` at 00:00:00.000Z: how a calendar day is stored. */
export function toUtcDayStart(date: LocalDate): Date {
	return new Date(Date.UTC(date.year, date.month - 1, date.day));
}

/** Last instant of the stored calendar day `date` (23:59:59.999Z). */
export function toUtcDayEnd(date: LocalDate): Date {
	return new Date(Date.UTC(date.year, date.month - 1, date.day, 23, 59, 59, 999));
}

/** Today's calendar date in `timeZone`. */
export function localToday(timeZone: string, now: Date = new Date()): LocalDate {
	return toLocalDate(now, timeZone);
}

/** Calendar day named by a stored value (its UTC year/month/day). */
export function utcCalendarDay(instant: Date): LocalDate {
	return {
		year: instant.getUTCFullYear(),
		month: instant.getUTCMonth() + 1,
		day: instant.getUTCDate(),
	};
}

/** Calendar date `days` after `date` (negative moves back). */
export function addLocalDays(date: LocalDate, days: number): LocalDate {
	return utcCalendarDay(new Date(toUtcDayStart(date).getTime() + days * DAY_MS));
}

/** `day` of the given month clamped to the month length. `month` may overflow (13 = next January). */
export function localDateInMonth(year: number, month: number, day: number): LocalDate {
	const first = new Date(Date.UTC(year, month - 1, 1));
	const lastDay = new Date(
		Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
	).getUTCDate();
	return {
		year: first.getUTCFullYear(),
		month: first.getUTCMonth() + 1,
		day: Math.min(day, lastDay),
	};
}

/** Negative when a < b, 0 when equal, positive when a > b. */
export function compareLocalDates(a: LocalDate, b: LocalDate): number {
	return toUtcDayStart(a).getTime() - toUtcDayStart(b).getTime();
}

/** Parses a `YYYY-MM-DD` calendar date; null when it is malformed or not a real date. */
export function parseIsoLocalDate(value: string): LocalDate | null {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
	const [year, month, day] = value.split("-").map(Number);
	const parsed = { year, month, day };
	if (!year || month < 1 || month > 12 || day < 1) return null;
	return compareLocalDates(localDateInMonth(year, month, day), parsed) === 0 ? parsed : null;
}

/** Day count of a statement period and the 0-based day each instant falls on. */
export interface PeriodDayCounter {
	count: number;
	dayOf(instant: Date): number;
}

/**
 * Days of a statement period, used for the average daily balance and the interest days.
 *
 * - Period ending at 23:59:59.999 local (every tz-based period, including the first one
 *   after a legacy UTC statement): local days. Day 0 is the local date whose midnight is
 *   nearest to `start`, i.e. the calendar day a legacy 00:00Z start named (Mexico City
 *   Nov 15 18:00 → Nov 16). Hours before it fold into day 0, so the last day of the
 *   previous statement is never charged twice.
 * - Any other end (legacy rows stored at 23:59:59.999Z): elapsed 24h days from `start`,
 *   which reproduces the original UTC day count and buckets, DST included.
 *
 * Never counts more days than the elapsed time rounded up.
 */
export function periodDayCounter(start: Date, end: Date, timeZone: string): PeriodDayCounter {
	const elapsedDays = Math.ceil((end.getTime() - start.getTime() + 1) / DAY_MS);
	if (wallClockMs(end, timeZone) % DAY_MS !== DAY_MS - 1) {
		return {
			count: elapsedDays,
			dayOf: (instant) => Math.floor((instant.getTime() - start.getTime()) / DAY_MS),
		};
	}
	const first = toLocalDate(new Date(start.getTime() + DAY_MS / 2), timeZone);
	const dayOf = (instant: Date) =>
		Math.round(compareLocalDates(toLocalDate(instant, timeZone), first) / DAY_MS);
	return { count: Math.min(dayOf(end) + 1, elapsedDays), dayOf };
}

/**
 * Last instant of the due day for a `paymentDueDate` stored as the start of that day:
 * one wall-clock day after the stored instant, minus 1 ms. Due dates stored before
 * the profile-timezone change hold 00:00Z, so their due day ends at 23:59:59.999Z.
 */
export function endOfDueDay(paymentDueDate: Date, timeZone: string): Date {
	const wall = wallClockMs(paymentDueDate, timeZone) + DAY_MS - 1;
	const w = new Date(wall);
	return zonedInstant(
		{ year: w.getUTCFullYear(), month: w.getUTCMonth() + 1, day: w.getUTCDate() },
		timeZone,
		w.getUTCHours(),
		w.getUTCMinutes(),
		w.getUTCSeconds(),
		w.getUTCMilliseconds(),
	);
}
