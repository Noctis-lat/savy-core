import { Prisma } from "../generated/prisma/client";
import type { WalkMovement } from "./on-time-credit-shift.util";
import { shiftOnTimeCredits } from "./on-time-credit-shift.util";

const Decimal = Prisma.Decimal;

// Previous cut Oct 15, due Nov 4; this period runs Oct 16 – Nov 15
const PREVIOUS_CUT = new Date(2026, 9, 15, 23, 59, 59, 999);
const PERIOD_START = new Date(2026, 9, 16);
const DUE_DAY_END = new Date(2026, 10, 4, 23, 59, 59, 999);

const move = (date: Date, delta: number): WalkMovement => ({ date, delta: new Decimal(delta) });

function run(movements: WalkMovement[], openingRevolving: number, periodStart = PERIOD_START) {
	return shiftOnTimeCredits(movements, {
		periodStart,
		after: PREVIOUS_CUT,
		until: DUE_DAY_END,
		openingRevolving: new Decimal(openingRevolving),
	}).map((m) => [m.date, m.delta.toString()]);
}

describe("shiftOnTimeCredits", () => {
	it("re-dates an on-time credit to the period start and keeps charges on their day", () => {
		const purchase = new Date(2026, 9, 20);
		expect(run([move(purchase, 400), move(new Date(2026, 9, 25), -1000)], 3500)).toEqual([
			[purchase, "400"],
			[PERIOD_START, "-1000"],
		]);
	});

	it("leaves credits after the due day on their own date", () => {
		const late = new Date(2026, 10, 5);
		expect(run([move(late, -1000)], 3500)).toEqual([[late, "-1000"]]);
	});

	it("counts a credit at the very end of the due day as on time", () => {
		expect(run([move(DUE_DAY_END, -500)], 3500)).toEqual([[PERIOD_START, "-500"]]);
	});

	it("returns the movements unchanged when there is no on-time credit", () => {
		const movements = [move(new Date(2026, 9, 20), 400), move(new Date(2026, 10, 10), -300)];
		expect(run(movements, 3500)).toEqual(movements.map((m) => [m.date, m.delta.toString()]));
	});

	it("keeps installment plan refunds on their date and shifts ordinary refunds", () => {
		const refundDate = new Date(2026, 9, 25);
		const planRefund = { ...move(refundDate, -1200), refundedPlanId: "plan-1" };
		const ordinaryRefund = move(new Date(2026, 9, 26), -300);
		expect(run([planRefund, ordinaryRefund], 3500)).toEqual([
			[refundDate, "-1200"],
			[PERIOD_START, "-300"],
		]);
	});

	it("ignores credits dated before the period start", () => {
		// Legacy boundaries: a credit between the previous cut and a later period start
		const start = new Date(2026, 9, 17);
		const early = new Date(2026, 9, 16, 12);
		expect(run([move(early, -1000)], 3500, start)).toEqual([[early, "-1000"]]);
	});

	it("caps the shift at the opening revolving balance, oldest credit first, splitting the last", () => {
		const first = new Date(2026, 9, 20);
		const second = new Date(2026, 9, 28);
		expect(run([move(second, -2000), move(first, -1500)], 2500)).toEqual([
			[PERIOD_START, "-1000"],
			[second, "-1000"],
			[PERIOD_START, "-1500"],
		]);
	});

	it("shifts nothing when the opening revolving balance is zero or a saldo a favor", () => {
		const day = new Date(2026, 9, 25);
		expect(run([move(day, -1000)], 0)).toEqual([[day, "-1000"]]);
		expect(run([move(day, -1000)], -200)).toEqual([[day, "-1000"]]);
	});
});
