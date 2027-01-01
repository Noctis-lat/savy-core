import { Prisma } from "../../generated/prisma/client";
import { computeNetWorth, splitLiabilityBalance } from "./net-worth.util";

describe("computeNetWorth", () => {
	it("returns all zeros (never -0) for an empty list", () => {
		const result = computeNetWorth([]);
		expect(result).toEqual({ netWorth: 0, liquidity: 0, debt: 0, creditInFavor: 0 });
		for (const value of Object.values(result)) {
			expect(Object.is(value, -0)).toBe(false);
		}
	});

	it("sums only assets into liquidity and netWorth", () => {
		const result = computeNetWorth([
			{ type: "DEBIT", balance: 150000 },
			{ type: "CASH", balance: "30050" },
		]);
		expect(result).toEqual({ netWorth: 180050, liquidity: 180050, debt: 0, creditInFavor: 0 });
	});

	it("counts a positive card balance as debt", () => {
		const result = computeNetWorth([
			{ type: "DEBIT", balance: 10000 },
			{ type: "CREDIT", balance: 3000 },
		]);
		expect(result).toEqual({ netWorth: 7000, liquidity: 10000, debt: 3000, creditInFavor: 0 });
	});

	it("counts a negative card balance as credit in favor, not debt", () => {
		const result = computeNetWorth([
			{ type: "DEBIT", balance: 206000 },
			{ type: "CREDIT", balance: -11700 },
		]);
		expect(result.debt).toBe(0);
		expect(result.creditInFavor).toBe(11700);
		expect(result.netWorth).toBe(217700);
	});

	it("does not net a card in favor against a card with debt", () => {
		const result = computeNetWorth([
			{ type: "CREDIT", balance: 5000 },
			{ type: "CREDIT", balance: -1000 },
		]);
		expect(result).toEqual({ netWorth: -4000, liquidity: 0, debt: 5000, creditInFavor: 1000 });
	});

	it("counts a LOAN balance as debt", () => {
		const result = computeNetWorth([
			{ type: "DEBIT", balance: 1000 },
			{ type: "LOAN", balance: new Prisma.Decimal(150000) },
		]);
		expect(result).toEqual({ netWorth: -149000, liquidity: 1000, debt: 150000, creditInFavor: 0 });
	});

	it("lets a DEBIT overdraft reduce liquidity", () => {
		const result = computeNetWorth([
			{ type: "DEBIT", balance: 1000 },
			{ type: "DEBIT", balance: -250 },
		]);
		expect(result).toEqual({ netWorth: 750, liquidity: 750, debt: 0, creditInFavor: 0 });
	});

	it("sums with decimal arithmetic and rounds the totals to whole cents", () => {
		// Legacy fractional balances: 100.4 + 200.2 = 300.6 → 301; 0.1 + 0.2 = 0.3 → 0
		const result = computeNetWorth([
			{ type: "DEBIT", balance: 100.4 },
			{ type: "CASH", balance: "200.2" },
			{ type: "CREDIT", balance: "0.1" },
			{ type: "CREDIT", balance: "0.2" },
		]);
		expect(result.liquidity).toBe(301);
		expect(result.debt).toBe(0);
		// 300.6 − 0.3 = 300.3 → 300
		expect(result.netWorth).toBe(300);
		expect(Object.is(result.netWorth, -0)).toBe(false);
	});
});

describe("splitLiabilityBalance", () => {
	it.each([
		["250075", { debt: 250075, creditInFavor: 0 }],
		[0, { debt: 0, creditInFavor: 0 }],
		[new Prisma.Decimal(-31040), { debt: 0, creditInFavor: 31040 }],
		// Fractional cents round to whole cents
		[new Prisma.Decimal("-310.5"), { debt: 0, creditInFavor: 311 }],
	])("splits %p", (balance, expected) => {
		const result = splitLiabilityBalance(balance);
		expect(result).toEqual(expected);
		expect(Object.is(result.debt, -0)).toBe(false);
	});
});
