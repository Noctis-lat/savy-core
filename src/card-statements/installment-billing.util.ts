import type { InstallmentPlanStatus, InstallmentPlanType } from "../generated/prisma/client";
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
