import { Prisma } from "../generated/prisma/client";
import { computeStatementStatus } from "./statement-status.util";

const Decimal = Prisma.Decimal;

const now = new Date("2026-11-02T12:00:00.000Z");
const pastDue = new Date("2026-10-28T00:00:00.000Z");

function status(paid: number, dueDate: Date | null, pngi = 5000, minPayment = 750) {
	return computeStatementStatus(
		{
			paymentDueDate: dueDate,
			paidAmount: new Decimal(paid),
			noInterestPayment: new Decimal(pngi),
			minPayment: new Decimal(minPayment),
		},
		now,
	);
}

describe("computeStatementStatus", () => {
	it("returns 'paid' when paidAmount covers the PNGI, even before the due date", () => {
		expect(status(5000, new Date("2026-11-28T00:00:00.000Z"))).toBe("paid");
		expect(status(6000, pastDue)).toBe("paid");
	});

	it("returns 'paid' when the PNGI is 0", () => {
		expect(status(0, pastDue, 0, 0)).toBe("paid");
	});

	it("returns 'pending' when the due date is in the future or missing", () => {
		expect(status(0, new Date("2026-11-28T00:00:00.000Z"))).toBe("pending");
		expect(status(0, null)).toBe("pending");
	});

	it("returns 'partial' when the due date passed and the minimum payment was covered", () => {
		expect(status(750, pastDue)).toBe("partial");
		expect(status(4999, pastDue)).toBe("partial");
	});

	it("returns 'overdue' when the due date passed and less than the minimum was paid", () => {
		expect(status(0, pastDue)).toBe("overdue");
		expect(status(749.99, pastDue)).toBe("overdue");
	});

	it("treats a due date exactly at 'now' as passed", () => {
		expect(status(0, now)).toBe("overdue");
	});
});
