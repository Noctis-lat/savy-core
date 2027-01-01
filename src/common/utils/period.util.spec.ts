import { computePeriodRange } from "./period.util";

const iso = (s: string) => new Date(s);
const MX = "America/Mexico_City";
const TOKYO = "Asia/Tokyo";
const NY = "America/New_York";

describe("computePeriodRange", () => {
	it("day at 20:30 in Mexico City (next day in UTC) is the local date", () => {
		expect(computePeriodRange("day", MX, iso("2026-12-31T02:30:00.000Z"))).toEqual({
			start: iso("2026-12-30T00:00:00.000Z"),
			end: iso("2026-12-30T23:59:59.999Z"),
			label: "2026-12-30",
			periodLabel: "Diciembre 2026",
		});
	});

	it("day at 07:00 in Tokyo (previous day in UTC) is the local date", () => {
		const range = computePeriodRange("day", TOKYO, iso("2026-12-30T22:00:00.000Z"));
		expect(range.start).toEqual(iso("2026-12-31T00:00:00.000Z"));
		expect(range.end).toEqual(iso("2026-12-31T23:59:59.999Z"));
		expect(range.label).toBe("2026-12-31");
	});

	it("day late on the New York DST day stays on that day", () => {
		// 23:30 EDT on 2026-03-08, the spring-forward day.
		const range = computePeriodRange("day", NY, iso("2026-03-09T03:30:00.000Z"));
		expect(range.start).toEqual(iso("2026-03-08T00:00:00.000Z"));
		expect(range.end).toEqual(iso("2026-03-08T23:59:59.999Z"));
	});

	it("month on the last day at 19:00 in Mexico City is still that month", () => {
		expect(computePeriodRange("month", MX, iso("2027-01-01T01:00:00.000Z"))).toEqual({
			start: iso("2026-12-01T00:00:00.000Z"),
			end: iso("2026-12-31T23:59:59.999Z"),
			label: "2026-12",
			periodLabel: "Diciembre 2026",
		});
	});

	it("falls back to the month for an unknown period", () => {
		const range = computePeriodRange("nope", MX, iso("2027-02-10T18:00:00.000Z"));
		expect(range.start).toEqual(iso("2027-02-01T00:00:00.000Z"));
		expect(range.end).toEqual(iso("2027-02-28T23:59:59.999Z"));
	});

	it("other_month in January is December of the previous year", () => {
		expect(computePeriodRange("other_month", MX, iso("2027-01-15T18:00:00.000Z"))).toEqual({
			start: iso("2026-12-01T00:00:00.000Z"),
			end: iso("2026-12-31T23:59:59.999Z"),
			label: "2026-12",
			periodLabel: "Diciembre 2026",
		});
	});

	it.each([
		"2026-12-26T06:05:00.000Z", // 00:05 local
		"2026-12-26T18:00:00.000Z", // 12:00 local
		"2026-12-27T05:55:00.000Z", // 23:55 local
	])("week queried at any hour of Dec 26 in Mexico City is Dec 20..Dec 26 (%s)", (now) => {
		expect(computePeriodRange("week", MX, iso(now))).toEqual({
			start: iso("2026-12-20T00:00:00.000Z"),
			end: iso("2026-12-26T23:59:59.999Z"),
			label: "2026-12-26",
			periodLabel: "Últimos 7 días",
		});
	});

	it.each([
		["quarter", "2026-09-28T00:00:00.000Z", "2026-12", "Últimos 3 meses"],
		["semester", "2026-06-30T00:00:00.000Z", "2026-12", "Últimos 6 meses"],
		["year", "2025-12-27T00:00:00.000Z", "2026", "Últimos 12 meses"],
	])("%s spans N calendar days ending today", (period, start, label, periodLabel) => {
		expect(computePeriodRange(period, MX, iso("2026-12-26T18:00:00.000Z"))).toEqual({
			start: iso(start),
			end: iso("2026-12-26T23:59:59.999Z"),
			label,
			periodLabel,
		});
	});
});
