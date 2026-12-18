import { DEFAULT_TIMEZONE, endOfDueDay } from "../common/utils/timezone.util";
import type { CardStatement } from "../generated/prisma/client";

export type StatementStatus = "pending" | "overdue" | "partial" | "paid";

/**
 * Computes the display status of a card statement from its raw fields.
 *
 * - "paid"    — paidAmount ≥ noInterestPayment (PNGI); a PNGI of 0 is always paid
 * - "pending" — not paid and the due date has not ended (or there is no due date). The
 *   stored paymentDueDate is the start of the due day, so the whole local due day in
 *   `timeZone` still counts as on time, matching the interest trigger.
 * - "partial" — due date passed, minPayment ≤ paidAmount < PNGI
 * - "overdue" — due date passed, paidAmount < minPayment
 */
export function computeStatementStatus(
	statement: Pick<
		CardStatement,
		"paymentDueDate" | "paidAmount" | "noInterestPayment" | "minPayment"
	>,
	now: Date = new Date(),
	timeZone: string = DEFAULT_TIMEZONE,
): StatementStatus {
	const paidAmount = Number(statement.paidAmount);
	if (paidAmount >= Number(statement.noInterestPayment)) return "paid";

	const dueDate = statement.paymentDueDate;
	if (!dueDate || endOfDueDay(dueDate, timeZone) >= now) return "pending";

	return paidAmount >= Number(statement.minPayment) ? "partial" : "overdue";
}
