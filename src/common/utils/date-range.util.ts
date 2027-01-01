import { parseIsoLocalDate, toUtcDayEnd, toUtcDayStart } from "./timezone.util";

/**
 * Lower bound of a `from` query value. A date-only `YYYY-MM-DD` names a calendar day
 * and starts at its 00:00:00.000Z; a full ISO instant is kept as sent.
 */
export function parseRangeStart(value?: string): Date | undefined {
	if (!value) return undefined;
	const day = parseIsoLocalDate(value);
	return day ? toUtcDayStart(day) : new Date(value);
}

/**
 * Upper bound of a `to` query value. A date-only `YYYY-MM-DD` includes the whole
 * calendar day (up to 23:59:59.999Z); a full ISO instant is kept as sent.
 */
export function parseRangeEnd(value?: string): Date | undefined {
	if (!value) return undefined;
	const day = parseIsoLocalDate(value);
	return day ? toUtcDayEnd(day) : new Date(value);
}
