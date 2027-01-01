import { Prisma } from "../../generated/prisma/client";
import {
	frenchInstallment,
	frenchMonthlyPayment,
	frenchRemainingPrincipal,
	ivaOn,
} from "./msci-amortization.util";

const Decimal = Prisma.Decimal;

// Amounts are integer cents. 1,200,000 cents (12,000.00) at 24% annual over 6 months:
// r = 2% monthly, fixed payment 24000 / (1 − 1.02^−6) = 214230.97… → 214231 cents
const PLAN = {
	principal: new Decimal(1200000),
	annualRate: new Decimal("0.24"),
	totalMonths: 6,
	monthlyAmount: new Decimal(214231),
};

describe("ivaOn", () => {
	it("charges 16% rounded to whole cents", () => {
		expect(ivaOn(new Decimal(24000)).toNumber()).toBe(3840);
		// 20195 × 0.16 = 3231.2
		expect(ivaOn(new Decimal(20195)).toNumber()).toBe(3231);
		// 4201 × 0.16 = 672.16
		expect(ivaOn(new Decimal(4201)).toNumber()).toBe(672);
	});
});

describe("frenchMonthlyPayment", () => {
	it("computes P·r / (1 − (1 + r)^−n) with r = annual / 12, in whole cents", () => {
		expect(frenchMonthlyPayment(1200000, 0.24, 6).toNumber()).toBe(214231);
	});

	it("splits evenly when the rate is 0", () => {
		// 100000 / 3 = 33333.33…
		expect(frenchMonthlyPayment(100000, 0, 3).toNumber()).toBe(33333);
	});
});

describe("frenchInstallment", () => {
	it("bills interest on the opening balance and IVA on top (month 1)", () => {
		const first = frenchInstallment(PLAN, 1);

		expect(first.openingBalance.toNumber()).toBe(1200000);
		expect(first.interest.toNumber()).toBe(24000);
		expect(first.iva.toNumber()).toBe(3840);
		expect(first.principal.toNumber()).toBe(190231);
		expect(first.amount.toNumber()).toBe(214231);
		expect(first.amount.add(first.iva).toNumber()).toBe(218071);
		expect(first.closingBalance.toNumber()).toBe(1009769);
	});

	it("lowers the interest as the balance declines (month 2)", () => {
		const second = frenchInstallment(PLAN, 2);

		// 1009769 × 0.02 = 20195.38
		expect(second.interest.toNumber()).toBe(20195);
		expect(second.iva.toNumber()).toBe(3231);
		expect(second.amount.add(second.iva).toNumber()).toBe(217462);
	});

	it("closes the plan exactly at the last installment (month 6 due 214,903 cents)", () => {
		const last = frenchInstallment(PLAN, 6);

		expect(last.openingBalance.toNumber()).toBe(210030);
		// 210030 × 0.02 = 4200.6
		expect(last.interest.toNumber()).toBe(4201);
		expect(last.iva.toNumber()).toBe(672);
		expect(last.principal.toNumber()).toBe(210030);
		expect(last.amount.add(last.iva).toNumber()).toBe(214903);
		expect(last.closingBalance.toNumber()).toBe(0);
	});

	it("bills every installment of the schedule in whole cents", () => {
		const all = [1, 2, 3, 4, 5, 6].map((k) => frenchInstallment(PLAN, k));

		for (const row of all) {
			for (const value of [
				row.openingBalance,
				row.interest,
				row.iva,
				row.principal,
				row.amount,
				row.closingBalance,
			]) {
				expect(value.isInteger()).toBe(true);
			}
		}
		const principal = all.reduce((sum, row) => sum.add(row.principal), new Decimal(0));
		expect(principal.toNumber()).toBe(1200000);
		expect(all[5].closingBalance.toNumber()).toBe(0);
	});

	it("adjusts the last payment so the principal adds up to the purchase", () => {
		const plan = { principal: 100000, annualRate: 0, totalMonths: 3, monthlyAmount: 33333 };
		const all = [1, 2, 3].map((k) => frenchInstallment(plan, k));

		expect(all.map((i) => i.amount.toNumber())).toEqual([33333, 33333, 33334]);
		expect(all.every((i) => i.interest.isZero() && i.iva.isZero())).toBe(true);
		expect(all[2].closingBalance.toNumber()).toBe(0);
	});

	it("walks the schedule with a bank-provided payment (imported plans)", () => {
		// Bank says 215,000 cents: more principal each month than the computed 214,231
		const imported = { ...PLAN, monthlyAmount: new Decimal(215000) };
		const first = frenchInstallment(imported, 1);

		expect(first.interest.toNumber()).toBe(24000);
		expect(first.principal.toNumber()).toBe(191000);
		expect(frenchInstallment(imported, 6).closingBalance.toNumber()).toBe(0);
	});

	it("never amortizes a negative principal when the payment is below the interest", () => {
		const low = { ...PLAN, monthlyAmount: new Decimal(10000) };
		const first = frenchInstallment(low, 1);

		expect(first.principal.toNumber()).toBe(0);
		expect(first.closingBalance.toNumber()).toBe(1200000);
	});
});

describe("frenchRemainingPrincipal", () => {
	it("is the purchase before any installment", () => {
		expect(frenchRemainingPrincipal(PLAN, 0).toNumber()).toBe(1200000);
	});

	it("is the closing balance after the billed installments", () => {
		expect(frenchRemainingPrincipal(PLAN, 1).toNumber()).toBe(1009769);
		expect(frenchRemainingPrincipal(PLAN, 5).toNumber()).toBe(210030);
	});

	it("is 0 once every installment was billed", () => {
		expect(frenchRemainingPrincipal(PLAN, 6).toNumber()).toBe(0);
	});
});
