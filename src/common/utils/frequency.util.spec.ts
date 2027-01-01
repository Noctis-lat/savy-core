import { toAnnualAmount, toMonthlyAmount, toMonthlyIncome } from "./frequency.util";

describe("frequency.util", () => {
	describe("toMonthlyAmount", () => {
		it("multiplies weekly amounts by 4.33", () => {
			expect(toMonthlyAmount(100, "WEEKLY")).toBeCloseTo(433, 10);
		});

		it("multiplies biweekly amounts by 2", () => {
			expect(toMonthlyAmount(100, "BIWEEKLY")).toBe(200);
		});

		it("keeps monthly amounts unchanged", () => {
			expect(toMonthlyAmount(100, "MONTHLY")).toBe(100);
		});

		it("divides yearly amounts by 12", () => {
			expect(toMonthlyAmount(120000, "YEARLY")).toBeCloseTo(10000, 10);
		});

		it("does not round the result", () => {
			expect(toMonthlyAmount(100, "YEARLY")).toBeCloseTo(8.333333333, 8);
			expect(Number.isInteger(toMonthlyAmount(100, "YEARLY"))).toBe(false);
		});
	});

	describe("toAnnualAmount", () => {
		it("multiplies weekly amounts by 52", () => {
			expect(toAnnualAmount(100, "WEEKLY")).toBe(5200);
		});

		it("multiplies biweekly amounts by 24", () => {
			expect(toAnnualAmount(100, "BIWEEKLY")).toBe(2400);
		});

		it("multiplies monthly amounts by 12", () => {
			expect(toAnnualAmount(100, "MONTHLY")).toBe(1200);
		});

		it("keeps yearly amounts unchanged", () => {
			expect(toAnnualAmount(120000, "YEARLY")).toBe(120000);
		});
	});

	describe("toMonthlyIncome", () => {
		it("normalizes income frequencies to a monthly amount", () => {
			expect(toMonthlyIncome(100, "WEEKLY")).toBeCloseTo(433, 10);
			expect(toMonthlyIncome(100, "BIWEEKLY")).toBe(200);
			expect(toMonthlyIncome(100, "MONTHLY")).toBe(100);
		});
	});
});
