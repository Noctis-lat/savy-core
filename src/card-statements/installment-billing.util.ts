import { roundMoney } from "../common/utils/money.util";
import {
	frenchInstallment,
	frenchRemainingPrincipal,
} from "../credit-cards/calculations/msci-amortization.util";
import type {
	InstallmentAmortization,
	InstallmentPlanStatus,
	InstallmentPlanType,
} from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

function toMoney(value: Decimal): number {
	return roundMoney(value).toNumber();
}

/** Label used for installment rows whose purchase has no description. */
const FALLBACK_PURCHASE_DESCRIPTION = "Installment purchase";

export interface InstallmentSplitInput {
	type: InstallmentPlanType;
	monthlyAmount: Decimal;
	purchaseAmount: Decimal;
	totalMonths: number;
}

export interface InstallmentSplit {
	principal: Decimal;
	interest: Decimal;
}

/**
 * Splits one installment (mensualidad) into principal and interest.
 *
 * MSI: the whole mensualidad is principal.
 * MSCI: interest = mensualidad − purchase / totalMonths, rounded to whole cents and
 * never negative; principal is the remainder so principal + interest always
 * equals the mensualidad exactly.
 */
export function splitInstallment(input: InstallmentSplitInput): InstallmentSplit {
	const monthly = new Decimal(input.monthlyAmount);
	if (input.type !== "MSCI") {
		return { principal: monthly, interest: new Decimal(0) };
	}
	const principalShare = new Decimal(input.purchaseAmount).div(input.totalMonths);
	const interest = roundMoney(Decimal.max(monthly.sub(principalShare), 0));
	return { principal: monthly.sub(interest), interest };
}

export interface InstallmentChargeInput extends InstallmentSplitInput {
	/** MSCI method. Absent = LEGACY_FLAT (rows created before FRENCH existed). */
	amortization?: InstallmentAmortization;
	/** MSCI annual rate (0.24 = 24%). */
	interestRate?: Decimal | null;
}

/** What one installment bills: the row amount (principal + interest) and the IVA on top. */
export interface InstallmentCharge extends InstallmentSplit {
	/** The mensualidad stored as the INSTALLMENT row amount (IVA apart). */
	amount: Decimal;
	/** 16% IVA on the interest; billed on top of `amount` (0 for MSI and LEGACY_FLAT). */
	iva: Decimal;
}

/** True for MSCI plans amortized with the French method. */
export function isFrenchMsci(plan: {
	type: InstallmentPlanType;
	amortization?: InstallmentAmortization;
}): boolean {
	return plan.type === "MSCI" && plan.amortization === "FRENCH";
}

/**
 * Charge of installment `installmentNumber` (1-based).
 * - MSI: the mensualidad, all principal.
 * - MSCI LEGACY_FLAT: the stored mensualidad split by splitInstallment, no separate IVA.
 * - MSCI FRENCH: the French schedule row (interest on the outstanding balance, IVA
 *   on top, last installment closes the plan).
 */
export function installmentCharge(
	plan: InstallmentChargeInput,
	installmentNumber: number,
): InstallmentCharge {
	if (isFrenchMsci(plan)) {
		const row = frenchInstallment(
			{
				principal: plan.purchaseAmount,
				annualRate: plan.interestRate ?? null,
				totalMonths: plan.totalMonths,
				monthlyAmount: plan.monthlyAmount,
			},
			installmentNumber,
		);
		return { amount: row.amount, principal: row.principal, interest: row.interest, iva: row.iva };
	}
	const split = splitInstallment(plan);
	return { ...split, amount: new Decimal(plan.monthlyAmount), iva: new Decimal(0) };
}

/**
 * Principal of the plan not billed yet after `billedMonths` installments: the French
 * schedule balance for FRENCH MSCI, purchase × (total − billed) / total otherwise.
 */
