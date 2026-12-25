import { BadRequestException } from "@nestjs/common";
import { isOpeningBalanceRow } from "../accounts/opening-balance.util";
import { netCardDebtDelta } from "../card-statements/card-debt-delta.util";
import { remainingPrincipal } from "../card-statements/financed-principal.util";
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
import { frenchRemainingPrincipal } from "./calculations/msci-amortization.util";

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
	installmentPlans?: OpeningInstallmentPlanInput[];
}

/** An MSI/MSCI plan already running at the imported cut. */
export interface OpeningInstallmentPlanInput {
	description: string;
	type: "MSI" | "MSCI";
	originalAmount: number;
	totalMonths: number;
	/** Installments billed by the bank up to and including the imported cut. */
	billedMonths: number;
	monthlyAmount?: number;
	interestRate?: number;
	purchaseDate?: string;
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
export const IMPORTED_BILLED_INSTALLMENTS_DESCRIPTION = "Installments billed before card import";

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
 * - the statement balance, dated on the cut and linked to the imported statement. With
 *   installmentPlans it is split: the debt outside the plans, one purchase per plan
 *   (with its InstallmentPlan, currentMonth = importedMonths = billedMonths) and a
 *   credit for the principal billed before the cut, still netting to statementBalance;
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
	calculation: Pick<
		CreditCalculationService,
		"calculatePaymentDueDate" | "calculateMsciMonthlyAmount"
	>,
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

