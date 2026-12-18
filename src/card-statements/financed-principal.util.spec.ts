import type { InstallmentPlanStatus } from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { financedPrincipalForPeriod } from "./financed-principal.util";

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

function run(plans: ReturnType<typeof plan>[]) {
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

	it("releases a PAID_OFF plan on the payoff day", () => {
		const payoff = new Date(2026, 9, 1);
		expect(run([plan("PAID_OFF", 1, new Date(2026, 7, 1), payoff)])).toEqual({
			opening: "2000",
			movements: [[payoff, "2000"]],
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
