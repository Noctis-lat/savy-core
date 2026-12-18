import { BadRequestException } from "@nestjs/common";
import { isOpeningBalanceRow } from "../accounts/opening-balance.util";
import { netCardDebtDelta } from "../card-statements/card-debt-delta.util";
import type { LocalDate } from "../common/utils/timezone.util";
import {
	addLocalDays,
	compareLocalDates,
	endOfDueDay,
	endOfLocalDay,
	localDateInMonth,
	toLocalDate,
	zonedInstant,
} from "../common/utils/timezone.util";
import type { CardStatement } from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import type { CreditCalculationService } from "./calculations/credit-calculation.service";

const Decimal = Prisma.Decimal;

/** What the user reads on the latest bank statement (dates are YYYY-MM-DD local dates). */
export interface OpeningStatementInput {
	cutDate: string;
	statementBalance: number;
	noInterestPayment: number;
	minPayment: number;
	paymentDueDate?: string;
	paidAmount?: number;
	paymentDate?: string;
}

export interface OpeningStatementContext {
	card: {
		id: string;
		accountId: string;
		cutDay: number;
		paymentDueDays: number | null;
		createdAt: Date;
	};
	account: { id: string; createdAt: Date };
	timeZone: string;
}

export const IMPORTED_BALANCE_DESCRIPTION = "Balance at last cut";
export const IMPORTED_PAYMENT_DESCRIPTION = "Payment registered at card import";
export const IMPORTED_PURCHASES_DESCRIPTION = "Purchases since last cut (imported)";

function parseLocalDate(value: string, field: string): LocalDate {
	const [year, month, day] = value.split("-").map(Number);
	const parsed = { year, month, day };
	const check = localDateInMonth(year, month, day);
	if (!year || compareLocalDates(check, parsed) !== 0 || day < 1) {
		throw new BadRequestException(`lastStatement.${field} must be a valid YYYY-MM-DD date`);
	}
	return parsed;
}

/**
 * Registers the card's latest bank statement as an imported CardStatement and turns
 * the account's opening balance into rows the statement walk can roll back over:
 * - the statement balance, dated on the cut and linked to the imported statement;
 * - the payment already made, as an unlinked INCOME (a credit, so it counts as
 *   "pagos y abonos" for the interest trigger). A current debt below
 *   statementBalance − paidAmount means more was credited: that difference is added;
 * - the rest of the opening balance (purchases since the cut), dated at registration.
 * The new rows add up to the removed opening rows, so account.balance never changes.
 * Runs inside the caller's transaction; throws 400 on inconsistent input.
 */
