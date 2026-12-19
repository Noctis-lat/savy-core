import { Injectable } from "@nestjs/common";
import {
	addLocalDays,
	periodDayCounter,
	toLocalDate,
	zonedInstant,
} from "../../common/utils/timezone.util";
import type { InstallmentPlanStatus } from "../../generated/prisma/client";
import { Prisma } from "../../generated/prisma/client";
import { getNextBusinessDay } from "./business-days.util";
import { getMexicanHolidays } from "./mexican-holidays";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

// ─── Named constants (Banxico Circular 13/2011 + Mexican tax law) ───

/** IVA rate in Mexico: 16% */
const IVA_RATE = new Decimal(0.16);

/** Banxico day-count convention: 360 days per year */
const DAYS_PER_YEAR = 360;

/** Formula (a): percentage of revolving balance */
const MIN_PAYMENT_REVOLVING_PERCENT = new Decimal(0.015);

/** Formula (b): percentage of credit limit (floor) */
const MIN_PAYMENT_CREDIT_LIMIT_PERCENT = new Decimal(0.0125);

/** Decimal places for money rounding (final result only) */
const MONEY_DECIMAL_PLACES = 2;

interface InterestInput {
	averageDailyBalance: Decimal;
	annualRate: Decimal;
	periodDays: number;
}

interface InterestResult {
	preIva: Decimal;
	iva: Decimal;
	total: Decimal;
}

interface MinimumPaymentInput {
	/** Statement principal outside active installment plans (may be negative). */
	revolvingPrincipal: Decimal;
	/** Period interest, IVA included. */
	periodInterest: Decimal;
	creditLimit: Decimal;
}

interface InstallmentPlanInput {
	type: "MSI" | "MSCI";
	remainingBalance: Decimal;
	currentMensualidad: Decimal;
	// Only ACTIVE plans count; COMPLETED, CANCELLED and PAID_OFF are ignored
	status: InstallmentPlanStatus;
}

interface PngiInput {
	/** Principal owed at the cut, before this period's interest. */
	totalSaldoDeudor: Decimal;
	/** Period interest, IVA included. */
	periodInterest: Decimal;
	installmentPlans: InstallmentPlanInput[];
}

/** Amounts still owed on a statement, per bucket. */
export interface WaterfallInput {
	paymentAmount: Decimal;
	commissionTotal: Decimal;
	/** Period interest, IVA included. */
	interestAmount: Decimal;
	revolvingPrincipal: Decimal;
	msciMensualidadTotal: Decimal;
	msiMensualidadTotal: Decimal;
}

export interface WaterfallResult {
	commissionsApplied: Decimal;
	interestApplied: Decimal;
	principalApplied: Decimal;
	msciApplied: Decimal;
	msiApplied: Decimal;
	remainder: Decimal;
}

@Injectable()
export class CreditCalculationService {
	/**
	 * Calculates the average daily balance over a statement period.
	 *
	 * Days follow periodDayCounter: local days in `timeZone` for tz-based periods,
	 * elapsed 24h days for legacy UTC-boundary ones. Each movement's signed debt delta (positive = more debt) is applied on
	 * its own day, before that day's balance is counted. Negative balances (saldo a
	 * favor) are clamped to 0 for interest calculation purposes.
	 *
	 * @returns The average daily balance as a Decimal.
	 */
	calculateAverageDailyBalance(
		periodStart: Date,
		periodEnd: Date,
		movements: Array<{ date: Date; delta: Decimal }>,
		startingBalance: Decimal,
		timeZone: string,
	): Decimal {
		const days = periodDayCounter(periodStart, periodEnd, timeZone);
		const periodDays = days.count;

		// Bucket deltas by local day; anything before the start opens the period
		const dailyDeltas: Decimal[] = Array.from({ length: periodDays }, () => new Decimal(0));
		for (const movement of movements) {
			const day = Math.max(days.dayOf(movement.date), 0);
			if (day < periodDays) {
				dailyDeltas[day] = dailyDeltas[day].add(movement.delta);
			}
		}

		let runningBalance = new Decimal(startingBalance);
		let dailyBalanceSum = new Decimal(0);
		for (const delta of dailyDeltas) {
			runningBalance = runningBalance.add(delta);
			// Clamp negative balance to 0 for interest calculation
			dailyBalanceSum = dailyBalanceSum.add(Decimal.max(runningBalance, 0));
		}

		return dailyBalanceSum.div(periodDays);
	}

	calculateInterest(input: InterestInput): InterestResult {
		const preIva = input.averageDailyBalance
			.mul(input.annualRate)
			.div(DAYS_PER_YEAR)
			.mul(input.periodDays);
		const iva = preIva.mul(IVA_RATE);
		const total = preIva.add(iva);
		return { preIva, iva, total };
	}

	/**
	 * Cash advance commission, charged once at the moment of the advance:
	 * amount × feeRate + 16% IVA, rounded to cents.
	 */
	calculateCashAdvanceFee(amount: Decimal | number, feeRate: Decimal | number): Decimal {
		return new Decimal(amount)
			.mul(feeRate)
			.mul(IVA_RATE.add(1))
			.toDecimalPlaces(MONEY_DECIMAL_PLACES);
	}

	/** Fixed commission (annual fee, late payment fee) plus 16% IVA; only the total is rounded. */
	calculateCommissionWithIva(amount: Decimal | number): Decimal {
		return new Decimal(amount).mul(IVA_RATE.add(1)).toDecimalPlaces(MONEY_DECIMAL_PLACES);
	}

