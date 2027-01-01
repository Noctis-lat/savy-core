import { roundMoney } from "../../common/utils/money.util";
import { Prisma } from "../../generated/prisma/client";
import { CreditCalculationService } from "./credit-calculation.service";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

/** Fixtures are process-local dates, so the profile timezone is the process one. */
const PROCESS_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

describe("CreditCalculationService", () => {
	let service: CreditCalculationService;

	beforeEach(() => {
		service = new CreditCalculationService();
	});

	describe("calculateAverageDailyBalance", () => {
		it("single purchase mid-period: (0×14 + 3000×16)/30 = 1600.00 (balance applies on day of purchase)", () => {
			const periodStart = new Date(2026, 0, 1); // Jan 1
			const periodEnd = new Date(2026, 0, 30); // Jan 30 (30-day period)
			const startingBalance = new Decimal(0);
			const transactions = [{ date: new Date(2026, 0, 15), delta: new Decimal(3000) }];
			const result = service.calculateAverageDailyBalance(
				periodStart,
				periodEnd,
				transactions,
				startingBalance,
				PROCESS_TZ,
			);
			// Days 1-14: 0 (14 days), days 15-30: 3000 (16 days) = 48000/30 = 1600.00
			expect(result.toFixed(2)).toBe("1600.00");
		});

		it("multiple purchases: (0×4 + 1000×15 + 3000×11)/30 = 1600.00", () => {
			const periodStart = new Date(2026, 0, 1);
			const periodEnd = new Date(2026, 0, 30);
			const startingBalance = new Decimal(0);
			const transactions = [
				{ date: new Date(2026, 0, 5), delta: new Decimal(1000) },
				{ date: new Date(2026, 0, 20), delta: new Decimal(2000) },
			];
			const result = service.calculateAverageDailyBalance(
				periodStart,
				periodEnd,
				transactions,
				startingBalance,
				PROCESS_TZ,
			);
			expect(result.toFixed(2)).toBe("1600.00");
		});

		it("payment reduces balance: (5000×9 + 3000×21)/30 = 3600.00", () => {
			const periodStart = new Date(2026, 0, 1);
			const periodEnd = new Date(2026, 0, 30);
			const startingBalance = new Decimal(5000);
			const transactions = [{ date: new Date(2026, 0, 10), delta: new Decimal(-2000) }];
			const result = service.calculateAverageDailyBalance(
				periodStart,
				periodEnd,
				transactions,
				startingBalance,
				PROCESS_TZ,
			);
			expect(result.toFixed(2)).toBe("3600.00");
		});

		it("saldo a favor treated as 0 for interest: (0×14 + 1000×16)/30 = 533.33", () => {
			const periodStart = new Date(2026, 0, 1);
			const periodEnd = new Date(2026, 0, 30);
			const startingBalance = new Decimal(-1000);
			const transactions = [{ date: new Date(2026, 0, 15), delta: new Decimal(2000) }];
			const result = service.calculateAverageDailyBalance(
				periodStart,
				periodEnd,
				transactions,
				startingBalance,
				PROCESS_TZ,
			);
			// Days 1-14: -1000 clamped to 0 (14 days), days 15-30: 1000 (16 days)
			expect(result.toFixed(2)).toBe("533.33");
		});

		it("full period saldo a favor → 0.00", () => {
			const periodStart = new Date(2026, 0, 1);
			const periodEnd = new Date(2026, 0, 30);
			const startingBalance = new Decimal(-500);
			const transactions: Array<{ date: Date; delta: Decimal }> = [];
			const result = service.calculateAverageDailyBalance(
				periodStart,
				periodEnd,
				transactions,
				startingBalance,
				PROCESS_TZ,
			);
			expect(result.toFixed(2)).toBe("0.00");
		});
	});

	describe("calculateInterest", () => {
		it("standard: avgDailyBalance 1500, rate 0.36, 30 days → preIva 45.00, iva 7.20, total 52.20", () => {
			const result = service.calculateInterest({
				averageDailyBalance: new Decimal(1500),
				annualRate: new Decimal(0.36),
				periodDays: 30,
			});
			expect(result.preIva.toFixed(2)).toBe("45.00");
			expect(result.iva.toFixed(2)).toBe("7.20");
			expect(result.total.toFixed(2)).toBe("52.20");
		});

		it("zero balance → all zeros", () => {
			const result = service.calculateInterest({
				averageDailyBalance: new Decimal(0),
				annualRate: new Decimal(0.36),
				periodDays: 30,
			});
			expect(result.preIva.toFixed(2)).toBe("0.00");
			expect(result.iva.toFixed(2)).toBe("0.00");
			expect(result.total.toFixed(2)).toBe("0.00");
		});

		it("triangulation: avgDailyBalance 1000, rate 0.48, 30 days → preIva 40.00, iva 6.40, total 46.40", () => {
			const result = service.calculateInterest({
				averageDailyBalance: new Decimal(1000),
				annualRate: new Decimal(0.48),
				periodDays: 30,
			});
			expect(result.preIva.toFixed(2)).toBe("40.00");
			expect(result.iva.toFixed(2)).toBe("6.40");
			expect(result.total.toFixed(2)).toBe("46.40");
		});
	});

	describe("calculatePngi", () => {
		it("no plans → pngi = saldoDeudor (5000.00)", () => {
			const result = service.calculatePngi({
				totalSaldoDeudor: new Decimal(5000),
				periodInterest: new Decimal(0),
				installmentPlans: [],
			});
			expect(result.toFixed(2)).toBe("5000.00");
		});

		it("MSI exclusion: 8000 - 6000 + 500 = 2500.00", () => {
			const result = service.calculatePngi({
				totalSaldoDeudor: new Decimal(8000),
				periodInterest: new Decimal(0),
				installmentPlans: [
					{
						type: "MSI",
						remainingBalance: new Decimal(6000),
						currentMensualidad: new Decimal(500),
						status: "ACTIVE",
					},
				],
			});
			expect(result.toFixed(2)).toBe("2500.00");
		});

		it("multiple plans: 10000 - 3000 - 4000 + 500 + 700 = 4200.00", () => {
			const result = service.calculatePngi({
				totalSaldoDeudor: new Decimal(10000),
				periodInterest: new Decimal(0),
				installmentPlans: [
					{
						type: "MSI",
						remainingBalance: new Decimal(3000),
						currentMensualidad: new Decimal(500),
						status: "ACTIVE",
					},
					{
						type: "MSCI",
						remainingBalance: new Decimal(4000),
						currentMensualidad: new Decimal(700),
						status: "ACTIVE",
					},
				],
			});
			expect(result.toFixed(2)).toBe("4200.00");
		});

		it("COMPLETED and CANCELLED plans excluded", () => {
			const result = service.calculatePngi({
				totalSaldoDeudor: new Decimal(10000),
				periodInterest: new Decimal(0),
				installmentPlans: [
					{
						type: "MSI",
						remainingBalance: new Decimal(3000),
						currentMensualidad: new Decimal(500),
						status: "ACTIVE",
					},
					{
						type: "MSCI",
						remainingBalance: new Decimal(2000),
						currentMensualidad: new Decimal(300),
						status: "COMPLETED",
					},
					{
						type: "MSI",
						remainingBalance: new Decimal(1000),
						currentMensualidad: new Decimal(200),
						status: "CANCELLED",
					},
				],
			});
			// Only ACTIVE plan counts: 10000 - 3000 + 500 = 7500.00
			expect(result.toFixed(2)).toBe("7500.00");
		});
	});

	describe("calculateRevolvingPrincipal / PNGI with interest", () => {
		const msiPlan = {
			type: "MSI" as const,
			remainingBalance: new Decimal(6000),
			currentMensualidad: new Decimal(1000),
			status: "ACTIVE" as const,
		};

		it("revolving principal excludes the remaining principal of ACTIVE plans: 14000 - 6000 = 8000", () => {
			const result = service.calculateRevolvingPrincipal(new Decimal(14000), [msiPlan]);
			expect(result.toFixed(2)).toBe("8000.00");
		});

		it("PNGI adds period interest: 14000 - 6000 + 460.13 + 1000 = 9460.13", () => {
			const result = service.calculatePngi({
				totalSaldoDeudor: new Decimal(14000),
				periodInterest: new Decimal("460.13"),
				installmentPlans: [msiPlan],
			});
			expect(result.toFixed(2)).toBe("9460.13");
		});

		it("PNGI is floored at 0 on a saldo a favor", () => {
			const result = service.calculatePngi({
				totalSaldoDeudor: new Decimal(-1500),
				periodInterest: new Decimal(0),
				installmentPlans: [],
			});
			expect(result.toFixed(2)).toBe("0.00");
		});
	});

	describe("calculateMinimumPayment", () => {
		const minPayment = (revolving: number | string, interest: number | string, limit: number) =>
			service
				.calculateMinimumPayment({
					revolvingPrincipal: new Decimal(revolving),
					periodInterest: new Decimal(interest),
					creditLimit: new Decimal(limit),
				})
				.toFixed(2);

		// Amounts in integer cents
		it("formula (a) wins: 1.5%×500000 + 5220 = 12720 > 1.25%×1000000 = 12500", () => {
			expect(minPayment(500000, 5220, 1000000)).toBe("12720.00");
		});

		it("1.25% credit limit floor wins: 1.5%×1000 = 15.00 < 1.25%×20000 = 250.00", () => {
			expect(minPayment(1000, 0, 20000)).toBe("250.00");
		});

		it("cap at revolving + interest: floor 625.00 capped to 500 + 20 = 520.00", () => {
			expect(minPayment(500, 20, 50000)).toBe("520.00");
		});

		it("zero revolving and no interest → 0.00 (floor does not apply)", () => {
			expect(minPayment(0, 0, 50000)).toBe("0.00");
		});

		it("saldo a favor → 0.00", () => {
			expect(minPayment(-1500, 0, 20000)).toBe("0.00");
		});

		it("saldo a favor larger than interest → 0.00, never above PNGI (-500 + 100)", () => {
			expect(minPayment(-500, 100, 20000)).toBe("0.00");
		});

		it("no intermediate rounding: 333333 × 1.5% = 4999.995 → 5000 cents", () => {
			expect(minPayment(333333, 0, 100000)).toBe("5000.00");
		});

		it("rounds to whole cents: 1.5%×100001 + 0 = 1500.015 → 1500 cents", () => {
			expect(minPayment(100001, 0, 0)).toBe("1500.00");
		});
	});

	/**
	 * Reference scenario (Banxico C13/C34 regulation research), in integer cents. Day
	 * convention: a movement applies on its own day, before that day's balance is
	 * counted, so day 1 = periodStart and "payment on day 10" changes the balance from
	 * day 10. 30-day period, rate 0.60, previous PNGI not paid, revolving balance
	 * 1,000,000. One MSI plan: monthly 100,000, remaining principal 600,000 (incl.
	 * current mensualidad), so principal at cut = 1,400,000 and revolving = 800,000.
	 */
	describe("reference statement scenario", () => {
		it("ADB 793333.33 → interest 46013 → min payment 58013 → PNGI 946013", () => {
			const periodStart = new Date(2026, 0, 1);
			const periodEnd = new Date(2026, 0, 30);
			const adb = service.calculateAverageDailyBalance(
				periodStart,
				periodEnd,
				[
					{ date: new Date(2026, 0, 10), delta: new Decimal(-400000) }, // payment, day 10
					{ date: new Date(2026, 0, 20), delta: new Decimal(200000) }, // purchase, day 20
				],
				new Decimal(1000000),
				PROCESS_TZ,
			);
			// (9 × 1000000 + 10 × 600000 + 11 × 800000) / 30 = 23800000 / 30
			expect(adb.toFixed(2)).toBe("793333.33");

			const interest = service.calculateInterest({
				averageDailyBalance: adb,
				annualRate: new Decimal("0.60"),
				periodDays: 30,
			});
			expect(interest.preIva.toFixed(2)).toBe("39666.67");
			expect(interest.iva.toFixed(2)).toBe("6346.67");
			// Total is rounded once (39666.66… + 6346.66… = 46013.33…), not per component
			const interestTotal = roundMoney(interest.total);
			expect(interestTotal.toNumber()).toBe(46013);

			const plans = [
				{
					type: "MSI" as const,
					remainingBalance: new Decimal(600000),
					currentMensualidad: new Decimal(100000),
					status: "ACTIVE" as const,
				},
			];
			const statementBalance = new Decimal(1400000);
			const revolving = service.calculateRevolvingPrincipal(statementBalance, plans);
			expect(revolving.toNumber()).toBe(800000);

			// max(1.5% × 800000 + 46013 = 58013, 1.25% × 3000000 = 37500) → 58013
			const minPayment = service.calculateMinimumPayment({
				revolvingPrincipal: revolving,
				periodInterest: interestTotal,
				creditLimit: new Decimal(3000000),
			});
			expect(minPayment.toNumber()).toBe(58013);

			const pngi = service.calculatePngi({
				totalSaldoDeudor: statementBalance,
				periodInterest: interestTotal,
				installmentPlans: plans,
			});
			expect(pngi.toNumber()).toBe(946013);
		});
	});

	describe("commissions in whole cents", () => {
		it("cash advance fee: 123457 × 5% × 1.16 = 7160.506 → 7161", () => {
			const fee = service.calculateCashAdvanceFee(new Decimal(123457), new Decimal("0.05"));
			expect(fee.toNumber()).toBe(7161);
		});

		it("fixed commission plus IVA: 12345 × 1.16 = 14320.2 → 14320", () => {
			expect(service.calculateCommissionWithIva(new Decimal(12345)).toNumber()).toBe(14320);
		});

		it("cash advance interest: 100000 × 7 days × 0.60 / 360 × 1.16 = 1353.33… → 1353", () => {
			const result = service.calculateCashAdvanceInterest(
				[{ amount: new Decimal(100000), days: 7 }],
				new Decimal("0.60"),
			);
			expect(result.total.toNumber()).toBe(1353);
		});
	});

	describe("calculatePaymentDueDate", () => {
		it("standard 20-day offset: Oct 15 + 20 = Nov 4", () => {
			const result = service.calculatePaymentDueDate(new Date(2026, 9, 15), 20, PROCESS_TZ);
			expect(result.toDateString()).toBe(new Date(2026, 10, 4).toDateString());
		});

		it("custom 15-day offset: Nov 1 + 15 = Nov 16 (Revolución holiday) → Nov 17", () => {
			const result = service.calculatePaymentDueDate(new Date(2026, 10, 1), 15, PROCESS_TZ);
			// Nov 16 2026 is third Monday of November = Revolución holiday → Nov 17
			expect(result.toDateString()).toBe(new Date(2026, 10, 17).toDateString());
		});

		it("Saturday Nov 7 2026 → Monday Nov 9 2026", () => {
			// Cut date Oct 18 + 20 = Nov 7 (Saturday) → Nov 9 (Monday)
			const result = service.calculatePaymentDueDate(new Date(2026, 9, 18), 20, PROCESS_TZ);
			expect(result.toDateString()).toBe(new Date(2026, 10, 9).toDateString());
		});

		it("Sunday Nov 8 2026 → Monday Nov 9 2026", () => {
			// Cut date Oct 19 + 20 = Nov 8 (Sunday) → Nov 9 (Monday)
			const result = service.calculatePaymentDueDate(new Date(2026, 9, 19), 20, PROCESS_TZ);
			expect(result.toDateString()).toBe(new Date(2026, 10, 9).toDateString());
		});

		it("holiday: Sep 21 2026 (Independencia observed, Monday) → Sep 22 2026", () => {
			// Cut date Sep 1 + 20 = Sep 21 (holiday, Monday) → Sep 22
			const result = service.calculatePaymentDueDate(new Date(2026, 8, 1), 20, PROCESS_TZ);
			expect(result.toDateString()).toBe(new Date(2026, 8, 22).toDateString());
		});

		it("already business day → no change", () => {
			// Nov 4 2026 is a Wednesday (business day)
			const result = service.calculatePaymentDueDate(new Date(2026, 9, 15), 20, PROCESS_TZ);
			expect(result.toDateString()).toBe(new Date(2026, 10, 4).toDateString());
		});

		it("triangulation: Jan 1 2027 (holiday) + 0 offset → Jan 4 2027 (Monday)", () => {
			// Jan 1 2027 is a holiday (Friday) → skip to Jan 4 (Monday)
			const result = service.calculatePaymentDueDate(new Date(2027, 0, 1), 0, PROCESS_TZ);
			expect(result.toDateString()).toBe(new Date(2027, 0, 4).toDateString());
		});
	});

	describe("applyPaymentWaterfall", () => {
		const owed = {
			commissionTotal: new Decimal(200),
			interestAmount: new Decimal(500),
			revolvingPrincipal: new Decimal(2000),
			msciMensualidadTotal: new Decimal(300),
			msiMensualidadTotal: new Decimal(400),
		};
		const applied = (paymentAmount: number) => {
			const r = service.applyPaymentWaterfall({
				...owed,
				paymentAmount: new Decimal(paymentAmount),
			});
			return [
				r.commissionsApplied,
				r.interestApplied,
				r.principalApplied,
				r.msciApplied,
				r.msiApplied,
				r.remainder,
			].map((d) => d.toNumber());
		};

		it("covers commissions before interest (IVA included)", () => {
			expect(applied(600)).toEqual([200, 400, 0, 0, 0, 0]);
		});

		it("covers interest before revolving principal", () => {
			expect(applied(1000)).toEqual([200, 500, 300, 0, 0, 0]);
		});

		it("covers MSCI mensualidades before MSI after the revolving principal", () => {
			expect(applied(3100)).toEqual([200, 500, 2000, 300, 100, 0]);
		});

		it("returns what exceeds every bucket as remainder", () => {
			expect(applied(5000)).toEqual([200, 500, 2000, 300, 400, 1600]);
		});

		it("treats negative owed amounts as zero", () => {
			const r = service.applyPaymentWaterfall({
				...owed,
				commissionTotal: new Decimal(-50),
				paymentAmount: new Decimal(100),
			});
			expect(r.commissionsApplied.toNumber()).toBe(0);
			expect(r.interestApplied.toNumber()).toBe(100);
		});
	});

	describe("calculateMsciMonthlyAmount", () => {
		it("French annuity on annual/12: 1,200,000 cents at 24% over 6 months → 214231", () => {
			// 1200000 × 0.02 / (1 − 1.02^−6) = 214230.97… → 214231 cents
			const result = service.calculateMsciMonthlyAmount(new Decimal(1200000), new Decimal(0.24), 6);
			expect(result.toNumber()).toBe(214231);
		});

		it("treats the rate as annual, not as the plan's total rate", () => {
			// Old flat formula gave 56000 (600000/12 + 600000·0.12/12); annuity is 53309.27…
			const result = service.calculateMsciMonthlyAmount(new Decimal(600000), new Decimal(0.12), 12);
			expect(result.toNumber()).toBe(53309);
		});

		it("splits the principal evenly when the rate is 0", () => {
			// 100000 / 3 = 33333.33… → 33333 cents
			const result = service.calculateMsciMonthlyAmount(new Decimal(100000), new Decimal(0), 3);
			expect(result.toNumber()).toBe(33333);
		});
	});
});