export async function importOpeningStatement(
	tx: Prisma.TransactionClient,
	input: OpeningStatementInput,
	ctx: OpeningStatementContext,
	calculation: Pick<CreditCalculationService, "calculatePaymentDueDate">,
): Promise<CardStatement> {
	const { card, account, timeZone } = ctx;
	const registeredAt = card.createdAt;
	const today = toLocalDate(registeredAt, timeZone);

	// The cut must be the most recent local cut that is already over
	const cut = parseLocalDate(input.cutDate, "cutDate");
	if (compareLocalDates(cut, today) >= 0) {
		throw new BadRequestException("lastStatement.cutDate must be a past date");
	}
	if (localDateInMonth(cut.year, cut.month, card.cutDay).day !== cut.day) {
		throw new BadRequestException(
			`lastStatement.cutDate must fall on the card's cut day (${card.cutDay}, or the month's last day)`,
		);
	}
	const thisMonthCut = localDateInMonth(today.year, today.month, card.cutDay);
	const latestCut =
		compareLocalDates(thisMonthCut, today) < 0
			? thisMonthCut
			: localDateInMonth(today.year, today.month - 1, card.cutDay);
	if (compareLocalDates(cut, latestCut) !== 0) {
		throw new BadRequestException("lastStatement.cutDate must be the most recent cut");
	}

	const balance = new Decimal(input.statementBalance);
	const pngi = new Decimal(input.noInterestPayment);
	const minPayment = new Decimal(input.minPayment);
	const paid = new Decimal(input.paidAmount ?? 0);
	if (pngi.gt(balance)) {
		throw new BadRequestException(
			"lastStatement.noInterestPayment cannot exceed lastStatement.statementBalance",
		);
	}
	if (pngi.isZero() && minPayment.gt(0)) {
		throw new BadRequestException(
			"lastStatement.minPayment must be 0 when lastStatement.noInterestPayment is 0",
		);
	}
	if (minPayment.gt(pngi)) {
		throw new BadRequestException(
			"lastStatement.minPayment cannot exceed lastStatement.noInterestPayment",
		);
	}
	if (paid.gt(balance)) {
		throw new BadRequestException(
			"lastStatement.paidAmount cannot exceed lastStatement.statementBalance",
		);
	}

	const periodEnd = endOfLocalDay(cut, timeZone);
	const previousCut = localDateInMonth(cut.year, cut.month - 1, card.cutDay);
	const periodStart = zonedInstant(addLocalDays(previousCut, 1), timeZone);

	let paymentDueDate = calculation.calculatePaymentDueDate(
		periodEnd,
		card.paymentDueDays ?? 20,
		timeZone,
	);
	if (input.paymentDueDate) {
		const due = parseLocalDate(input.paymentDueDate, "paymentDueDate");
		const nextCut = localDateInMonth(cut.year, cut.month + 1, card.cutDay);
		if (compareLocalDates(due, cut) <= 0 || compareLocalDates(due, nextCut) >= 0) {
			throw new BadRequestException(
				"lastStatement.paymentDueDate must be after the cut date and before the next cut",
			);
		}
		// Same convention as generation: start of the local due day
		paymentDueDate = zonedInstant(due, timeZone);
	}

	// Without a date the payment is assumed on time: at registration, or at local noon
	// of the due day when the card is registered after it (always after the cut)
	let paymentAt =
		registeredAt <= endOfDueDay(paymentDueDate, timeZone)
			? registeredAt
			: zonedInstant(toLocalDate(paymentDueDate, timeZone), timeZone, 12);
	if (input.paymentDate) {
		const day = parseLocalDate(input.paymentDate, "paymentDate");
		if (compareLocalDates(day, cut) <= 0 || compareLocalDates(day, today) > 0) {
			throw new BadRequestException(
				"lastStatement.paymentDate must be after the cut date and not in the future",
			);
		}
		// Local noon, never later than the registration itself
		const noon = zonedInstant(day, timeZone, 12);
		paymentAt = noon < registeredAt ? noon : registeredAt;
	}

	// Only a freshly created account: its opening rows may go, nothing else up to the cut
	const rows = await tx.transaction.findMany({
		where: { OR: [{ accountId: account.id }, { destinationAccountId: account.id }] },
	});
	const opening = rows.filter((t) => isOpeningBalanceRow(t, account));
	if (rows.some((t) => !opening.includes(t) && t.date <= periodEnd)) {
		throw new BadRequestException(
			"The account already has movements on or before the cut date; a statement can only be imported for a new account",
		);
	}
	const openingDebt = netCardDebtDelta(opening, account.id);
	// Debt since the cut: purchases when positive, extra credit to the statement when negative
	const sinceCut = openingDebt.sub(balance.sub(paid));
	const credited = sinceCut.lt(0) ? paid.sub(sinceCut) : paid;
	// Like PR3, the statement counts at most its PNGI; any excess is saldo a favor
	const statementPaid = Decimal.min(credited, pngi);

	const statement = await tx.cardStatement.create({
		data: {
			creditCardId: card.id,
			periodStart,
			periodEnd,
			balance,
			minPayment,
			noInterestPayment: pngi,
			interestAmount: 0,
			paymentDueDate,
			paidAmount: statementPaid,
			remainingBalance: pngi.sub(statementPaid),
			isPaid: statementPaid.gte(pngi),
			isImported: true,
		},
	});

	if (opening.length > 0) {
		await tx.transaction.deleteMany({ where: { id: { in: opening.map((t) => t.id) } } });
	}
	const post = (
		type: "EXPENSE" | "INCOME",
		amount: Prisma.Decimal,
		description: string,
		date: Date,
	) => tx.transaction.create({ data: { accountId: account.id, type, amount, description, date } });

	if (balance.gt(0)) {
		// Dated on the cut and linked: never rolled into a later period
		await tx.transaction.create({
			data: {
				accountId: account.id,
				type: "EXPENSE",
				amount: balance,
				description: IMPORTED_BALANCE_DESCRIPTION,
				date: periodEnd,
				statementId: statement.id,
			},
		});
	}
	// The full credit stays on the row so account.balance is unchanged
	if (credited.gt(0)) {
		await post("INCOME", credited, IMPORTED_PAYMENT_DESCRIPTION, paymentAt);
	}
	if (sinceCut.gt(0)) {
		await post("EXPENSE", sinceCut, IMPORTED_PURCHASES_DESCRIPTION, registeredAt);
	}
	return statement;
}
