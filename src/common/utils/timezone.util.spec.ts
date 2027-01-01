import {
	addLocalDays,
	compareLocalDates,
	DEFAULT_TIMEZONE,
	localToday,
	resolveTimeZone,
	toLocalDate,
	toUtcDayEnd,
	toUtcDayStart,
	utcCalendarDay,
} from "./timezone.util";

const MX = "America/Mexico_City";
const TOKYO = "Asia/Tokyo";
const NY = "America/New_York";

describe("timezone.util", () => {
	describe("toUtcDayStart / toUtcDayEnd", () => {
		it("returns the stored bounds of a calendar day", () => {
			const day = { year: 2026, month: 12, day: 30 };
			expect(toUtcDayStart(day).toISOString()).toBe("2026-12-30T00:00:00.000Z");
			expect(toUtcDayEnd(day).toISOString()).toBe("2026-12-30T23:59:59.999Z");
		});

		it("handles leap days", () => {
			expect(toUtcDayEnd({ year: 2028, month: 2, day: 29 }).toISOString()).toBe(
				"2028-02-29T23:59:59.999Z",
			);
		});
	});

	describe("utcCalendarDay", () => {
		it("reads a stored D 00:00Z value as the calendar day D", () => {
			expect(utcCalendarDay(new Date("2026-12-30T00:00:00.000Z"))).toEqual({
				year: 2026,
				month: 12,
				day: 30,
			});
		});

		it("ignores the time of day", () => {
			expect(utcCalendarDay(new Date("2026-12-30T23:59:59.999Z"))).toEqual({
				year: 2026,
				month: 12,
				day: 30,
			});
		});

		it("round-trips with toUtcDayStart", () => {
			const day = { year: 2027, month: 1, day: 1 };
			expect(utcCalendarDay(toUtcDayStart(day))).toEqual(day);
		});
	});

	describe("localToday", () => {
		it("returns the local date in Mexico City at 20:30 local (already next day in UTC)", () => {
			expect(localToday(MX, new Date("2026-12-31T02:30:00.000Z"))).toEqual({
				year: 2026,
				month: 12,
				day: 30,
			});
		});

		it("returns the local date in Tokyo at 07:00 local (still previous day in UTC)", () => {
			expect(localToday(TOKYO, new Date("2026-12-30T22:00:00.000Z"))).toEqual({
				year: 2026,
				month: 12,
				day: 31,
			});
		});
	});

	describe("toLocalDate", () => {
		it("resolves Mexico City 20:30 local", () => {
			expect(toLocalDate(new Date("2026-12-31T02:30:00.000Z"), MX)).toEqual({
				year: 2026,
				month: 12,
				day: 30,
			});
		});

		it("resolves Tokyo 07:00 local", () => {
			expect(toLocalDate(new Date("2026-12-30T22:00:00.000Z"), TOKYO)).toEqual({
				year: 2026,
				month: 12,
				day: 31,
			});
		});

		it.each([
			["2026-03-08T06:30:00.000Z", 8], // 01:30 EST, before the spring-forward gap
			["2026-03-08T07:30:00.000Z", 8], // 03:30 EDT, after the gap
			["2026-03-09T03:30:00.000Z", 8], // 23:30 EDT
			["2026-03-09T04:30:00.000Z", 9], // 00:30 EDT next day
		])("resolves New York on the spring DST day (%s)", (iso, day) => {
			expect(toLocalDate(new Date(iso), NY)).toEqual({ year: 2026, month: 3, day });
		});

		it.each([
			["2026-11-01T05:30:00.000Z", 1], // 01:30 EDT
			["2026-11-01T06:30:00.000Z", 1], // 01:30 EST (repeated hour)
			["2026-11-02T04:30:00.000Z", 1], // 23:30 EST
			["2026-11-02T05:30:00.000Z", 2], // 00:30 EST next day
		])("resolves New York on the fall DST day (%s)", (iso, day) => {
			expect(toLocalDate(new Date(iso), NY)).toEqual({ year: 2026, month: 11, day });
		});
	});

	describe("resolveTimeZone", () => {
		it("keeps a valid IANA zone", () => {
			expect(resolveTimeZone(TOKYO)).toBe(TOKYO);
		});

		it("falls back to the default for an invalid zone", () => {
			expect(resolveTimeZone("Mars/Olympus")).toBe(DEFAULT_TIMEZONE);
		});

		it.each([null, undefined, ""])("falls back to the default for %p", (value) => {
			expect(resolveTimeZone(value)).toBe(DEFAULT_TIMEZONE);
		});
	});

	describe("addLocalDays / compareLocalDates", () => {
		it("crosses month and year boundaries", () => {
			expect(addLocalDays({ year: 2026, month: 12, day: 30 }, 2)).toEqual({
				year: 2027,
				month: 1,
				day: 1,
			});
			expect(addLocalDays({ year: 2026, month: 3, day: 1 }, -1)).toEqual({
				year: 2026,
				month: 2,
				day: 28,
			});
		});

		it("orders calendar dates", () => {
			const a = { year: 2026, month: 12, day: 30 };
			const b = { year: 2026, month: 12, day: 31 };
			expect(compareLocalDates(a, b)).toBeLessThan(0);
			expect(compareLocalDates(b, a)).toBeGreaterThan(0);
			expect(compareLocalDates(a, { ...a })).toBe(0);
		});
	});
});
