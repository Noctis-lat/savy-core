/** Description of the row that materializes an account's initial balance on create. */
export const OPENING_BALANCE_DESCRIPTION = "Opening balance";

/**
 * True for the row AccountsService.create posts for a non-zero initial balance: an
 * EXPENSE/INCOME on the account itself, dated exactly at account.createdAt, with the
 * opening description and not linked to any statement.
 */
export function isOpeningBalanceRow(
	t: {
		accountId: string;
		destinationAccountId: string | null;
		type: string;
		description?: string | null;
		date: Date;
		statementId: string | null;
	},
	account: { id: string; createdAt: Date },
): boolean {
	return (
		t.accountId === account.id &&
		t.destinationAccountId === null &&
		(t.type === "EXPENSE" || t.type === "INCOME") &&
		t.description === OPENING_BALANCE_DESCRIPTION &&
		t.statementId === null &&
		t.date.getTime() === account.createdAt.getTime()
	);
}
