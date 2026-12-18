import { Prisma } from "../generated/prisma/client";
import { cardDebtDelta, netCardDebtDelta } from "./card-debt-delta.util";

const Decimal = Prisma.Decimal;
const CARD = "acc-card";
const OTHER = "acc-other";

function tx(type: string, accountId: string, destinationAccountId: string | null = null) {
	return { type, amount: new Decimal(100), accountId, destinationAccountId };
}

describe("cardDebtDelta", () => {
	it.each([
		["EXPENSE on the card adds debt", tx("EXPENSE", CARD), "100"],
		["INCOME on the card (refund) reduces debt", tx("INCOME", CARD), "-100"],
		["TRANSFER out of the card (cash advance) adds debt", tx("TRANSFER", CARD, OTHER), "100"],
		["PAYMENT from the card to another card adds debt", tx("PAYMENT", CARD, OTHER), "100"],
		["PAYMENT into the card reduces debt", tx("PAYMENT", OTHER, CARD), "-100"],
		["TRANSFER into the card reduces debt", tx("TRANSFER", OTHER, CARD), "-100"],
		["PAYMENT from the card to itself nets to 0", tx("PAYMENT", CARD, CARD), "0"],
		["INCOME from another account with destination C is ignored", tx("INCOME", OTHER, CARD), "0"],
		["EXPENSE from another account with destination C is ignored", tx("EXPENSE", OTHER, CARD), "0"],
		["EXPENSE on the card with destination C still adds debt", tx("EXPENSE", CARD, CARD), "100"],
		["INSTALLMENT rows are informational", tx("INSTALLMENT", CARD), "0"],
		["movements of other accounts are ignored", tx("EXPENSE", OTHER), "0"],
	])("%s", (_label, t, expected) => {
		expect(cardDebtDelta(t, CARD).toString()).toBe(expected);
	});

	it("nets a set of movements", () => {
		const result = netCardDebtDelta(
			[tx("EXPENSE", CARD), tx("TRANSFER", CARD, OTHER), tx("PAYMENT", OTHER, CARD)],
			CARD,
		);
		expect(result.toString()).toBe("100");
	});
});