	/**
	 * Ordinary interest on cash advances, which have no grace period: each advance
	 * accrues amount × annualRate / 360 for each of its `days`. Like calculateInterest,
	 * only the IVA-inclusive total is rounded to cents.
	 */
	calculateCashAdvanceInterest(
		advances: Array<{ amount: Decimal; days: number }>,
		annualRate: Decimal,
	): InterestResult {
		const preIva = advances
			.reduce((sum, a) => sum.add(new Decimal(a.amount).mul(a.days)), new Decimal(0))
			.mul(annualRate)
			.div(DAYS_PER_YEAR);
		const iva = preIva.mul(IVA_RATE);
		return { preIva, iva, total: preIva.add(iva).toDecimalPlaces(MONEY_DECIMAL_PLACES) };
	}

	/**
	 * Revolving principal = principal at the cut minus the remaining principal of
	 * ACTIVE installment plans (which is financed, not revolving). May be negative
	 * (saldo a favor).
	 */
	calculateRevolvingPrincipal(
		statementBalance: Decimal,
		installmentPlans: InstallmentPlanInput[],
	): Decimal {
		return installmentPlans
			.filter((p) => p.status === "ACTIVE")
			.reduce((sum, p) => sum.sub(p.remainingBalance), new Decimal(statementBalance));
	}

	/**
	 * PNGI = revolving principal + period interest + current mensualidades of
	 * ACTIVE plans, floored at 0 (a saldo a favor owes nothing).
	 */
	calculatePngi(input: PngiInput): Decimal {
		const mensualidades = input.installmentPlans
			.filter((p) => p.status === "ACTIVE")
			.reduce((sum, p) => sum.add(p.currentMensualidad), new Decimal(0));
		const pngi = this.calculateRevolvingPrincipal(input.totalSaldoDeudor, input.installmentPlans)
			.add(input.periodInterest)
			.add(mensualidades);
		return Decimal.max(pngi, 0);
	}

	/**
	 * Banxico minimum payment: max(1.5% × revolving + interest, 1.25% × credit
	 * limit), capped at max(revolving + interest, 0) so it never exceeds PNGI.
	 * Mensualidades are excluded on purpose: regulation separates "pago mínimo" from
	 * "pago mínimo + compras a meses".
	 */
	calculateMinimumPayment(input: MinimumPaymentInput): Decimal {
		const revolving = Decimal.max(input.revolvingPrincipal, 0);
		// Signed: a saldo a favor absorbs the interest first
		const owed = Decimal.max(input.revolvingPrincipal.add(input.periodInterest), 0);

		// Nothing revolving and no interest → zero (credit limit floor does NOT override)
		if (owed.lte(0)) {
			return new Decimal(0);
		}

		// Formula (a): 1.5% × revolving principal + periodInterest (IVA-inclusive)
		const formulaA = revolving.mul(MIN_PAYMENT_REVOLVING_PERCENT).add(input.periodInterest);

		// Formula (b): 1.25% × creditLimit
		const formulaB = input.creditLimit.mul(MIN_PAYMENT_CREDIT_LIMIT_PERCENT);

		// Greater of the two, capped at what is revolving plus interest
		const capped = Decimal.min(Decimal.max(formulaA, formulaB), owed);

		// Round to 2 decimal places (no intermediate rounding until final result)
		return capped.toDecimalPlaces(MONEY_DECIMAL_PLACES);
	}

	/**
	 * Due date = local cut date in `timeZone` + paymentDueDays, moved forward to the
	 * next business day (weekends, Mexican holidays). Stored convention: local midnight
	 * (start) of the due day in `timeZone`; endOfDueDay gives its last instant.
	 */
	calculatePaymentDueDate(cutDate: Date, paymentDueDays: number, timeZone: string): Date {
		const raw = addLocalDays(toLocalDate(cutDate, timeZone), paymentDueDays);

		// The business-day helpers do calendar math on process-local dates; only the
		// calendar date goes in and out, so the process timezone does not matter.
		const holidays = [...getMexicanHolidays(raw.year - 1), ...getMexicanHolidays(raw.year)];
		const due = getNextBusinessDay(new Date(raw.year, raw.month - 1, raw.day), holidays);

		return zonedInstant(
			{ year: due.getFullYear(), month: due.getMonth() + 1, day: due.getDate() },
			timeZone,
		);
	}

	/**
	 * Splits a payment across what a statement owes, in the order agreed with the
	 * product owner: IVA → commissions → interest → revolving principal →
	 * mensualidades. Interest already carries its IVA (there is no separate IVA
	 * figure), so the effective order is commissions → interest (+IVA) → revolving
	 * principal → MSCI mensualidades → MSI mensualidades (higher rate first).
	 */
	applyPaymentWaterfall(input: WaterfallInput): WaterfallResult {
		let remaining = Decimal.max(input.paymentAmount, 0);
		const take = (owed: Decimal): Decimal => {
			const applied = Decimal.min(remaining, Decimal.max(owed, 0));
			remaining = remaining.sub(applied);
			return applied;
		};

		const commissionsApplied = take(input.commissionTotal);
		const interestApplied = take(input.interestAmount);
		const principalApplied = take(input.revolvingPrincipal);
		const msciApplied = take(input.msciMensualidadTotal);
		const msiApplied = take(input.msiMensualidadTotal);

		return {
			commissionsApplied,
			interestApplied,
			principalApplied,
			msciApplied,
			msiApplied,
			remainder: remaining,
		};
	}

	// ASSUMPTION — TODO: Verify exact MSCI amortization method against primary sources.
	// Simplified: simple interest divided by months. Real banks likely use declining-balance
	// amortization (interest accrues on remaining principal, not original).
	calculateMsciMonthlyAmount(principal: Decimal, rate: Decimal, totalMonths: number): Decimal {
		const monthlyPrincipal = principal.div(totalMonths);
		const monthlyInterest = principal.mul(rate).div(totalMonths);
		return monthlyPrincipal.add(monthlyInterest);
	}
}
