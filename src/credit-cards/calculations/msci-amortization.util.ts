import { Prisma } from "../../generated/prisma/client";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

/** IVA rate in Mexico: 16%. */
export const IVA_RATE = new Decimal("0.16");

const MONTHS_PER_YEAR = 12;
const MONEY_DECIMAL_PLACES = 2;

/** 16% IVA on an amount, rounded to cents. */
export function ivaOn(amount: Decimal | number): Decimal {
	return new Decimal(amount).mul(IVA_RATE).toDecimalPlaces(MONEY_DECIMAL_PLACES);
}

/**
 * Fixed MSCI payment of a French annuity: P·r / (1 − (1 + r)^−n), with the monthly
 * rate r = annualRate / 12, rounded to cents. A zero rate splits the principal evenly.
 * IVA is not part of it: it is billed on top of each period's interest.
 */
export function frenchMonthlyPayment(
	principal: Decimal | number,
	annualRate: Decimal | number,
	totalMonths: number,
): Decimal {
	const amount = new Decimal(principal);
	const r = new Decimal(annualRate).div(MONTHS_PER_YEAR);
	if (r.lte(0)) {
		return amount.div(totalMonths).toDecimalPlaces(MONEY_DECIMAL_PLACES);
	}
	const discount = new Decimal(1).sub(r.add(1).pow(-totalMonths));
	return amount.mul(r).div(discount).toDecimalPlaces(MONEY_DECIMAL_PLACES);
}

/** A FRENCH MSCI plan: the purchase, its annual rate and the stored fixed payment. */
export interface FrenchPlanInput {
	principal: Decimal | number;
	/** Annual rate as a decimal (0.24 = 24%); null counts as 0. */
	annualRate: Decimal | number | null;
	totalMonths: number;
	/** Stored fixed payment (computed, or provided by the bank for imported plans). */
	monthlyAmount: Decimal | number;
}

/** One installment of a FRENCH schedule. amount = principal + interest (IVA apart). */
export interface FrenchInstallment {
	number: number;
	openingBalance: Decimal;
	interest: Decimal;
	iva: Decimal;
	principal: Decimal;
	/** The mensualidad billed as the INSTALLMENT row (without IVA). */
	amount: Decimal;
	closingBalance: Decimal;
}

/**
 * Installment `number` (1-based) of a FRENCH plan. The balance walks from the
 * purchase amount: interest_k = round(balance·r, 2), IVA_k = round(16%·interest_k, 2),
 * principal_k = monthlyAmount − interest_k, never below 0 nor above the balance. The
 * last installment amortizes whatever is left, so the plan closes exactly at 0.
 */
export function frenchInstallment(plan: FrenchPlanInput, number: number): FrenchInstallment {
	const r = new Decimal(plan.annualRate ?? 0).div(MONTHS_PER_YEAR);
	const payment = new Decimal(plan.monthlyAmount);
	const last = Math.min(Math.max(number, 1), plan.totalMonths);
	let balance = new Decimal(plan.principal);
	let installment: FrenchInstallment | null = null;
	for (let k = 1; k <= last; k++) {
		const interest = balance.mul(r).toDecimalPlaces(MONEY_DECIMAL_PLACES);
		const principal =
			k === plan.totalMonths
				? balance
				: Decimal.min(Decimal.max(payment.sub(interest), 0), balance);
		installment = {
			number: k,
			openingBalance: balance,
			interest,
			iva: ivaOn(interest),
			principal,
			amount: principal.add(interest),
			closingBalance: balance.sub(principal),
		};
		balance = installment.closingBalance;
	}
	if (!installment) {
		throw new Error("A FRENCH plan needs at least one installment");
	}
	return installment;
}

/** Principal still owed after `billedMonths` installments of a FRENCH plan. */
export function frenchRemainingPrincipal(plan: FrenchPlanInput, billedMonths: number): Decimal {
	if (billedMonths <= 0) {
		return new Decimal(plan.principal);
	}
	if (billedMonths >= plan.totalMonths) {
		return new Decimal(0);
	}
	return frenchInstallment(plan, billedMonths).closingBalance;
}