export function planRemainingPrincipal(
	plan: Omit<InstallmentChargeInput, "monthlyAmount"> & { monthlyAmount?: Decimal },
	billedMonths: number,
): Decimal {
	if (isFrenchMsci(plan) && plan.monthlyAmount !== undefined) {
		return frenchRemainingPrincipal(
			{
				principal: plan.purchaseAmount,
				annualRate: plan.interestRate ?? null,
				totalMonths: plan.totalMonths,
				monthlyAmount: plan.monthlyAmount,
			},
			billedMonths,
		);
	}
	return new Decimal(plan.purchaseAmount)
		.mul(Math.max(plan.totalMonths - billedMonths, 0))
		.div(plan.totalMonths);
}

/**
 * Final charge of an early payoff after `billedMonths` installments: the whole
 * remaining principal (planRemainingPrincipal), with no interest and no IVA.
 *
 * Assumption: unaccrued MSCI interest (future installments) and the interest of the
 * current period are not charged; only principal is billed. Unverified whether
 * banks charge the interest accrued since the last cut.
 */
export function payoffCharge(
	plan: InstallmentChargeInput,
	billedMonths: number,
): InstallmentCharge {
	const principal = roundMoney(planRemainingPrincipal(plan, billedMonths));
	return { amount: principal, principal, interest: new Decimal(0), iva: new Decimal(0) };
}

/**
 * True when an ACTIVE plan's early payoff is billed at the cut ending `periodEnd`:
 * the request was placed on or before that cut (a later request waits for the next).
 */
export function isPayoffDue(
	plan: { status: InstallmentPlanStatus; payoffRequestedAt?: Date | null },
	periodEnd: Date,
): boolean {
	return (
		plan.status === "ACTIVE" &&
		plan.payoffRequestedAt !== null &&
		plan.payoffRequestedAt !== undefined &&
		plan.payoffRequestedAt.getTime() <= periodEnd.getTime()
	);
}

/**
 * Builds the statement label of an installment row, e.g. "Laptop (2/12)", or
 * "Laptop (12/12, payoff)" for the final installment of an early payoff.
 */
export function formatInstallmentDescription(
	purchaseDescription: string | null,
	installmentNumber: number,
	totalInstallments: number,
	payoff = false,
): string {
	const label = purchaseDescription ?? FALLBACK_PURCHASE_DESCRIPTION;
	return `${label} (${installmentNumber}/${totalInstallments}${payoff ? ", payoff" : ""})`;
}

/** Installment plan shape needed to describe one installment in a statement. */
export interface InstallmentPlanForDetail {
	type: InstallmentPlanType;
	status: InstallmentPlanStatus;
	totalMonths: number;
	monthlyAmount: Decimal;
	/** MSCI method. Absent = LEGACY_FLAT. */
	amortization?: InstallmentAmortization;
	/** MSCI annual rate (0.24 = 24%). */
	interestRate?: Decimal | null;
	/** Installments billed by the bank before the card was imported (no INSTALLMENT rows). */
	importedMonths?: number;
	transaction: {
		id: string;
		description: string | null;
		amount: Decimal;
		date: Date;
		/** Imported plans: the imported statement, which billed the last imported installment. */
		statement?: { isPaid: boolean } | null;
	};
	/**
	 * Every installment row generated so far, with the paid flag of its statement. The
	 * row numbered totalMonths is the final one (an early payoff row bills every
	 * installment left).
	 */
	installments: Array<{ statement: { isPaid: boolean } | null; installmentNumber?: number | null }>;
}

export interface InstallmentDetail {
	number: number;
	totalInstallments: number;
	billedInstallments: number;
	paidInstallments: number;
	remainingInstallments: number;
	monthlyAmount: number;
	principalAmount: number;
	interestAmount: number;
	/** IVA billed on top of the interest (FRENCH MSCI); 0 otherwise. */
	ivaAmount: number;
	remainingAmount: number;
	type: InstallmentPlanType;
	status: InstallmentPlanStatus;
	purchase: {
		id: string;
		description: string | null;
		amount: number;
		date: Date;
	};
}

