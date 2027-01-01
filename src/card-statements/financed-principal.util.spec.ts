import type { InstallmentPlanStatus } from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { financedPrincipalForPeriod, remainingPrincipal } from "./financed-principal.util";

const Decimal = Prisma.Decimal;
const START = new Date(2026, 8, 16);
const END = new Date(2026, 9, 15, 23, 59, 59, 999);

function plan(status: InstallmentPlanStatus, currentMonth: number, date: Date, updatedAt = START) {
	return {
		status,
		totalMonths: 3,
		currentMonth,
		updatedAt,
		transaction: { amount: new Decimal(3000), date },
	};
}

function run(
	plans: Array<ReturnType<typeof plan> & { cancelledAt?: Date | null; paidOffAt?: Date | null }>,
) {
	const { opening, movements } = financedPrincipalForPeriod(plans, START, END);
	return {
		opening: opening.toString(),
		movements: movements.map((m) => [m.date, m.delta.toString()]),
	};
}

describe("financedPrincipalForPeriod", () => {
	it("finances an earlier ACTIVE plan from the opening, minus the months already billed", () => {
		expect(run([plan("ACTIVE", 1, new Date(2026, 7, 1))])).toEqual({
			opening: "2000",
			movements: [],
		});
	});

	it("finances a purchase made inside the period from its own day", () => {
		const day = new Date(2026, 8, 25);
		expect(run([plan("ACTIVE", 0, day)])).toEqual({ opening: "0", movements: [[day, "-3000"]] });
	});

	it("releases a PAID_OFF plan on paidOffAt, not on its later updatedAt", () => {
		// Regression: a re-stamp or any other later write moves updatedAt past the period
		const paidOffAt = new Date(2026, 9, 1);
		const paidOff = {
			...plan("PAID_OFF", 1, new Date(2026, 7, 1), new Date(2026, 10, 20)),
			paidOffAt,
		};
		expect(run([paidOff])).toEqual({ opening: "2000", movements: [[paidOffAt, "2000"]] });
	});

	it("ignores a plan paid off before the period even if it was updated later", () => {
		const paidOff = {
			...plan("PAID_OFF", 1, new Date(2026, 7, 1), new Date(2026, 9, 1)),
			paidOffAt: new Date(2026, 8, 10),
		};
		expect(run([paidOff])).toEqual({ opening: "0", movements: [] });
	});

	it("falls back to updatedAt for a PAID_OFF plan without paidOffAt", () => {
		const payoff = new Date(2026, 9, 1);
		expect(run([plan("PAID_OFF", 1, new Date(2026, 7, 1), payoff)])).toEqual({
			opening: "2000",
			movements: [[payoff, "2000"]],
		});
	});

	it("releases a CANCELLED plan on cancelledAt, not on its later updatedAt", () => {
		const cancelledAt = new Date(2026, 9, 1);
		const cancelled = {
			...plan("CANCELLED", 1, new Date(2026, 7, 1), new Date(2026, 10, 20)),
			cancelledAt,
		};
		expect(run([cancelled])).toEqual({ opening: "2000", movements: [[cancelledAt, "2000"]] });
	});

	it("ignores a plan cancelled before the period even if it was updated later", () => {
		const cancelled = {
			...plan("CANCELLED", 1, new Date(2026, 7, 1), new Date(2026, 9, 1)),
			cancelledAt: new Date(2026, 8, 10),
		};
		expect(run([cancelled])).toEqual({ opening: "0", movements: [] });
	});

	it("falls back to updatedAt for a CANCELLED plan without cancelledAt", () => {
		const updatedAt = new Date(2026, 9, 3);
		expect(run([plan("CANCELLED", 1, new Date(2026, 7, 1), updatedAt)])).toEqual({
			opening: "2000",
			movements: [[updatedAt, "2000"]],
		});
	});

	it("ignores plans paid off before the period and completed plans", () => {
		expect(
			run([
				plan("PAID_OFF", 1, new Date(2026, 6, 1), new Date(2026, 8, 1)),
				plan("COMPLETED", 3, new Date(2026, 6, 1)),
			]),
		).toEqual({ opening: "0", movements: [] });
	});
});

describe("remainingPrincipal", () => {
	const msci = {
		type: "MSCI" as const,
		totalMonths: 6,
		currentMonth: 2,
		// Cents: 1,200,000 at 24% over 6, French payment 214,231
		monthlyAmount: new Decimal(214231),
		interestRate: new Decimal("0.24"),
		transaction: { amount: new Decimal(1200000), date: new Date(2026, 7, 1) },
	};

	it("FRENCH MSCI: the schedule balance after the billed installments", () => {
		expect(remainingPrincipal({ ...msci, amortization: "FRENCH" }).toFixed(2)).toBe("815733.00");
	});

	it("LEGACY_FLAT MSCI keeps the linear share", () => {
		expect(remainingPrincipal({ ...msci, amortization: "LEGACY_FLAT" }).toFixed(2)).toBe(
			"800000.00",
		);
	});

	it("feeds the French balance into the financed principal of the period", () => {
		const plan = { ...msci, amortization: "FRENCH" as const, status: "ACTIVE" as const };
		const { opening } = financedPrincipalForPeriod([{ ...plan, updatedAt: START }], START, END);
		expect(opening.toFixed(2)).toBe("815733.00");
	});
});
