import { computePeriodRange } from "./period.util";
import { computePreviousRange, effectiveRangeEnd } from "./period-comparison.util";

const iso = (s: string) => new Date(s);

describe("computePreviousRange", () => {
	afterEach(() => jest.useRealTimers());

	const previousFor = (period: string, now: string) => {
		jest.useFakeTimers().setSystemTime(iso(now));
		const { start, end } = computePeriodRange(period);
		return computePreviousRange({ period, start, end, now: iso(now) });
	};

	it("day: yesterday from 00:00 up to the same time of day", () => {
		expect(previousFor("day", "2026-12-26T15:30:00.000Z")).toEqual({
			from: iso("2026-12-25T00:00:00.000Z"),
			to: iso("2026-12-25T15:30:00.000Z"),
			toInclusive: true,
		});
	});

	it("month mid-month: previous month from day 1 up to the same day and time", () => {
		expect(previousFor("month", "2026-12-26T15:30:00.000Z")).toEqual({
			from: iso("2026-11-01T00:00:00.000Z"),
			to: iso("2026-11-26T15:30:00.000Z"),
			toInclusive: true,
		});
	});

	it("month on the 31st: clamps to the end of the last day of February", () => {
		expect(previousFor("month", "2027-03-31T10:00:00.000Z")).toEqual({
			from: iso("2027-02-01T00:00:00.000Z"),
			to: iso("2027-02-28T23:59:59.999Z"),
			toInclusive: true,
		});
		expect(previousFor("month", "2028-03-31T10:00:00.000Z")?.to).toEqual(
			iso("2028-02-29T23:59:59.999Z"),
		);
	});

	it("month in January: compares against December of the previous year", () => {
		expect(previousFor("month", "2027-01-15T08:00:00.000Z")).toEqual({
			from: iso("2026-12-01T00:00:00.000Z"),
			to: iso("2026-12-15T08:00:00.000Z"),
			toInclusive: true,
		});
	});

	it("other_month: the whole calendar month before it", () => {
		expect(previousFor("other_month", "2026-12-26T15:30:00.000Z")).toEqual({
			from: iso("2026-10-01T00:00:00.000Z"),
			to: iso("2026-10-31T23:59:59.999Z"),
			toInclusive: true,
		});
	});

	it("rolling week: the same-length window right before, with an exclusive end", () => {
		expect(previousFor("week", "2026-12-26T15:30:00.000Z")).toEqual({
			from: iso("2026-12-12T15:30:00.000Z"),
			to: iso("2026-12-19T15:30:00.000Z"),
			toInclusive: false,
		});
	});

	it("custom past range: same length before it, using the actual end", () => {
		expect(
			computePreviousRange({
				start: iso("2026-07-10T00:00:00.000Z"),
				end: iso("2026-07-20T00:00:00.000Z"),
				now: iso("2026-12-26T00:00:00.000Z"),
			}),
		).toEqual({
			from: iso("2026-06-30T00:00:00.000Z"),
			to: iso("2026-07-10T00:00:00.000Z"),
			toInclusive: false,
		});
	});

	it("custom in-progress range: length is measured up to now", () => {
		expect(
			computePreviousRange({
				start: iso("2026-12-20T00:00:00.000Z"),
				end: iso("2026-12-31T23:59:59.999Z"),
				now: iso("2026-12-26T00:00:00.000Z"),
			}),
		).toEqual({
			from: iso("2026-12-14T00:00:00.000Z"),
			to: iso("2026-12-20T00:00:00.000Z"),
			toInclusive: false,
		});
	});

	it("returns null when from or to is missing, or the range is inverted", () => {
		const now = iso("2026-12-26T00:00:00.000Z");
		expect(computePreviousRange({ start: iso("2026-12-01T00:00:00.000Z"), now })).toBeNull();
		expect(computePreviousRange({ end: iso("2026-12-01T00:00:00.000Z"), now })).toBeNull();
		expect(computePreviousRange({ now })).toBeNull();
		expect(
			computePreviousRange({
				start: iso("2026-12-10T00:00:00.000Z"),
				end: iso("2026-12-01T00:00:00.000Z"),
				now,
			}),
		).toBeNull();
	});
});

describe("effectiveRangeEnd", () => {
	const start = iso("2026-12-01T00:00:00.000Z");
	const end = iso("2026-12-31T23:59:59.999Z");

	it("clamps an in-progress range to now", () => {
		const now = iso("2026-12-26T12:00:00.000Z");
		expect(effectiveRangeEnd(start, end, now)).toEqual(now);
	});

	it("keeps the end of a past range", () => {
		expect(effectiveRangeEnd(start, end, iso("2027-02-01T00:00:00.000Z"))).toEqual(end);
	});

	it("keeps the end of a range that starts in the future", () => {
		expect(effectiveRangeEnd(start, end, iso("2026-11-01T00:00:00.000Z"))).toEqual(end);
	});
});