/** Stored split of an INSTALLMENT row (FRENCH MSCI rows; null on the others). */
export interface InstallmentRowAmounts {
	amount: Decimal;
	installmentInterest?: Decimal | null;
	installmentIva?: Decimal | null;
}

/**
 * Describes one installment row for the statement detail. Money values are
 * numbers in whole cents. A cut that caught up on missed installments has
 * several rows of the same plan; each one is described on its own.
 *
 * The split comes from the row's stored installmentInterest/installmentIva when
 * present; otherwise it is recomputed from the plan (installmentCharge).
 *
 * paidInstallments counts installment rows whose statement is paid (plus imported
 * installments, see importedMonths); the final row (numbered totalMonths) counts
 * every installment it closes, so an early payoff row counts all the installments
 * left. A PAID_OFF plan without a final row (automatic payoff when the card is
 * cleared) counts all of its installments as paid. A CANCELLED plan (purchase fully
 * refunded) keeps its billed and paid counts as they were and owes nothing more:
 * remainingInstallments and remainingAmount are 0. remainingAmount is otherwise the unpaid
 * principal: the French schedule balance after the paid installments for FRENCH
 * MSCI, purchase × remainingInstallments / totalInstallments otherwise.
 */
export function buildInstallmentDetail(
	installmentNumber: number,
	plan: InstallmentPlanForDetail,
	row?: InstallmentRowAmounts,
): InstallmentDetail {
	const total = plan.totalMonths;
	const purchaseAmount = new Decimal(plan.transaction.amount);
	const imported = plan.importedMonths ?? 0;
	// Imported installments count as paid, except the one on an unpaid imported statement
	const importedPaid =
		imported > 0 && plan.transaction.statement?.isPaid === false ? imported - 1 : imported;
	const rows = plan.installments.length;
	const hasFinalRow = plan.installments.some((i) => i.installmentNumber === total);
	// Installments a row closes: 1, or every installment left for the final row
	const covers = (i: (typeof plan.installments)[number]) =>
		i.installmentNumber === total ? Math.max(total - imported - rows + 1, 1) : 1;
	const paid =
		plan.status === "PAID_OFF" && !hasFinalRow
			? total
			: importedPaid +
				plan.installments
					.filter((i) => i.statement?.isPaid === true)
					.reduce((sum, i) => sum + covers(i), 0);
	// A cancelled plan bills nothing more: the refund settled what was not billed
	const remaining = plan.status === "CANCELLED" ? 0 : Math.max(total - paid, 0);
	const chargeInput: InstallmentChargeInput = {
		type: plan.type,
		amortization: plan.amortization,
		interestRate: plan.interestRate,
		monthlyAmount: plan.monthlyAmount,
		purchaseAmount,
		totalMonths: total,
	};
	const stored = row?.installmentInterest !== null && row?.installmentInterest !== undefined;
	const charge = stored
		? {
				amount: new Decimal(row.amount),
				principal: new Decimal(row.amount).sub(row.installmentInterest ?? 0),
				interest: new Decimal(row.installmentInterest ?? 0),
				iva: new Decimal(row.installmentIva ?? 0),
			}
		: installmentCharge(chargeInput, installmentNumber);

	return {
		number: installmentNumber,
		totalInstallments: total,
		billedInstallments: hasFinalRow ? total : imported + rows,
		paidInstallments: paid,
		remainingInstallments: remaining,
		monthlyAmount: toMoney(row?.amount ?? charge.amount),
		principalAmount: toMoney(charge.principal),
		interestAmount: toMoney(charge.interest),
		ivaAmount: toMoney(charge.iva),
		remainingAmount:
			plan.status === "CANCELLED"
				? 0
				: toMoney(planRemainingPrincipal(chargeInput, total - remaining)),
		type: plan.type,
		status: plan.status,
		purchase: {
			id: plan.transaction.id,
			description: plan.transaction.description,
			amount: toMoney(purchaseAmount),
			date: plan.transaction.date,
		},
	};
}
