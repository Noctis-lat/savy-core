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
	return new Decimal(value).toDecimalPlaces(2).toNumber();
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
 * MSCI: interest = mensualidad − purchase / totalMonths, rounded to cents and
 * never negative; principal is the remainder so principal + interest always
 * equals the mensualidad exactly.
 */
export function splitInstallment(input: InstallmentSplitInput): InstallmentSplit {
	const monthly = new Decimal(input.monthlyAmount);
	if (input.type !== "MSCI") {
		return { principal: monthly, interest: new Decimal(0) };
	}
	const principalShare = new Decimal(input.purchaseAmount).div(input.totalMonths);
	const interest = Decimal.max(monthly.sub(principalShare), 0).toDecimalPlaces(2);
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

/** Builds the statement label of an installment row, e.g. "Laptop (2/12)". */
export function formatInstallmentDescription(
	purchaseDescription: string | null,
	installmentNumber: number,
	totalInstallments: number,
): string {
	const label = purchaseDescription ?? FALLBACK_PURCHASE_DESCRIPTION;
	return `${label} (${installmentNumber}/${totalInstallments})`;
}

/** Installment plan shape needed to describe one installment in a statement. */
export interface InstallmentPlanForDetail {
	type: InstallmentPlanType;
	status: InstallmentPlanStatus;
	totalMonths: number;
	monthlyAmount: Decimal;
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
	/** Every installment row generated so far, with the paid flag of its statement. */
	installments: Array<{ statement: { isPaid: boolean } | null }>;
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

/**
 * Describes one installment row for the statement detail. Money values are
 * numbers rounded to 2 decimals.
 *
 * paidInstallments counts installment rows whose statement is paid (plus imported
 * installments, see importedMonths); a PAID_OFF
 * plan counts all of its installments as paid. remainingAmount is the unpaid
 * principal: purchase × remainingInstallments / totalInstallments.
 */
export function buildInstallmentDetail(
	installmentNumber: number,
	plan: InstallmentPlanForDetail,
): InstallmentDetail {
	const total = plan.totalMonths;
	const purchaseAmount = new Decimal(plan.transaction.amount);
	const imported = plan.importedMonths ?? 0;
	// Imported installments count as paid, except the one on an unpaid imported statement
	const importedPaid =
		imported > 0 && plan.transaction.statement?.isPaid === false ? imported - 1 : imported;
	const paid =
		plan.status === "PAID_OFF"
			? total
			: importedPaid + plan.installments.filter((i) => i.statement?.isPaid === true).length;
	const remaining = Math.max(total - paid, 0);
	const { principal, interest } = splitInstallment({
		type: plan.type,
		monthlyAmount: plan.monthlyAmount,
		purchaseAmount,
		totalMonths: total,
	});

	return {
		number: installmentNumber,
		totalInstallments: total,
		billedInstallments: imported + plan.installments.length,
		paidInstallments: paid,
		remainingInstallments: remaining,
		monthlyAmount: toMoney(plan.monthlyAmount),
		principalAmount: toMoney(principal),
		interestAmount: toMoney(interest),
		remainingAmount: toMoney(purchaseAmount.mul(remaining).div(total)),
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
