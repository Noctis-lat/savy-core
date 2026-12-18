import type { CardStatement } from "../generated/prisma/client";

export type StatementStatus = "pending" | "overdue" | "partial" | "paid";

/**
 * Computes the display status of a card statement from its raw fields.
 *
 * - "paid"    — paidAmount ≥ noInterestPayment (PNGI); a PNGI of 0 is always paid
 * - "pending" — not paid and the due date has not passed (or there is no due date)
 * - "partial" — due date passed, minPayment ≤ paidAmount < PNGI
 * - "overdue" — due date passed, paidAmount < minPayment
 */
export function computeStatementStatus(
	statement: Pick<
		CardStatement,
		"paymentDueDate" | "paidAmount" | "noInterestPayment" | "minPayment"
	>,
	now: Date = new Date(),
): StatementStatus {
	const paidAmount = Number(statement.paidAmount);
	if (paidAmount >= Number(statement.noInterestPayment)) return "paid";

	const dueDate = statement.paymentDueDate;
	if (!dueDate || dueDate > now) return "pending";

	return paidAmount >= Number(statement.minPayment) ? "partial" : "overdue";
}
