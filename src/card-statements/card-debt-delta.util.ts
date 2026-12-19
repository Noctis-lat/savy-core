import { Prisma } from "../generated/prisma/client";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

export interface CardMovement {
	type: string;
	amount: Decimal;
	accountId: string;
	destinationAccountId: string | null;
}

/**
 * Signed change a transaction made to the card's debt (positive = more debt).
 *
 * Mirrors TransactionsService.applyBalance for a liability (CREDIT) account:
 * - origin C: EXPENSE, TRANSFER (cash advance) and PAYMENT add debt; INCOME (refund) reduces it
 * - destination C: PAYMENT and TRANSFER reduce debt
 * - INSTALLMENT rows are informational and never move the debt
 */
export function cardDebtDelta(t: CardMovement, cardAccountId: string): Decimal {
	const amount = new Decimal(t.amount);
	const isMove = t.type === "PAYMENT" || t.type === "TRANSFER";
	// Origin and destination both C: applyBalance increments then decrements → net 0
	if (isMove && t.accountId === cardAccountId && t.destinationAccountId === cardAccountId) {
		return new Decimal(0);
	}
	if (t.accountId === cardAccountId) {
		if (t.type === "EXPENSE" || isMove) {
			return amount;
		}
		if (t.type === "INCOME") {
			return amount.neg();
		}
		return new Decimal(0);
	}
	// INCOME/EXPENSE ignore destinationAccountId in applyBalance
	if (isMove && t.destinationAccountId === cardAccountId) {
		return amount.neg();
	}
	return new Decimal(0);
}

/** Net debt change of a set of transactions on the card. */
export function netCardDebtDelta(transactions: CardMovement[], cardAccountId: string): Decimal {
	return transactions.reduce((sum, t) => sum.add(cardDebtDelta(t, cardAccountId)), new Decimal(0));
}

/**
 * A TRANSFER or PAYMENT drawn from the card's credit line into another account
 * (disposición de efectivo): it is charged the cash advance fee and accrues
 * interest from its own day, without grace period.
 */
export function isCashAdvance(
	t: Pick<CardMovement, "type" | "accountId" | "destinationAccountId">,
	cardAccountId: string,
): boolean {
	return (
		(t.type === "TRANSFER" || t.type === "PAYMENT") &&
		t.accountId === cardAccountId &&
		t.destinationAccountId !== cardAccountId
	);
}

/**
 * Part of a cash advance that uses the credit line: a saldo a favor (negative card
 * balance right before the advance) is the customer's own money and is withdrawn first.
 */
export function drawnFromCreditLine(
	amount: Decimal | number,
	balanceBefore: Decimal | number,
): Decimal {
	const credit = Decimal.max(new Decimal(balanceBefore).neg(), 0);
	return Decimal.max(new Decimal(amount).sub(credit), 0);
}
