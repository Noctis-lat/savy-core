import { computePeriodRange } from "./period.util";
import { computePreviousRange, effectiveRangeEnd } from "./period-comparison.util";

const iso = (s: string) => new Date(s);
const MX = "America/Mexico_City";
const TOKYO = "Asia/Tokyo";

const range = (from: string, to: string) => ({
	from: iso(from),
	to: iso(to),
	toInclusive: true,
});

describe("computePreviousRange", () => {
	const previousFor = (period: string, now: string, timeZone = MX) => {
		const { start, end } = computePeriodRange(period, timeZone, iso(now));
		return computePreviousRange({ period, start, end, timeZone, now: iso(now) });
	};

	it("day: the whole calendar day before", () => {
		expect(previousFor("day", "2026-12-26T15:30:00.000Z")).toEqual(
			range("2026-12-25T00:00:00.000Z", "2026-12-25T23:59:59.999Z"),
		);
	});

	it("day at 20:30 in Mexico City (next day in UTC): the local yesterday", () => {
		expect(previousFor("day", "2026-12-31T02:30:00.000Z")).toEqual(
			range("2026-12-29T00:00:00.000Z", "2026-12-29T23:59:59.999Z"),
		);
	});

	it("month mid-month: previous month from day 1 up to the same day of month", () => {
		expect(previousFor("month", "2026-12-26T15:30:00.000Z")).toEqual(
			range("2026-11-01T00:00:00.000Z", "2026-11-26T23:59:59.999Z"),
		);
	});

	it("month on the 31st: clamps to the last day of February", () => {
		expect(previousFor("month", "2027-03-31T18:00:00.000Z")).toEqual(
			range("2027-02-01T00:00:00.000Z", "2027-02-28T23:59:59.999Z"),
		);
		expect(previousFor("month", "2028-03-31T18:00:00.000Z")?.to).toEqual(
			iso("2028-02-29T23:59:59.999Z"),
		);
	});

	it("month in January: compares against December of the previous year", () => {
		expect(previousFor("month", "2027-01-15T18:00:00.000Z")).toEqual(
			range("2026-12-01T00:00:00.000Z", "2026-12-15T23:59:59.999Z"),
		);
	});

	it("month in Tokyo at 07:00 local: uses the local day of month", () => {
		// 2026-12-30T22:00Z is Dec 31 07:00 in Tokyo.
		expect(previousFor("month", "2026-12-30T22:00:00.000Z", TOKYO)).toEqual(
			range("2026-11-01T00:00:00.000Z", "2026-11-30T23:59:59.999Z"),
		);
	});

	it("other_month: the whole calendar month before it", () => {
		expect(previousFor("other_month", "2026-12-26T15:30:00.000Z")).toEqual(
			range("2026-10-01T00:00:00.000Z", "2026-10-31T23:59:59.999Z"),
		);
	});

	it("rolling week: the 7 calendar days right before", () => {
		expect(previousFor("week", "2026-12-26T15:30:00.000Z")).toEqual(
			range("2026-12-13T00:00:00.000Z", "2026-12-19T23:59:59.999Z"),
		);
	});

	it("custom past range: same number of calendar days before it", () => {
		expect(
			computePreviousRange({
				start: iso("2026-07-10T00:00:00.000Z"),
				end: iso("2026-07-20T23:59:59.999Z"),
				timeZone: MX,
				now: iso("2026-12-26T00:00:00.000Z"),
			}),
		).toEqual(range("2026-06-29T00:00:00.000Z", "2026-07-09T23:59:59.999Z"));
	});

	it("custom in-progress range: day count is measured up to today", () => {
		expect(
			computePreviousRange({
				start: iso("2026-12-20T00:00:00.000Z"),
				end: iso("2026-12-31T23:59:59.999Z"),
				timeZone: MX,
				now: iso("2026-12-26T18:00:00.000Z"),
			}),
		).toEqual(range("2026-12-13T00:00:00.000Z", "2026-12-19T23:59:59.999Z"));
	});

	it("returns null when from or to is missing, or the range is inverted", () => {
		const now = iso("2026-12-26T00:00:00.000Z");
		const timeZone = MX;
		expect(
			computePreviousRange({ start: iso("2026-12-01T00:00:00.000Z"), timeZone, now }),
		).toBeNull();
		expect(
			computePreviousRange({ end: iso("2026-12-01T00:00:00.000Z"), timeZone, now }),
		).toBeNull();
		expect(computePreviousRange({ timeZone, now })).toBeNull();
		expect(
			computePreviousRange({
				start: iso("2026-12-10T00:00:00.000Z"),
				end: iso("2026-12-01T00:00:00.000Z"),
				timeZone,
				now,
			}),
		).toBeNull();
	});
});

describe("effectiveRangeEnd", () => {
	const start = iso("2026-12-01T00:00:00.000Z");
	const end = iso("2026-12-31T23:59:59.999Z");

	it("clamps an in-progress range to the end of the local today", () => {
		// 12:00Z is 06:00 on Dec 26 in Mexico City.
		expect(effectiveRangeEnd(start, end, MX, iso("2026-12-26T12:00:00.000Z"))).toEqual(
			iso("2026-12-26T23:59:59.999Z"),
		);
	});

	it("includes rows stored on today's calendar day in Tokyo at 07:00 local", () => {
		const today = iso("2026-12-31T00:00:00.000Z");
		const effEnd = effectiveRangeEnd(start, end, TOKYO, iso("2026-12-30T22:00:00.000Z"));
		expect(effEnd).toEqual(iso("2026-12-31T23:59:59.999Z"));
		expect(today.getTime()).toBeLessThanOrEqual(effEnd.getTime());
	});

	it("treats a range starting today in Tokyo as in progress", () => {
		const todayStart = iso("2026-12-31T00:00:00.000Z");
		const later = iso("2027-01-05T23:59:59.999Z");
		expect(effectiveRangeEnd(todayStart, later, TOKYO, iso("2026-12-30T22:00:00.000Z"))).toEqual(
			iso("2026-12-31T23:59:59.999Z"),
		);
	});

	it("keeps the end of a past range", () => {
		expect(effectiveRangeEnd(start, end, MX, iso("2027-02-01T00:00:00.000Z"))).toEqual(end);
	});

	it("keeps the end of a range that starts in the future", () => {
		expect(effectiveRangeEnd(start, end, MX, iso("2026-11-01T00:00:00.000Z"))).toEqual(end);
	});
});