	const plans = preparePlans(input.installmentPlans ?? [], cut, timeZone, calculation);
	// Pending principal (not billed yet) is part of the bank's saldo deudor total
	// Rounded to cents like the bank's figures, so uneven splits (1000 / 3) are not rejected
	const financed = plans
		.reduce((sum, p) => sum.add(p.remaining), new Decimal(0))
		.toDecimalPlaces(2);
	if (financed.gt(balance)) {
		throw new BadRequestException(
			"The pending principal of lastStatement.installmentPlans cannot exceed lastStatement.statementBalance",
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

	// Linked rows net to statementBalance: the debt outside the plans, each plan's full
	// purchase, and a credit for the principal billed (and settled) before the cut
	const carried = balance.sub(financed).toDecimalPlaces(2);
	const linked = (
		type: "EXPENSE" | "INCOME",
		amount: Prisma.Decimal,
		description: string,
		date: Date,
	) =>
		tx.transaction.create({
			data: { accountId: account.id, type, amount, description, date, statementId: statement.id },
		});
	if (carried.gt(0)) {
		// Dated on the cut and linked: never rolled into a later period
		await linked("EXPENSE", carried, IMPORTED_BALANCE_DESCRIPTION, periodEnd);
	}
	for (const plan of plans) {
		const purchase = await linked("EXPENSE", plan.amount, plan.description, plan.date);
		await tx.installmentPlan.create({
			data: {
				transactionId: purchase.id,
				type: plan.type,
				totalMonths: plan.totalMonths,
				currentMonth: plan.billedMonths,
				importedMonths: plan.billedMonths,
				monthlyAmount: plan.monthlyAmount,
				interestRate: plan.interestRate,
				amortization: "FRENCH",
				status: "ACTIVE",
			},
		});
	}
	const purchases = plans.reduce((sum, p) => sum.add(p.amount), new Decimal(0));
	const billedPrincipal = carried.add(purchases).sub(balance);
	if (billedPrincipal.gt(0)) {
		await linked("INCOME", billedPrincipal, IMPORTED_BILLED_INSTALLMENTS_DESCRIPTION, periodEnd);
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

interface PreparedPlan {
	description: string;
	type: "MSI" | "MSCI";
	amount: Prisma.Decimal;
	totalMonths: number;
	billedMonths: number;
	monthlyAmount: Prisma.Decimal;
	interestRate: Prisma.Decimal | null;
	date: Date;
	remaining: Prisma.Decimal;
}

/**
 * True when a user-provided MSCI mensualidad is so high that the FRENCH schedule owes
 * nothing before its last installment, so later cuts would bill empty installments.
 */
function paysOffBeforeLastInstallment(
	plan: OpeningInstallmentPlanInput,
	amount: Prisma.Decimal,
	monthly: Prisma.Decimal,
	interestRate: Prisma.Decimal | null,
): boolean {
	const beforeLast = frenchRemainingPrincipal(
		{
			principal: amount,
			annualRate: interestRate,
			totalMonths: plan.totalMonths,
			monthlyAmount: monthly,
		},
		plan.totalMonths - 1,
	);
	return beforeLast.lte(0);
}

/**
 * MSI bills the stored mensualidad every month, so monthly × totalMonths must match the
 * purchase amount. Tolerates one cent of rounding per installment; anything beyond that
 * would over- or under-bill the purchase.
 */
function msiMonthlyMismatch(
	totalMonths: number,
	amount: Prisma.Decimal,
	monthly: Prisma.Decimal,
): boolean {
	return monthly.mul(totalMonths).sub(amount).abs().gt(new Decimal("0.01").mul(totalMonths));
}

/** Validates the imported plans and resolves their defaults (same math as purchases). */
function preparePlans(
	plans: OpeningInstallmentPlanInput[],
	cut: LocalDate,
	timeZone: string,
	calculation: Pick<CreditCalculationService, "calculateMsciMonthlyAmount">,
): PreparedPlan[] {
	return plans.map((plan, i) => {
		const field = `installmentPlans[${i}]`;
		if (plan.billedMonths > plan.totalMonths - 1) {
			throw new BadRequestException(
				`lastStatement.${field}.billedMonths must be lower than totalMonths`,
			);
		}
		if (plan.type === "MSCI" && plan.interestRate === undefined) {
			throw new BadRequestException(`lastStatement.${field}.interestRate is required for MSCI`);
		}
		if (plan.type === "MSI" && plan.interestRate !== undefined) {
			throw new BadRequestException(`lastStatement.${field}.interestRate is only for MSCI`);
		}
		const day = plan.purchaseDate
			? parseLocalDate(plan.purchaseDate, `${field}.purchaseDate`)
			: cut;
		if (compareLocalDates(day, cut) > 0) {
			throw new BadRequestException(
				`lastStatement.${field}.purchaseDate must be on or before the cut`,
			);
		}
		const amount = new Decimal(plan.originalAmount);
		const date = zonedInstant(day, timeZone, 12);
		const rate = plan.type === "MSCI" ? new Decimal(plan.interestRate ?? 0) : null;
		const monthly = (
			plan.monthlyAmount !== undefined
				? new Decimal(plan.monthlyAmount)
				: rate
					? calculation.calculateMsciMonthlyAmount(amount, rate, plan.totalMonths)
					: amount.div(plan.totalMonths)
		).toDecimalPlaces(2);
		const interestRate = rate?.toDecimalPlaces(4) ?? null;
		if (plan.type === "MSI" && msiMonthlyMismatch(plan.totalMonths, amount, monthly)) {
			throw new BadRequestException(
				`lastStatement.${field}.monthlyAmount × totalMonths must match originalAmount ` +
					"(up to 0.01 of rounding per installment)",
			);
		}
		if (plan.type === "MSCI" && paysOffBeforeLastInstallment(plan, amount, monthly, interestRate)) {
			throw new BadRequestException(
				`lastStatement.${field}.monthlyAmount pays the plan off before its last installment`,
			);
		}
		return {
			description: plan.description,
			type: plan.type,
			amount,
			totalMonths: plan.totalMonths,
			billedMonths: plan.billedMonths,
			monthlyAmount: monthly,
			interestRate,
			date,
			// MSCI: French schedule balance after the bank's billed installments
			remaining: remainingPrincipal({
				type: plan.type,
				amortization: "FRENCH",
				interestRate,
				monthlyAmount: monthly,
				totalMonths: plan.totalMonths,
				currentMonth: plan.billedMonths,
				transaction: { amount, date },
			}),
		};
	});
}
