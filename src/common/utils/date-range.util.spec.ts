import { parseRangeEnd, parseRangeStart } from "./date-range.util";

describe("date-range.util", () => {
	describe("parseRangeStart", () => {
		it("returns undefined when no value is given", () => {
			expect(parseRangeStart(undefined)).toBeUndefined();
			expect(parseRangeStart("")).toBeUndefined();
		});

		it("starts a date-only value at the start of that calendar day", () => {
			expect(parseRangeStart("2026-12-01")).toEqual(new Date("2026-12-01T00:00:00.000Z"));
		});

		it("keeps a full ISO instant as sent", () => {
			expect(parseRangeStart("2026-12-01T06:00:00.000Z")).toEqual(
				new Date("2026-12-01T06:00:00.000Z"),
			);
		});
	});

	describe("parseRangeEnd", () => {
		it("returns undefined when no value is given", () => {
			expect(parseRangeEnd(undefined)).toBeUndefined();
		});

		it("includes the whole calendar day of a date-only value", () => {
			const to = parseRangeEnd("2026-12-30");
			expect(to).toEqual(new Date("2026-12-30T23:59:59.999Z"));
			const row = new Date("2026-12-30T18:00:00.000Z");
			expect(row.getTime()).toBeLessThanOrEqual(to?.getTime() ?? 0);
		});

		it("keeps a full ISO instant as sent", () => {
			expect(parseRangeEnd("2026-12-30T12:00:00.000Z")).toEqual(
				new Date("2026-12-30T12:00:00.000Z"),
			);
		});
	});
});
