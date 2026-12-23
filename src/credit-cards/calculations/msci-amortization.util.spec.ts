import { Prisma } from "../../generated/prisma/client";
import {
	frenchInstallment,
	frenchMonthlyPayment,
	frenchRemainingPrincipal,
	ivaOn,
} from "./msci-amortization.util";

const Decimal = Prisma.Decimal;

// 12,000 at 24% annual over 6 months: r = 2% monthly, fixed payment 2,142.31
const PLAN = {
	principal: new Decimal(12000),
	annualRate: new Decimal("0.24"),
	totalMonths: 6,
	monthlyAmount: new Decimal("2142.31"),
};

describe("ivaOn", () => {
	it("charges 16% rounded to cents", () => {
		expect(ivaOn(new Decimal(240)).toFixed(2)).toBe("38.40");
		expect(ivaOn(new Decimal("201.95")).toFixed(2)).toBe("32.31");
	});
});

describe("frenchMonthlyPayment", () => {
	it("computes P·r / (1 − (1 + r)^−n) with r = annual / 12", () => {
		expect(frenchMonthlyPayment(12000, 0.24, 6).toFixed(2)).toBe("2142.31");
	});

	it("splits evenly when the rate is 0", () => {
		expect(frenchMonthlyPayment(1000, 0, 3).toFixed(2)).toBe("333.33");
	});
});

describe("frenchInstallment", () => {
	it("bills interest on the opening balance and IVA on top (month 1)", () => {
		const first = frenchInstallment(PLAN, 1);

		expect(first.openingBalance.toFixed(2)).toBe("12000.00");
		expect(first.interest.toFixed(2)).toBe("240.00");
		expect(first.iva.toFixed(2)).toBe("38.40");
		expect(first.principal.toFixed(2)).toBe("1902.31");
		expect(first.amount.toFixed(2)).toBe("2142.31");
		expect(first.amount.add(first.iva).toFixed(2)).toBe("2180.71");
		expect(first.closingBalance.toFixed(2)).toBe("10097.69");
	});

	it("lowers the interest as the balance declines (month 2)", () => {
		const second = frenchInstallment(PLAN, 2);

		expect(second.interest.toFixed(2)).toBe("201.95");
		expect(second.iva.toFixed(2)).toBe("32.31");
		expect(second.amount.add(second.iva).toFixed(2)).toBe("2174.62");
	});

	it("closes the plan exactly at the last installment (month 6 due 2,149.03)", () => {
		const last = frenchInstallment(PLAN, 6);

		expect(last.openingBalance.toFixed(2)).toBe("2100.30");
		expect(last.interest.toFixed(2)).toBe("42.01");
		expect(last.iva.toFixed(2)).toBe("6.72");
		expect(last.principal.toFixed(2)).toBe("2100.30");
		expect(last.amount.add(last.iva).toFixed(2)).toBe("2149.03");
		expect(last.closingBalance.toFixed(2)).toBe("0.00");
	});

	it("adjusts the last payment so the principal adds up to the purchase", () => {
		const plan = { principal: 1000, annualRate: 0, totalMonths: 3, monthlyAmount: 333.33 };
		const all = [1, 2, 3].map((k) => frenchInstallment(plan, k));

		expect(all.map((i) => i.amount.toFixed(2))).toEqual(["333.33", "333.33", "333.34"]);
		expect(all.every((i) => i.interest.isZero() && i.iva.isZero())).toBe(true);
		expect(all[2].closingBalance.toFixed(2)).toBe("0.00");
	});

	it("walks the schedule with a bank-provided payment (imported plans)", () => {
		// Bank says 2,150.00: more principal each month than the computed 2,142.31
		const imported = { ...PLAN, monthlyAmount: new Decimal(2150) };
		const first = frenchInstallment(imported, 1);

		expect(first.interest.toFixed(2)).toBe("240.00");
		expect(first.principal.toFixed(2)).toBe("1910.00");
		expect(frenchInstallment(imported, 6).closingBalance.toFixed(2)).toBe("0.00");
	});

	it("never amortizes a negative principal when the payment is below the interest", () => {
		const low = { ...PLAN, monthlyAmount: new Decimal(100) };
		const first = frenchInstallment(low, 1);

		expect(first.principal.toFixed(2)).toBe("0.00");
		expect(first.closingBalance.toFixed(2)).toBe("12000.00");
	});
});

describe("frenchRemainingPrincipal", () => {
	it("is the purchase before any installment", () => {
		expect(frenchRemainingPrincipal(PLAN, 0).toFixed(2)).toBe("12000.00");
	});

	it("is the closing balance after the billed installments", () => {
		expect(frenchRemainingPrincipal(PLAN, 1).toFixed(2)).toBe("10097.69");
		expect(frenchRemainingPrincipal(PLAN, 5).toFixed(2)).toBe("2100.30");
	});

	it("is 0 once every installment was billed", () => {
		expect(frenchRemainingPrincipal(PLAN, 6).toFixed(2)).toBe("0.00");
	});
});
