import { Prisma } from "../../generated/prisma/client";
import { formatMoney, roundMoney } from "./money.util";

describe("roundMoney", () => {
	it("rounds to whole cents half up", () => {
		expect(roundMoney(new Prisma.Decimal("214230.5")).toNumber()).toBe(214231);
		expect(roundMoney(new Prisma.Decimal("214230.49")).toNumber()).toBe(214230);
		expect(roundMoney(33333.333).toNumber()).toBe(33333);
		expect(roundMoney("-10.5").toNumber()).toBe(-11);
	});

	it("keeps integer cents unchanged", () => {
		expect(roundMoney(120000).toNumber()).toBe(120000);
	});
});

describe("formatMoney", () => {
	it("formats cents as pesos with a currency symbol", () => {
		expect(formatMoney(123456)).toBe("$1,234.56");
		expect(formatMoney(new Prisma.Decimal(90000))).toBe("$900.00");
		expect(formatMoney(5)).toBe("$0.05");
	});
});
