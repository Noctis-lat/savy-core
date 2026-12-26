import type { AccountType } from "../../generated/prisma/client";
import { Prisma } from "../../generated/prisma/client";

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

/** Minimal account shape needed to compute the net worth. */
export interface NetWorthAccount {
	type: AccountType;
	balance: Prisma.Decimal | number | string;
}

/** Net worth totals, as decimal amounts in the profile currency. */
export interface NetWorthTotals {
	/** liquidity + creditInFavor - debt. */
	netWorth: number;
	/** Signed sum of DEBIT + CASH balances (an overdraft reduces it). */
	liquidity: number;
	/** Sum of positive CREDIT + LOAN balances (money owed). */
	debt: number;
	/** Sum of negative CREDIT + LOAN balances, as a positive value (saldo a favor). */
	creditInFavor: number;
}

/** Round to 2 decimals and normalize -0 to 0. */
const toAmount = (value: Decimal): number => {
	const rounded = value.toDecimalPlaces(2).toNumber();
	return rounded === 0 ? 0 : rounded;
};

/**
 * Compute the net worth of a set of accounts, per account and sign-aware.
 *
 * - DEBIT/CASH: the balance (signed) adds to liquidity.
 * - CREDIT/LOAN: a positive balance is debt; a negative balance is credit in
 *   the user's favor (an asset), never debt.
 * - netWorth = liquidity + creditInFavor - debt.
 *
 * Sums use decimal arithmetic so float drift never reaches the response.
 */
export function computeNetWorth(accounts: ReadonlyArray<NetWorthAccount>): NetWorthTotals {
	let liquidity = new Decimal(0);
	let debt = new Decimal(0);
	let creditInFavor = new Decimal(0);

	for (const account of accounts) {
		const balance = new Decimal(account.balance.toString());

		if (account.type === "DEBIT" || account.type === "CASH") {
			liquidity = liquidity.plus(balance);
		} else if (account.type === "CREDIT" || account.type === "LOAN") {
			if (balance.gt(0)) {
				debt = debt.plus(balance);
			} else if (balance.lt(0)) {
				creditInFavor = creditInFavor.minus(balance);
			}
		}
	}

	return {
		netWorth: toAmount(liquidity.plus(creditInFavor).minus(debt)),
		liquidity: toAmount(liquidity),
		debt: toAmount(debt),
		creditInFavor: toAmount(creditInFavor),
	};
}
