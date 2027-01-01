import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { periodDayCounter } from "../common/utils/timezone.util";
import { CreditCalculationService } from "../credit-cards/calculations/credit-calculation.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { remainingPrincipal } from "./financed-principal.util";
import { StatementGenerationService } from "./statement-generation.service";

const Decimal = Prisma.Decimal;

/** Fixtures are process-local dates, so the profile timezone is the process one. */
const PROCESS_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
type Decimal = Prisma.Decimal;

/**
 * Integration tests for the statement generation lifecycle.
 *
 * Layers under test: StatementGenerationService + the REAL CreditCalculationService
 * (Banxico formulas, business-day math, Mexican holidays), wired through Nest DI.
 *
 * Only the persistence boundary is faked: a small stateful in-memory store
 * implements the Prisma delegates the generator uses, so state written by one
 * generation run is visible to the next (idempotency, plan advancement, linking).
 *
 * Known limitation of the fake: `$transaction` runs the callback directly and does
 * NOT roll back on failure, so all-or-nothing semantics are covered by unit tests
 * (and Postgres at runtime), not here. No live database is touched.
 *
 * Balance convention follows the specs: CREDIT account balance > 0 means debt.
 */

// ─── In-memory fake persistence ─────────────────────────────────────────

interface FakeTransaction {
	id: string;
	accountId: string;
	destinationAccountId: string | null;
	type: "EXPENSE" | "PAYMENT" | "INCOME" | "TRANSFER" | "INSTALLMENT";
	amount: Decimal;
	date: Date;
	statementId: string | null;
	commissionType: string | null;
	description?: string | null;
	installmentPlanId?: string | null;
	installmentNumber?: number | null;
	installmentInterest?: Decimal | null;
	installmentIva?: Decimal | null;
	refundedPlanId?: string | null;
}

interface FakeStatement {
	id: string;
	creditCardId: string;
	periodStart: Date;
	periodEnd: Date;
	balance: Decimal;
	minPayment: Decimal;
	noInterestPayment: Decimal;
	interestAmount: Decimal;
	paymentDueDate: Date | null;
	paidAmount: Decimal;
	isPaid: boolean;
	isGenerated: boolean;
	isActive?: boolean;
}

interface FakePlan {
	id: string;
	transactionId: string;
	type: "MSI" | "MSCI";
	totalMonths: number;
	currentMonth: number;
	monthlyAmount: Decimal;
	interestRate: Decimal | null;
	/** Absent = LEGACY_FLAT billing (plans created before the French method). */
	amortization?: "FRENCH" | "LEGACY_FLAT";
	status: "ACTIVE" | "COMPLETED" | "CANCELLED" | "PAID_OFF";
	updatedAt: Date;
	payoffRequestedAt?: Date | null;
	cancelledAt?: Date | null;
	paidOffAt?: Date | null;
	paidOffByTransactionId?: string | null;
	missedInstallments?: number;
}

interface DateFilter {
	gte?: Date;
	gt?: Date;
	lte?: Date;
	lt?: Date;
}

interface TxWhere {
	id?: { in: string[] };
	accountId?: string;
	destinationAccountId?: string;
	type?: string | { not: string };
	statementId?: string | null;
	commissionType?: string;
	date?: DateFilter;
	OR?: TxWhere[];
}

const CARD_ACCOUNT_ID = "acc-credit";
const DEBIT_ACCOUNT_ID = "acc-debit";
const CARD_ID = "card-1";

class FakeStore {
	accountBalance: Decimal;
	transactions: FakeTransaction[] = [];
	statements: FakeStatement[] = [];
	plans: FakePlan[] = [];
	private seq = 0;

	constructor(initialBalance: Decimal) {
		this.accountBalance = initialBalance;
	}

	nextId(prefix: string): string {
		this.seq += 1;
		return `${prefix}-${this.seq}`;
	}

	/** Adds a card EXPENSE and moves the debt balance up (positive = debt). */
	addExpense(
		amount: number,
		date: Date,
		commissionType: string | null = null,
		description: string | null = null,
	): FakeTransaction {
		const t: FakeTransaction = {
			id: this.nextId("tx"),
			accountId: CARD_ACCOUNT_ID,
			destinationAccountId: null,
			type: "EXPENSE",
			amount: new Decimal(amount),
			date,
			statementId: null,
			commissionType,
			description,
		};
		this.transactions.push(t);
		this.accountBalance = this.accountBalance.add(amount);
		return t;
	}

	/** Adds a PAYMENT from the debit account to the card and moves the debt down. */
	addPayment(amount: number, date: Date): FakeTransaction {
		const t: FakeTransaction = {
			id: this.nextId("tx"),
			accountId: DEBIT_ACCOUNT_ID,
			destinationAccountId: CARD_ACCOUNT_ID,
			type: "PAYMENT",
			amount: new Decimal(amount),
			date,
			statementId: null,
			commissionType: null,
		};
		this.transactions.push(t);
		this.accountBalance = this.accountBalance.sub(amount);
		return t;
	}

	/** Adds any movement; `debtDelta` is its expected effect on the card debt. */
	addMovement(
		type: FakeTransaction["type"],
		accountId: string,
		destinationAccountId: string | null,
		amount: number,
		date: Date,
		debtDelta: number,
	): FakeTransaction {
		const t: FakeTransaction = {
			id: this.nextId("tx"),
			accountId,
			destinationAccountId,
			type,
			amount: new Decimal(amount),
			date,
			statementId: null,
			commissionType: null,
		};
		this.transactions.push(t);
		this.accountBalance = this.accountBalance.add(debtDelta);
		return t;
	}

	/** Seeds an unpaid statement ending on `periodEnd` so the next period charges interest. */
	seedUnpaidStatement(periodStart: Date, periodEnd: Date, noInterestPayment = 1000): void {
		this.statements.push({
			id: this.nextId("stmt"),
			creditCardId: CARD_ID,
			periodStart,
			periodEnd,
			balance: this.accountBalance,
			minPayment: new Decimal(0),
			noInterestPayment: new Decimal(noInterestPayment),
			interestAmount: new Decimal(0),
			paymentDueDate: null,
			paidAmount: new Decimal(0),
			isPaid: false,
			isGenerated: true,
		});
	}

	addPlan(
		transactionId: string,
		plan: Pick<
			FakePlan,
			"type" | "totalMonths" | "monthlyAmount" | "interestRate" | "amortization"
		>,
	): FakePlan {
		const p: FakePlan = {
			id: this.nextId("plan"),
			transactionId,
			currentMonth: 0,
			status: "ACTIVE",
			updatedAt: new Date(0),
			...plan,
		};
		this.plans.push(p);
		return p;
	}

	private matchesDate(date: Date, f?: DateFilter): boolean {
		if (!f) return true;
		const t = date.getTime();
		return (
			(f.gte === undefined || t >= f.gte.getTime()) &&
			(f.gt === undefined || t > f.gt.getTime()) &&
			(f.lte === undefined || t <= f.lte.getTime()) &&
			(f.lt === undefined || t < f.lt.getTime())
		);
	}

	matches(t: FakeTransaction, where: TxWhere): boolean {
		if (where.id && !where.id.in.includes(t.id)) return false;
		if (where.accountId !== undefined && t.accountId !== where.accountId) return false;
		if (
			where.destinationAccountId !== undefined &&
			t.destinationAccountId !== where.destinationAccountId
		) {
			return false;
		}
		if (typeof where.type === "string" && t.type !== where.type) return false;
		if (typeof where.type === "object" && t.type === where.type.not) return false;
		if (where.statementId !== undefined && t.statementId !== where.statementId) return false;
		if (where.commissionType !== undefined && t.commissionType !== where.commissionType) {
			return false;
		}
		if (!this.matchesDate(t.date, where.date)) return false;
		if (where.OR && !where.OR.some((clause) => this.matches(t, clause))) return false;
		return true;
	}

	/** Builds the object passed to the `$transaction` callback. */
	buildTx() {
		return {
			cardStatement: {
				findFirst: async ({
					where,
				}: {
					where: { creditCardId: string; isActive?: boolean; periodEnd?: DateFilter };
				}) => {
					const own = this.statements.filter(
						(s) =>
							s.creditCardId === where.creditCardId &&
							(where.isActive === undefined || (s.isActive ?? true) === where.isActive) &&
							this.matchesDate(s.periodEnd, where.periodEnd),
					);
					own.sort((a, b) => b.periodEnd.getTime() - a.periodEnd.getTime());
					return own[0] ?? null;
				},
				findUnique: async ({
					where,
				}: {
					where: { creditCardId_periodStart: { creditCardId: string; periodStart: Date } };
				}) => {
					const key = where.creditCardId_periodStart;
					return (
						this.statements.find(
							(s) =>
								s.creditCardId === key.creditCardId &&
								s.periodStart.getTime() === key.periodStart.getTime(),
						) ?? null
					);
				},
				create: async ({ data }: { data: Partial<FakeStatement> }) => {
					const created: FakeStatement = {
						id: this.nextId("stmt"),
						paidAmount: new Decimal(0),
						isPaid: false,
						isGenerated: false,
						isActive: true,
						paymentDueDate: null,
						...data,
					} as FakeStatement;
					this.statements.push(created);
					return created;
				},
			},
			transaction: {
				findMany: async ({ where }: { where: TxWhere }) =>
					this.transactions.filter((t) => this.matches(t, where)),
				findFirst: async ({ where }: { where: TxWhere }) =>
					this.transactions.find((t) => this.matches(t, where)) ?? null,
				updateMany: async ({ where, data }: { where: TxWhere; data: { statementId: string } }) => {
					const hit = this.transactions.filter((t) => this.matches(t, where));
					for (const t of hit) t.statementId = data.statementId;
					return { count: hit.length };
				},
				create: async ({ data }: { data: Record<string, unknown> }) => {
					const created = {
						id: this.nextId("tx"),
						destinationAccountId: null,
						statementId: null,
						commissionType: null,
						...data,
					} as Record<string, unknown>;
					this.transactions.push(created as never);
					return created;
				},
			},
			installmentPlan: {
				findMany: async ({
					where,
				}: {
					where: {
						status: string | { in: string[] };
						transaction: { accountId: string; date?: DateFilter };
					};
				}) =>
					this.plans
						.filter((p) =>
							typeof where.status === "string"
								? p.status === where.status
								: where.status.in.includes(p.status),
						)
						.map((p) => ({
							...p,
							transaction: this.transactions.find((t) => t.id === p.transactionId),
						}))
						.filter(
							(p) =>
								p.transaction !== undefined &&
								p.transaction.accountId === where.transaction.accountId &&
								this.matchesDate(p.transaction.date, where.transaction.date),
						),
				update: async ({ where, data }: { where: { id: string }; data: Partial<FakePlan> }) => {
					const plan = this.plans.find((p) => p.id === where.id);
					if (!plan) throw new Error(`plan ${where.id} not found`);
					Object.assign(plan, data);
					return plan;
				},
			},
			account: {
				findFirst: async () => ({ id: CARD_ACCOUNT_ID, balance: this.accountBalance }),
				update: async ({ data }: { data: { balance: { increment: number } } }) => {
					if (data.balance && typeof data.balance === "object" && "increment" in data.balance) {
						this.accountBalance = new Decimal(this.accountBalance).add(data.balance.increment);
					}
					return { id: CARD_ACCOUNT_ID, balance: this.accountBalance };
				},
			},
		};
	}
}

// ─── Harness ────────────────────────────────────────────────────────────

async function buildHarness(
	store: FakeStore,
	cutDay = 15,
	rate = "0.36",
	creditLimit = 20000,
	maxCatchUp = "12",
	timeZone = PROCESS_TZ,
	fees: {
		annualFee?: number;
		annualFeeMonth?: number;
		lateFee?: number;
		paymentDueDays?: number;
		partialPngiInterestMode?: "WHOLE_BALANCE" | "UNPAID_PORTION";
	} = {},
) {
	const card = {
		id: CARD_ID,
		accountId: CARD_ACCOUNT_ID,
		cutDay,
		interestRate: new Decimal(rate),
		creditLimit: new Decimal(creditLimit),
		creditLimitChanges: [],
		paymentDueDays: 20,
		createdAt: new Date(2000, 0, 1),
		account: { profile: { timezone: timeZone } },
		...fees,
	};
	const prisma = {
		creditCard: { findMany: jest.fn().mockResolvedValue([card]) },
		$transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(store.buildTx())),
	};
	const config = {
		get: (key: string) => (key === "CREDIT_CARD_MAX_CATCH_UP_PERIODS" ? maxCatchUp : undefined),
	};
	const moduleRef = await Test.createTestingModule({
		providers: [
			StatementGenerationService,
			CreditCalculationService, // REAL calculation engine
			{ provide: PrismaService, useValue: prisma },
			{ provide: ConfigService, useValue: config },
		],
	}).compile();
	return { service: moduleRef.get(StatementGenerationService), prisma };
}

/** Runs generatePending with the clock pinned to `now`. */
async function generateAt(service: StatementGenerationService, now: Date): Promise<void> {
	const realNow = Date.now;
	Date.now = jest.fn(() => now.getTime());
	try {
		await service.generatePending("profile-1");
	} finally {
		Date.now = realNow;
	}
}

function latest(store: FakeStore): FakeStatement {
	return store.statements[store.statements.length - 1];
}

function installmentRows(store: FakeStore): FakeTransaction[] {
	return store.transactions.filter((t) => t.type === "INSTALLMENT");
}

// ─── T-057 / T-058: statement generation lifecycle ──────────────────────

describe("Statement generation lifecycle (integration)", () => {
	it("generates a frozen statement from transactions → interest → minPayment → paymentDueDate", async () => {
		const store = new FakeStore(new Decimal(0));
		const t1 = store.addExpense(1000, new Date(2026, 8, 20)); // Sep 20
		const t2 = store.addExpense(2000, new Date(2026, 9, 1)); // Oct 1
		const t3 = store.addExpense(500, new Date(2026, 9, 10)); // Oct 10
		// Dated after the Sep 16 – Oct 15 period: must not leak into statement 1
		const tAfter = store.addExpense(400, new Date(2026, 9, 16));
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16)); // Oct 16

		expect(store.statements).toHaveLength(1);
		const s = store.statements[0];
		expect(s.isGenerated).toBe(true);
		expect(s.creditCardId).toBe(CARD_ID);
		expect(s.periodStart).toEqual(new Date(2026, 8, 16));
		expect(s.periodEnd.getFullYear()).toBe(2026);
		expect(s.periodEnd.getMonth()).toBe(9);
		expect(s.periodEnd.getDate()).toBe(15);

		// Balance at cut = 1000 + 2000 + 500 (the 400 charge belongs to the next period)
		expect(s.balance.toFixed(2)).toBe("3500.00");
		// First statement has no previous period → no interest
		expect(s.interestAmount.toFixed(2)).toBe("0.00");
		// No installment plans → PNGI equals the statement balance
		expect(s.noInterestPayment.toFixed(2)).toBe("3500.00");
		// Formula (a) = 1.5% × 3500 = 52.50; formula (b) = 1.25% × 20000 = 250 → (b) wins
		expect(s.minPayment.toFixed(2)).toBe("250.00");
		// Oct 15 + 20 days = Nov 4, 2026 (Wednesday, business day)
		expect(s.paymentDueDate).toEqual(new Date(2026, 10, 4));

		// Period transactions are linked; the later one is not
		expect([t1.statementId, t2.statementId, t3.statementId]).toEqual([s.id, s.id, s.id]);
		expect(tAfter.statementId).toBeNull();
	});

	it("is idempotent: a second read the same day creates no duplicate", async () => {
		const store = new FakeStore(new Decimal(0));
		store.addExpense(1000, new Date(2026, 8, 20));
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));
		await generateAt(service, new Date(2026, 9, 16));

		expect(store.statements).toHaveLength(1);
	});

	it("charges IVA-inclusive interest when the previous statement was not paid in full", async () => {
		const store = new FakeStore(new Decimal(0));
		store.addExpense(100000, new Date(2026, 8, 20));
		store.addExpense(200000, new Date(2026, 9, 1));
		store.addExpense(50000, new Date(2026, 9, 10));
		store.addExpense(40000, new Date(2026, 9, 16)); // period 2 purchase
		const { service } = await buildHarness(store, 15, "0.36", 2000000);
		await generateAt(service, new Date(2026, 9, 16));
		expect(store.statements).toHaveLength(1);

		// Partial payment of 100,000 on Oct 25 is applied to statement 1 (< 350,000 PNGI)
		const payment = store.addPayment(100000, new Date(2026, 9, 25));
		store.statements[0].paidAmount = new Decimal(100000);

		await generateAt(service, new Date(2026, 10, 16)); // Nov 16

		expect(store.statements).toHaveLength(2);
		const s2 = store.statements[1];
		expect(s2.periodStart).toEqual(new Date(2026, 9, 16));

		// Principal at cut = 350,000 + 40,000 - 100,000 = 290,000; balance includes the period interest
		expect(s2.balance.toNumber()).toBe(301472);
		// Daily balances (31 days): 9 × 390,000 (Oct 16-24) + 22 × 290,000 (Oct 25 - Nov 15) = 9,890,000
		// ADB × (0.36 / 360) × 31 = 9,890 pre-IVA; × 1.16 = 11,472.4 → 11,472
		expect(s2.interestAmount.toNumber()).toBe(11472);
		// PNGI = 290,000 principal + 11,472 interest
		expect(s2.noInterestPayment.toNumber()).toBe(301472);
		// (a) = 1.5% × 290,000 + 11,472 = 15,822 < (b) = 1.25% × 2,000,000 = 25,000
		expect(s2.minPayment.toNumber()).toBe(25000);
		// Nov 15 + 20 days = Sat Dec 5 → next business day Mon Dec 7
		expect(s2.paymentDueDate).toEqual(new Date(2026, 11, 7));
		expect(payment.statementId).toBe(s2.id);
	});

	it("charges no interest when the previous statement was paid at least in full", async () => {
		const store = new FakeStore(new Decimal(0));
		store.addExpense(3000, new Date(2026, 9, 5));
		const { service } = await buildHarness(store);
		await generateAt(service, new Date(2026, 9, 16));

		store.addPayment(3000, new Date(2026, 9, 25));
		store.statements[0].paidAmount = new Decimal(3000);
		await generateAt(service, new Date(2026, 10, 16));

		expect(store.statements).toHaveLength(2);
		expect(store.statements[1].balance.toFixed(2)).toBe("0.00");
		expect(store.statements[1].interestAmount.toFixed(2)).toBe("0.00");
		expect(store.statements[1].minPayment.toFixed(2)).toBe("0.00");
	});

	it("catches up three missed periods in order, charging interest on unpaid prior statements", async () => {
		const store = new FakeStore(new Decimal(0));
		store.addExpense(120000, new Date(2026, 7, 1)); // Aug 1 → period 1
		store.addExpense(80000, new Date(2026, 8, 1)); // Sep 1 → period 2
		// Statement for Jun 16 – Jul 15 already exists and carries nothing to pay
		store.statements.push({
			id: "stmt-seed",
			creditCardId: CARD_ID,
			periodStart: new Date(2026, 5, 16),
			periodEnd: new Date(2026, 6, 15, 23, 59, 59, 999),
			balance: new Decimal(0),
			minPayment: new Decimal(0),
			noInterestPayment: new Decimal(0),
			interestAmount: new Decimal(0),
			paymentDueDate: null,
			paidAmount: new Decimal(0),
			isPaid: false,
			isGenerated: true,
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 20)); // Oct 20

		expect(store.statements).toHaveLength(4);
		const [, p1, p2, p3] = store.statements;
		expect(p1.periodStart).toEqual(new Date(2026, 6, 16));
		expect(p2.periodStart).toEqual(new Date(2026, 7, 16));
		expect(p3.periodStart).toEqual(new Date(2026, 8, 16));

		// Each period is frozen at its own cut, not at today's balance
		expect(p1.balance.toNumber()).toBe(120000);
		// p2: 120,000 (p1) + 80,000 expense = 200,000 principal + 5,707 period interest
		expect(p2.balance.toNumber()).toBe(205707);
		// p3: carries p2 exactly once (its INTEREST_CHARGE is dated on the p2 cut) + 7,159
		expect(p3.balance.toNumber()).toBe(212866);
		expect(p3.noInterestPayment.toNumber()).toBe(212866);
		expect(store.accountBalance.toNumber()).toBe(212866);

		// Previous statement carried nothing to pay → no interest on period 1
		expect(p1.interestAmount.toNumber()).toBe(0);
		// Period 2: (16 × 120,000 + 15 × 200,000) / 31 × 0.001 × 31 = 4,920 × 1.16 = 5,707.2
		expect(p2.interestAmount.toNumber()).toBe(5707);
		// Period 3: balance is now 205,707 (200,000 + 5,707 interest from p2, materialized as transaction)
		// 205,707 × 0.001 × 30 = 6,171.21 × 1.16 = 7,158.6 → 7,159
		expect(p3.interestAmount.toNumber()).toBe(7159);
	});

	it("reports a saldo a favor as owing nothing", async () => {
		const store = new FakeStore(new Decimal(0));
		store.addPayment(1500, new Date(2026, 9, 5)); // overpayment → balance -1500
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		const s = latest(store);
		expect(s.balance.toFixed(2)).toBe("-1500.00");
		expect(s.noInterestPayment.toFixed(2)).toBe("0.00");
		expect(s.minPayment.toFixed(2)).toBe("0.00");
		expect(s.interestAmount.toFixed(2)).toBe("0.00");
	});

	it("LEGACY_FLAT MSCI: excludes plan principal from PNGI but includes the monthly payment", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(6000, new Date(2026, 9, 5)); // Oct 5
		store.addPlan(purchase.id, {
			type: "MSCI",
			amortization: "LEGACY_FLAT",
			totalMonths: 12,
			monthlyAmount: new Decimal(560), // 6000/12 + 6000 × 0.12 / 12
			interestRate: new Decimal("0.12"),
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		const s = latest(store);
		// Full purchase + the MSCI interest share billed at this cut
		expect(s.balance.toFixed(2)).toBe("6060.00");
		// PNGI = 6000 - 6000 (remaining principal) + 560 (current mensualidad)
		expect(s.noInterestPayment.toFixed(2)).toBe("560.00");
		// Plan advanced one month
		expect(store.plans[0].currentMonth).toBe(1);
		expect(store.plans[0].status).toBe("ACTIVE");
	});
});

// ─── Statement math against a real bank statement ───────────────────────

describe("Statement math (integration)", () => {
	const seedStart = new Date(2026, 7, 16);
	const seedEnd = new Date(2026, 8, 15, 23, 59, 59, 999);

	// Period Sep 16 – Oct 15 (30 days). Day convention: day 1 = Sep 16, a movement
	// applies on its own day, so day 10 = Sep 25 and day 20 = Oct 5.
	// Amounts in integer cents
	it("reference scenario: interest is part of balance, PNGI and minimum payment", async () => {
		const store = new FakeStore(new Decimal(1000000));
		// PNGI 1,000,000: the 400,000 paid before the due date does not cover it
		store.seedUnpaidStatement(seedStart, seedEnd, 1000000);
		store.addPayment(400000, new Date(2026, 8, 25)); // day 10
		store.addExpense(200000, new Date(2026, 9, 5)); // day 20
		const { service } = await buildHarness(store, 15, "0.60", 3000000);

		await generateAt(service, new Date(2026, 9, 16));

		const s = latest(store);
		// ADB = (9 × 1000000 + 10 × 600000 + 11 × 800000) / 30 = 793333.33
		// → 39666.67 + IVA = 46013.33 → 46013 whole cents
		expect(s.interestAmount.toNumber()).toBe(46013);
		// Principal at cut 800,000 + interest
		expect(s.balance.toNumber()).toBe(846013);
		expect(s.noInterestPayment.toNumber()).toBe(846013);
		// max(1.5% × 800000 + 46013, 1.25% × 3000000 = 37500)
		expect(s.minPayment.toNumber()).toBe(58013);
		expect(store.accountBalance.toNumber()).toBe(846013);
	});

	it("counts cash advances and refunds when reconstructing the opening balance", async () => {
		const store = new FakeStore(new Decimal(0));
		store.seedUnpaidStatement(seedStart, seedEnd, 100000);
		// Cash advance out of the card to the debit account on day 10
		store.addMovement(
			"TRANSFER",
			CARD_ACCOUNT_ID,
			DEBIT_ACCOUNT_ID,
			100000,
			new Date(2026, 8, 25),
			100000,
		);
		// Refund on day 20
		store.addMovement("INCOME", CARD_ACCOUNT_ID, null, 50000, new Date(2026, 9, 5), -50000);
		// Refund after the cut: rolled back, not part of this statement
		store.addMovement("INCOME", CARD_ACCOUNT_ID, null, 20000, new Date(2026, 9, 20), -20000);
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		const s = latest(store);
		// Opening 0: ADB = (9 × 0 + 10 × 100,000 + 11 × 50,000) / 30 = 51,666.67
		// 51,666.67 × 0.001 × 30 = 1,550 × 1.16 = 1,798
		expect(s.interestAmount.toNumber()).toBe(1798);
		expect(s.balance.toNumber()).toBe(51798);
		// Cash advance, in-period refund and the INTEREST_CHARGE are linked; the later refund is not
		expect(store.transactions.filter((t) => t.statementId === s.id)).toHaveLength(3);
	});

	// Cash advance of 200,000 cents on day 4 (Sep 20): 26 days to the Oct 15 cut, both inclusive
	const cashAdvance = (store: FakeStore) =>
		store.addMovement(
			"TRANSFER",
			CARD_ACCOUNT_ID,
			DEBIT_ACCOUNT_ID,
			200000,
			new Date(2026, 8, 20, 12),
			200000,
		);

	it("charges cash advance interest without grace when the previous PNGI was paid on time", async () => {
		const store = new FakeStore(new Decimal(100000));
		store.seedUnpaidStatement(seedStart, seedEnd, 100000);
		store.addPayment(100000, new Date(2026, 8, 18, 12)); // covers the PNGI before the due date
		cashAdvance(store);
		// Its fee (200000 × 6.5% + IVA), a commission linked to the statement for the payment waterfall
		const fee = store.addExpense(15080, new Date(2026, 8, 20, 12), "CASH_ADVANCE");
		const { service } = await buildHarness(store, 15, "0.60", 3000000);

		await generateAt(service, new Date(2026, 9, 16));

		const s = latest(store);
		// 200000 × 0.60 / 360 × 26 = 8666.67 × 1.16 = 10053.33, only the total is rounded
		expect(s.interestAmount.toNumber()).toBe(10053);
		expect(s.balance.toNumber()).toBe(225133);
		expect(fee.statementId).toBe(s.id);
	});

	it("charges cash advance interest only on the part beyond a saldo a favor", async () => {
		const store = new FakeStore(new Decimal(-100000));
		store.seedUnpaidStatement(seedStart, seedEnd, 0); // nothing owed → no ADB interest
		cashAdvance(store);
		const { service } = await buildHarness(store, 15, "0.60", 3000000);

		await generateAt(service, new Date(2026, 9, 16));

		// 100000 drawn from the line × 0.60 / 360 × 26 × 1.16 = 5026.67 → 5027
		expect(latest(store).interestAmount.toNumber()).toBe(5027);
	});

	it("does not add cash advance interest on top of the ADB interest when the PNGI was unpaid", async () => {
		const store = new FakeStore(new Decimal(100000));
		store.seedUnpaidStatement(seedStart, seedEnd, 100000);
		cashAdvance(store);
		const { service } = await buildHarness(store, 15, "0.60", 3000000);

		await generateAt(service, new Date(2026, 9, 16));

		// ADB = (4 × 100000 + 26 × 300000) / 30 = 273333.33 → 13666.67 + IVA = 15853.33
		expect(latest(store).interestAmount.toNumber()).toBe(15853);
	});
});

// ─── T-059 / T-060: installment plan lifecycle ──────────────────────────

describe("Installment plan lifecycle across statements (integration)", () => {
	it("advances MSI 3 months 0→1→2→3, completes on the 3rd and excludes it from the 4th", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(3000, new Date(2026, 9, 5)); // Oct 5
		const plan = store.addPlan(purchase.id, {
			type: "MSI",
			totalMonths: 3,
			monthlyAmount: new Decimal(1000),
			interestRate: null,
		});
		const { service } = await buildHarness(store);

		// ── Statement 1 (Sep 16 – Oct 15) ──
		await generateAt(service, new Date(2026, 9, 16));
		const s1 = latest(store);
		expect(s1.balance.toFixed(2)).toBe("3000.00");
		// PNGI = 3000 - 3000 (remaining) + 1000 (mensualidad 1)
		expect(s1.noInterestPayment.toFixed(2)).toBe("1000.00");
		expect(plan.currentMonth).toBe(1);
		expect(plan.status).toBe("ACTIVE");

		// User pays the mensualidad (applied to statement 1)
		store.addPayment(1000, new Date(2026, 9, 20));
		s1.paidAmount = new Decimal(1000);

		// ── Statement 2 (Oct 16 – Nov 15) ──
		await generateAt(service, new Date(2026, 10, 16));
		const s2 = latest(store);
		expect(s2.balance.toFixed(2)).toBe("2000.00");
		// PNGI = 2000 - 2000 (remaining) + 1000
		expect(s2.noInterestPayment.toFixed(2)).toBe("1000.00");
		expect(s2.interestAmount.toFixed(2)).toBe("0.00"); // previous paid in full
		expect(plan.currentMonth).toBe(2);
		expect(plan.status).toBe("ACTIVE");

		store.addPayment(1000, new Date(2026, 10, 20));
		s2.paidAmount = new Decimal(1000);

		// ── Statement 3 (Nov 16 – Dec 15): final mensualidad ──
		await generateAt(service, new Date(2026, 11, 16));
		const s3 = latest(store);
		expect(s3.balance.toFixed(2)).toBe("1000.00");
		// PNGI = 1000 - 1000 (remaining) + 1000
		expect(s3.noInterestPayment.toFixed(2)).toBe("1000.00");
		expect(plan.currentMonth).toBe(3);
		expect(plan.status).toBe("COMPLETED");

		store.addPayment(1000, new Date(2026, 11, 20));
		s3.paidAmount = new Decimal(1000);

		// ── Statement 4 (Dec 16 – Jan 15): completed plan no longer counted ──
		await generateAt(service, new Date(2027, 0, 16));
		const s4 = latest(store);
		expect(store.statements).toHaveLength(4);
		expect(s4.balance.toFixed(2)).toBe("0.00");
		expect(s4.noInterestPayment.toFixed(2)).toBe("0.00");
		expect(plan.currentMonth).toBe(3); // not advanced again
		expect(plan.status).toBe("COMPLETED");
	});

	it("does not include or advance a plan purchased after the statement period", async () => {
		const store = new FakeStore(new Decimal(0));
		const early = store.addExpense(1000, new Date(2026, 8, 20)); // in period 1
		const late = store.addExpense(2400, new Date(2026, 9, 20)); // Oct 20: period 2
		store.addPlan(late.id, {
			type: "MSI",
			totalMonths: 12,
			monthlyAmount: new Decimal(200),
			interestRate: null,
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16)); // only period 1 is due

		const s1 = latest(store);
		expect(early.statementId).toBe(s1.id);
		expect(late.statementId).toBeNull();
		expect(s1.balance.toFixed(2)).toBe("1000.00");
		expect(s1.noInterestPayment.toFixed(2)).toBe("1000.00");
		expect(store.plans[0].currentMonth).toBe(0);
	});
});

// ─── T-066 / T-067: installment transactions per cut ────────────────────

describe("Installment transactions billed at each cut (integration)", () => {
	it("bills MSI 1/3, 2/3, 3/3 in three consecutive statements without touching the balance", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(3000, new Date(2026, 9, 5), null, "Laptop"); // Oct 5
		const plan = store.addPlan(purchase.id, {
			type: "MSI",
			totalMonths: 3,
			monthlyAmount: new Decimal(1000),
			interestRate: null,
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));
		const s1 = latest(store);
		// Installment rows never move the debt: the full purchase already counted
		expect(store.accountBalance.toFixed(2)).toBe("3000.00");
		store.addPayment(1000, new Date(2026, 9, 20));
		s1.paidAmount = new Decimal(1000);

		await generateAt(service, new Date(2026, 10, 16));
		const s2 = latest(store);
		expect(store.accountBalance.toFixed(2)).toBe("2000.00");
		store.addPayment(1000, new Date(2026, 10, 20));
		s2.paidAmount = new Decimal(1000);

		await generateAt(service, new Date(2026, 11, 16));
		const s3 = latest(store);
		store.addPayment(1000, new Date(2026, 11, 20));
		s3.paidAmount = new Decimal(1000);

		await generateAt(service, new Date(2027, 0, 16));
		const s4 = latest(store);

		const rows = installmentRows(store);
		expect(rows.map((r) => [r.statementId, r.installmentNumber, r.description])).toEqual([
			[s1.id, 1, "Laptop (1/3)"],
			[s2.id, 2, "Laptop (2/3)"],
			[s3.id, 3, "Laptop (3/3)"],
		]);
		for (const row of rows) {
			expect(row.installmentPlanId).toBe(plan.id);
			expect(row.accountId).toBe(CARD_ACCOUNT_ID);
			expect(row.amount.toString()).toBe("1000");
		}
		// Each row is dated on its statement's cut day
		expect(rows.map((r) => r.date)).toEqual([s1.periodEnd, s2.periodEnd, s3.periodEnd]);
		// Frozen statements are unchanged by the informational rows
		expect([s1.balance, s2.balance, s3.balance, s4.balance].map((b) => b.toFixed(2))).toEqual([
			"3000.00",
			"2000.00",
			"1000.00",
			"0.00",
		]);
		expect(s4.noInterestPayment.toFixed(2)).toBe("0.00");
		expect(store.accountBalance.toFixed(2)).toBe("0.00");
		expect(plan.status).toBe("COMPLETED");
		// No 4th installment once the plan is completed
		expect(rows.some((r) => r.statementId === s4.id)).toBe(false);
	});

	it("uses a fallback description when the purchase has none", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(1200, new Date(2026, 9, 5));
		store.addPlan(purchase.id, {
			type: "MSI",
			totalMonths: 6,
			monthlyAmount: new Decimal(200),
			interestRate: null,
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		const [row] = installmentRows(store);
		expect(row.description).toBe("Installment purchase (1/6)");
		expect(row.amount.toString()).toBe("200");
	});

	it("does not bill a plan purchased after the statement period", async () => {
		const store = new FakeStore(new Decimal(0));
		const late = store.addExpense(2400, new Date(2026, 9, 20)); // Oct 20: next period
		store.addPlan(late.id, {
			type: "MSI",
			totalMonths: 12,
			monthlyAmount: new Decimal(200),
			interestRate: null,
		});
		store.addExpense(100, new Date(2026, 8, 20)); // ordinary charge in period 1
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		expect(store.statements).toHaveLength(1);
		expect(installmentRows(store)).toHaveLength(0);
	});

	it("LEGACY_FLAT MSCI: adds the flat interest to the debt at each cut, PNGI = mensualidad", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(6000, new Date(2026, 9, 5), null, "Phone");
		store.addPlan(purchase.id, {
			type: "MSCI",
			amortization: "LEGACY_FLAT",
			totalMonths: 12,
			monthlyAmount: new Decimal(560), // 500 principal + 60 interest
			interestRate: new Decimal("0.12"),
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));
		const s1 = latest(store);
		// Interest component is new debt charged at the cut
		expect(store.accountBalance.toFixed(2)).toBe("6060.00");
		// Frozen balance includes cut-time charges (same as INTEREST_CHARGE)
		expect(s1.balance.toFixed(2)).toBe("6060.00");
		expect(s1.noInterestPayment.toFixed(2)).toBe("560.00");
		const [row1] = installmentRows(store);
		expect(row1.amount.toString()).toBe("560");
		expect(row1.description).toBe("Phone (1/12)");

		store.addPayment(560, new Date(2026, 9, 20));
		s1.paidAmount = new Decimal(560);

		await generateAt(service, new Date(2026, 10, 16));
		const s2 = latest(store);
		// 6060 - 560 paid = 5500 principal (carried interest included) + 60 MSCI interest of cut 2
		expect(s2.balance.toFixed(2)).toBe("5560.00");
		// PNGI = 5500 - 5500 remaining principal + 560 → no double counted interest
		expect(s2.noInterestPayment.toFixed(2)).toBe("560.00");
		expect(s2.interestAmount.toFixed(2)).toBe("0.00");
		expect(store.accountBalance.toFixed(2)).toBe("5560.00");
		expect(installmentRows(store).map((r) => r.installmentNumber)).toEqual([1, 2]);
	});

	// Amounts in integer cents: 1,200,000 at 24% annual over 6 months, French payment 214,231
	it("FRENCH MSCI: bills declining interest + IVA on top and PNGI = mensualidad + IVA", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(1200000, new Date(2026, 9, 5), null, "TV");
		store.addPlan(purchase.id, {
			type: "MSCI",
			amortization: "FRENCH",
			totalMonths: 6,
			monthlyAmount: new Decimal(214231),
			interestRate: new Decimal("0.24"),
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));
		const s1 = latest(store);
		// 24,000 interest (2% of 1,200,000) + 3,840 IVA are new debt
		expect(store.accountBalance.toNumber()).toBe(1227840);
		expect(s1.balance.toNumber()).toBe(1227840);
		// PNGI = 1,200,000 − 1,200,000 financed + 214,231 + 3,840
		expect(s1.noInterestPayment.toNumber()).toBe(218071);
		const [row1] = installmentRows(store);
		expect(row1.amount.toNumber()).toBe(214231);
		expect(row1.installmentInterest?.toNumber()).toBe(24000);
		expect(row1.installmentIva?.toNumber()).toBe(3840);

		store.addPayment(218071, new Date(2026, 9, 20));
		s1.paidAmount = new Decimal(218071);

		await generateAt(service, new Date(2026, 10, 16));
		const s2 = latest(store);
		// 1,227,840 − 218,071 = 1,009,769 (the French balance) + 20,195 + 3,231 IVA
		expect(s2.balance.toNumber()).toBe(1033195);
		// Revolving 0: PNGI = 214,231 + 3,231; no ordinary interest (PNGI covered)
		expect(s2.noInterestPayment.toNumber()).toBe(217462);
		expect(s2.interestAmount.toNumber()).toBe(0);
		const row2 = installmentRows(store)[1];
		expect(row2.installmentInterest?.toNumber()).toBe(20195);
		expect(row2.installmentIva?.toNumber()).toBe(3231);
	});

	it("FRENCH MSCI full lifecycle: 6 cuts paid on time, the plan closes at 0", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(1200000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, {
			type: "MSCI",
			amortization: "FRENCH",
			totalMonths: 6,
			monthlyAmount: new Decimal(214231), // 1,200,000 cents at 24% annual, French
			interestRate: new Decimal("0.24"),
		});
		const { service } = await buildHarness(store);
		// Banamex method: interest on the French balance, 16% IVA on top, in whole cents
		const expected = [
			{ interest: 24000, iva: 3840, due: 218071 },
			{ interest: 20195, iva: 3231, due: 217462 },
			{ interest: 16315, iva: 2610, due: 216841 },
			{ interest: 12356, iva: 1977, due: 216208 },
			{ interest: 8319, iva: 1331, due: 215562 },
			{ interest: 4201, iva: 672, due: 214903 },
		];

		let cutCharges = new Decimal(0);
		let paid = new Decimal(0);
		for (const [i, cut] of expected.entries()) {
			const before = store.accountBalance;
			await generateAt(service, new Date(2026, 9 + i, 16));
			const statement = latest(store);
			const row = installmentRows(store)[i];

			expect(row.installmentNumber).toBe(i + 1);
			expect(row.description).toBe(`TV (${i + 1}/6)`);
			expect(row.statementId).toBe(statement.id);
			// The mensualidad (principal + interest) is fixed; the last one closes the balance
			expect(row.amount.toNumber()).toBe(214231);
			expect(row.installmentInterest?.toNumber()).toBe(cut.interest);
			expect(row.installmentIva?.toNumber()).toBe(cut.iva);
			expect(statement.noInterestPayment.toNumber()).toBe(cut.due);
			expect(statement.interestAmount.toNumber()).toBe(0);
			// Only interest + IVA are new debt at the cut
			const charged = store.accountBalance.sub(before);
			expect(charged.toNumber()).toBe(cut.interest + cut.iva);
			cutCharges = cutCharges.add(charged);

			// The PNGI is paid in full on time
			store.addPayment(cut.due, new Date(2026, 9 + i, 20));
			statement.paidAmount = new Decimal(cut.due);
			paid = paid.add(cut.due);
		}

		expect(plan).toMatchObject({ status: "COMPLETED", currentMonth: 6 });
		expect(remainingPrincipal({ ...plan, transaction: purchase }).toNumber()).toBe(0);
		expect(cutCharges.toNumber()).toBe(99047); // Σ interest 85,386 + Σ IVA 13,661
		expect(paid.toNumber()).toBe(1299047); // purchase + Σ(interest + IVA)
		expect(store.accountBalance.toNumber()).toBe(0);

		// Nothing more is billed after the plan completes
		await generateAt(service, new Date(2027, 3, 16));
		expect(installmentRows(store)).toHaveLength(6);
		expect(latest(store).noInterestPayment.toNumber()).toBe(0);
	});

	it("never bills an empty installment: a plan amortized early completes instead", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(1200000, new Date(2026, 9, 5), null, "TV");
		// Legacy data: a mensualidad far above the French 416,106 amortizes it in 2 of 3
		const plan = store.addPlan(purchase.id, {
			type: "MSCI",
			amortization: "FRENCH",
			totalMonths: 3,
			monthlyAmount: new Decimal(700000),
			interestRate: new Decimal("0.24"),
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));
		await generateAt(service, new Date(2026, 10, 16));
		expect(plan).toMatchObject({ status: "ACTIVE", currentMonth: 2 });

		await generateAt(service, new Date(2026, 11, 16));

		const rows = installmentRows(store);
		// 2/3: the 524,000 left after 1/3 (700,000 − 24,000 interest) + 10,480 interest
		expect(rows.map((r) => [r.installmentNumber, r.amount.toNumber()])).toEqual([
			[1, 700000],
			[2, 534480],
		]);
		expect(plan).toMatchObject({ status: "COMPLETED", currentMonth: 3 });
	});
});

describe("Early payoff of a single plan billed at the next cut (integration)", () => {
	it("MSI: bills the remaining principal once as the final installment and closes the plan", async () => {
		const store = new FakeStore(new Decimal(0));
		const laptop = store.addExpense(12000, new Date(2026, 9, 5), null, "Laptop");
		const plan = store.addPlan(laptop.id, {
			type: "MSI",
			totalMonths: 12,
			monthlyAmount: new Decimal(1000),
			interestRate: null,
		});
		const phone = store.addExpense(900, new Date(2026, 9, 6), null, "Phone");
		const other = store.addPlan(phone.id, {
			type: "MSI",
			totalMonths: 3,
			monthlyAmount: new Decimal(300),
			interestRate: null,
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));
		const s1 = latest(store);
		expect(s1.noInterestPayment.toFixed(2)).toBe("1300.00");
		store.addPayment(1300, new Date(2026, 9, 20));
		s1.paidAmount = new Decimal(1300);
		// The user requests the payoff of the laptop before the next cut
		plan.payoffRequestedAt = new Date(2026, 9, 25);

		await generateAt(service, new Date(2026, 10, 16));
		const s2 = latest(store);

		const s2Rows = installmentRows(store).filter((r) => r.statementId === s2.id);
		const payoffRow = s2Rows.find((r) => r.installmentPlanId === plan.id);
		expect(s2Rows).toHaveLength(2);
		expect(payoffRow?.installmentNumber).toBe(12);
		expect(payoffRow?.amount.toFixed(2)).toBe("11000.00");
		expect(payoffRow?.installmentInterest?.toFixed(2)).toBe("0.00");
		expect(payoffRow?.installmentIva?.toFixed(2)).toBe("0.00");
		expect(payoffRow?.description).toBe("Laptop (12/12, payoff)");
		// The other plan bills its regular installment
		expect(s2Rows.find((r) => r.installmentPlanId === other.id)?.description).toBe("Phone (2/3)");
		// Principal was already debt: the payoff row does not move the balance
		expect(store.accountBalance.toFixed(2)).toBe("11600.00");
		expect(s2.balance.toFixed(2)).toBe("11600.00");
		// PNGI = 11,600 − 11,600 financed + 11,000 payoff + 300 → the payoff counted once
		expect(s2.noInterestPayment.toFixed(2)).toBe("11300.00");
		expect(s2.interestAmount.toFixed(2)).toBe("0.00");
		expect(plan).toMatchObject({ status: "PAID_OFF", currentMonth: 12 });
		// The payoff takes effect at the cut that billed it
		expect(plan.paidOffAt).toEqual(s2.periodEnd);
		expect(plan.payoffRequestedAt).toEqual(new Date(2026, 9, 25));
		expect(other).toMatchObject({ status: "ACTIVE", currentMonth: 2 });

		store.addPayment(11300, new Date(2026, 10, 20));
		s2.paidAmount = new Decimal(11300);
		await generateAt(service, new Date(2026, 11, 16));
		const s3 = latest(store);

		// Nothing more is billed for the paid-off plan
		expect(installmentRows(store).filter((r) => r.installmentPlanId === plan.id)).toHaveLength(2);
		expect(s3.noInterestPayment.toFixed(2)).toBe("300.00");
		expect(s3.interestAmount.toFixed(2)).toBe("0.00");
	});

	it("FRENCH MSCI: bills the schedule balance without interest or IVA", async () => {
		// Cents: 1,200,000 at 24% over 6, French payment 214,231; 1/6 due 218,071 with IVA
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(1200000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, {
			type: "MSCI",
			amortization: "FRENCH",
			totalMonths: 6,
			monthlyAmount: new Decimal(214231),
			interestRate: new Decimal("0.24"),
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));
		const s1 = latest(store);
		store.addPayment(218071, new Date(2026, 9, 20));
		s1.paidAmount = new Decimal(218071);
		plan.payoffRequestedAt = new Date(2026, 10, 1);

		await generateAt(service, new Date(2026, 10, 16));
		const s2 = latest(store);

		const row = installmentRows(store)[1];
		expect(row.installmentNumber).toBe(6);
		// French balance after 1/6: 1,200,000 − (214,231 − 24,000)
		expect(row.amount.toNumber()).toBe(1009769);
		expect(row.installmentInterest?.toNumber()).toBe(0);
		expect(row.installmentIva?.toNumber()).toBe(0);
		// No MSCI interest or IVA added to the debt at this cut
		expect(store.accountBalance.toNumber()).toBe(1009769);
		expect(s2.balance.toNumber()).toBe(1009769);
		expect(s2.noInterestPayment.toNumber()).toBe(1009769);
		expect(plan).toMatchObject({ status: "PAID_OFF", currentMonth: 6, paidOffAt: s2.periodEnd });
	});

	it("LEGACY_FLAT MSCI: bills the linear remaining principal without the flat interest", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(6000, new Date(2026, 9, 5), null, "Phone");
		const plan = store.addPlan(purchase.id, {
			type: "MSCI",
			amortization: "LEGACY_FLAT",
			totalMonths: 12,
			monthlyAmount: new Decimal(560),
			interestRate: new Decimal("0.12"),
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));
		const s1 = latest(store);
		store.addPayment(560, new Date(2026, 9, 20));
		s1.paidAmount = new Decimal(560);
		plan.payoffRequestedAt = new Date(2026, 10, 1);

		await generateAt(service, new Date(2026, 10, 16));
		const s2 = latest(store);

		const row = installmentRows(store)[1];
		expect(row.amount.toFixed(2)).toBe("5500.00");
		// Stored as 0 so the backfill and the detail never re-split it as a flat mensualidad
		expect(row.installmentInterest?.toFixed(2)).toBe("0.00");
		expect(store.accountBalance.toFixed(2)).toBe("5500.00");
		expect(s2.balance.toFixed(2)).toBe("5500.00");
		expect(s2.noInterestPayment.toFixed(2)).toBe("5500.00");
		expect(plan.status).toBe("PAID_OFF");
	});

	it("does not bill a request placed after a cut at that cut during catch-up", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(12000, new Date(2026, 9, 5), null, "Laptop");
		const plan = store.addPlan(purchase.id, {
			type: "MSI",
			totalMonths: 12,
			monthlyAmount: new Decimal(1000),
			interestRate: null,
		});
		const { service } = await buildHarness(store);
		await generateAt(service, new Date(2026, 9, 16));
		plan.payoffRequestedAt = new Date(2026, 10, 20); // after the Nov 15 cut

		// Catches up the Nov 15 and Dec 15 cuts in one run
		await generateAt(service, new Date(2026, 11, 16));

		expect(
			installmentRows(store).map((r) => [r.installmentNumber, r.amount.toFixed(2), r.description]),
		).toEqual([
			[1, "1000.00", "Laptop (1/12)"],
			[2, "1000.00", "Laptop (2/12)"],
			[12, "10000.00", "Laptop (12/12, payoff)"],
		]);
		expect(plan).toMatchObject({ status: "PAID_OFF", currentMonth: 12 });
	});

	it("skips a plan settled by an automatic payoff and bills the request if it is reopened", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(3000, new Date(2026, 9, 5), null, "Laptop");
		const plan = store.addPlan(purchase.id, {
			type: "MSI",
			totalMonths: 3,
			monthlyAmount: new Decimal(1000),
			interestRate: null,
		});
		const { service } = await buildHarness(store);
		await generateAt(service, new Date(2026, 9, 16));
		plan.payoffRequestedAt = new Date(2026, 9, 18);
		// A payment clears the card: payOffInstallmentPlans marks the plan PAID_OFF
		const payment = store.addPayment(3000, new Date(2026, 9, 20));
		plan.status = "PAID_OFF";

		await generateAt(service, new Date(2026, 10, 16));
		expect(installmentRows(store)).toHaveLength(1);

		// Undoing that payment reopens the plan; reassignPaidOffPlans keeps payoffRequestedAt
		store.transactions = store.transactions.filter((t) => t.id !== payment.id);
		store.accountBalance = store.accountBalance.add(3000);
		plan.status = "ACTIVE";

		await generateAt(service, new Date(2026, 11, 16));
		const last = installmentRows(store).at(-1);
		expect(last?.description).toBe("Laptop (3/3, payoff)");
		expect(last?.amount.toFixed(2)).toBe("2000.00");
		expect(plan).toMatchObject({ status: "PAID_OFF", currentMonth: 3 });
	});
});

describe("Plan reopened after an automatic payoff catches up (integration)", () => {
	const msi = { type: "MSI" as const, monthlyAmount: new Decimal(1000), interestRate: null };
	const french = {
		type: "MSCI" as const,
		amortization: "FRENCH" as const,
		monthlyAmount: new Decimal("2142.31"),
		interestRate: new Decimal("0.24"),
	};

	/**
	 * Purchase on Oct 5 billed 1/6 at the Oct 15 cut. With `payOff`, a payment clears the
	 * card on Oct 20 (plan PAID_OFF), the Nov 15 and Dec 15 cuts pass, and the payment is
	 * undone on Dec 20: what reassignPaidOffPlans leaves behind (2 cuts skipped). Then the
	 * Jan 15 – Apr 15 cuts are generated.
	 */
	async function lifecycle(
		terms: typeof msi | typeof french,
		amount: number,
		payOff: boolean,
	): Promise<{ store: FakeStore; plan: FakePlan; cuts: FakeStatement[] }> {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(amount, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, { ...terms, totalMonths: 6 });
		const { service } = await buildHarness(store);
		await generateAt(service, new Date(2026, 9, 16));

		if (payOff) {
			const debt = store.accountBalance.toNumber();
			const payment = store.addPayment(debt, new Date(2026, 9, 20));
			Object.assign(plan, { status: "PAID_OFF", paidOffAt: payment.date });
			await generateAt(service, new Date(2026, 10, 16));
			await generateAt(service, new Date(2026, 11, 16));
			expect(installmentRows(store)).toHaveLength(1);
			store.transactions = store.transactions.filter((t) => t.id !== payment.id);
			store.accountBalance = store.accountBalance.add(debt);
			Object.assign(plan, { status: "ACTIVE", paidOffAt: null, missedInstallments: 2 });
		}

		for (const month of [0, 1, 2, 3]) {
			await generateAt(service, new Date(2027, month, 16));
		}
		return { store, plan, cuts: store.statements };
	}

	const rowsOf = (store: FakeStore) =>
		installmentRows(store).map((r) => ({
			number: r.installmentNumber,
			description: r.description,
			amount: r.amount.toFixed(2),
			interest: r.installmentInterest?.toFixed(2) ?? null,
			iva: r.installmentIva?.toFixed(2) ?? null,
		}));

	it("MSI: the next cut bills the 2 missed installments plus its own; the plan ends on schedule", async () => {
		const { store, plan, cuts } = await lifecycle(msi, 6000, true);

		const jan = cuts.find((c) => c.periodEnd.getMonth() === 0);
		const janRows = installmentRows(store).filter((r) => r.statementId === jan?.id);
		expect(janRows.map((r) => [r.installmentNumber, r.amount.toFixed(2), r.description])).toEqual([
			[2, "1000.00", "TV (2/6)"],
			[3, "1000.00", "TV (3/6)"],
			[4, "1000.00", "TV (4/6)"],
		]);
		// PNGI = 1,000 unpaid 1/6 (revolving again) + the 3 installments billed now
		expect(jan?.noInterestPayment.toFixed(2)).toBe("4000.00");
		// The original last cut (Mar 15) bills 6/6; nothing is billed afterwards
		const last = installmentRows(store).at(-1);
		expect(last?.description).toBe("TV (6/6)");
		expect(cuts.find((c) => c.id === last?.statementId)?.periodEnd.getMonth()).toBe(2);
		expect(plan).toMatchObject({ status: "COMPLETED", currentMonth: 6, missedInstallments: 0 });
	});

	it("FRENCH MSCI: bills the same rows (number, interest, IVA) as a plan never paid off", async () => {
		const reopened = await lifecycle(french, 12000, true);
		const control = await lifecycle(french, 12000, false);

		expect(rowsOf(reopened.store)).toEqual(rowsOf(control.store));
		const jan = reopened.cuts.find((c) => c.periodEnd.getMonth() === 0);
		const janRows = installmentRows(reopened.store).filter((r) => r.statementId === jan?.id);
		expect(janRows.map((r) => r.installmentNumber)).toEqual([2, 3, 4]);
		// Each row adds its own interest + IVA to the debt
		const added = janRows.reduce(
			(sum, r) => sum.add(r.installmentInterest ?? 0).add(r.installmentIva ?? 0),
			new Decimal(0),
		);
		expect(added.gt(0)).toBe(true);
		expect(reopened.plan).toMatchObject({ status: "COMPLETED", currentMonth: 6 });
		// Ends at the same cut as the uninterrupted plan (Mar 15)
		const lastOf = ({ store, cuts }: { store: FakeStore; cuts: FakeStatement[] }) =>
			cuts.find((c) => c.id === installmentRows(store).at(-1)?.statementId)?.periodEnd.getTime();
		expect(lastOf(reopened)).toBe(lastOf(control));
	});

	it("never bills past totalMonths: an oversized catch-up stops at the last installment", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(6000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, { ...msi, totalMonths: 6 });
		Object.assign(plan, { currentMonth: 1, missedInstallments: 10 });
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		expect(installmentRows(store).map((r) => r.installmentNumber)).toEqual([2, 3, 4, 5, 6]);
		expect(plan).toMatchObject({ status: "COMPLETED", currentMonth: 6, missedInstallments: 0 });
	});

	it("a due payoff request settles the missed installments in its single final row", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(6000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, { ...msi, totalMonths: 6 });
		Object.assign(plan, {
			currentMonth: 1,
			missedInstallments: 2,
			payoffRequestedAt: new Date(2026, 9, 10),
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		expect(installmentRows(store).map((r) => [r.description, r.amount.toFixed(2)])).toEqual([
			["TV (6/6, payoff)", "5000.00"],
		]);
		expect(plan).toMatchObject({ status: "PAID_OFF", currentMonth: 6, missedInstallments: 0 });
	});
});

describe("Plans billed by their status at the cut (integration)", () => {
	const french = {
		type: "MSCI" as const,
		amortization: "FRENCH" as const,
		monthlyAmount: new Decimal("2142.31"),
		interestRate: new Decimal("0.24"),
	};
	const NOV_6 = new Date(2026, 10, 6);

	/** Closes the plan on Nov 6 (after the Nov 4 due date of the Oct 15 cut). */
	const closers = {
		/** What payOffInstallmentPlans leaves after a payment that clears the card. */
		PAID_OFF: (store: FakeStore, plan: FakePlan) => {
			const payment = store.addPayment(20000, NOV_6);
			Object.assign(plan, {
				status: "PAID_OFF",
				paidOffAt: NOV_6,
				paidOffByTransactionId: payment.id,
			});
		},
		/** What recordRefund leaves after a full refund. */
		CANCELLED: (store: FakeStore, plan: FakePlan) => {
			store.addMovement("INCOME", CARD_ACCOUNT_ID, null, 12000, NOV_6, -12000);
			Object.assign(plan, { status: "CANCELLED", cancelledAt: NOV_6 });
		},
	};

	/**
	 * FRENCH MSCI purchase of 12,000 in 6 on Oct 5 plus 1,000 of revolving debt on Oct 6;
	 * the Oct 15 PNGI is not paid on time, so the Nov 15 cut charges ADB interest. The
	 * plan is closed on Nov 6. `late`: both cuts are generated on Nov 16, after the plan
	 * was closed; otherwise the Oct 15 cut is generated on Oct 16, while it was ACTIVE.
	 */
	async function run(close: (store: FakeStore, plan: FakePlan) => void, late: boolean) {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(12000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, { ...french, totalMonths: 6 });
		store.addExpense(1000, new Date(2026, 9, 6));
		const { service } = await buildHarness(store);
		// Sep 15 cut, so the next run catches up from there
		await generateAt(service, new Date(2026, 9, 1));
		if (!late) {
			await generateAt(service, new Date(2026, 9, 16));
		}
		close(store, plan);
		store.addExpense(500, new Date(2026, 10, 10));
		await generateAt(service, new Date(2026, 10, 16));
		return { store, plan };
	}

	const outcome = ({ store, plan }: { store: FakeStore; plan: FakePlan }) => ({
		statements: store.statements.map((s) =>
			[s.periodEnd.getTime(), s.balance, s.minPayment, s.noInterestPayment, s.interestAmount].map(
				String,
			),
		),
		rows: installmentRows(store).map((r) =>
			[
				r.installmentNumber,
				r.amount,
				r.installmentInterest,
				r.installmentIva,
				store.statements.findIndex((s) => s.id === r.statementId),
			].map(String),
		),
		balance: store.accountBalance.toFixed(2),
		plan: { status: plan.status, currentMonth: plan.currentMonth },
	});

	it.each(["PAID_OFF", "CANCELLED"] as const)(
		"a plan %s after the cut bills that cut exactly like an ACTIVE one",
		async (status) => {
			const late = await run(closers[status], true);
			const onTime = await run(closers[status], false);

			expect(outcome(late)).toEqual(outcome(onTime));
			// Billed 1/6 at Oct 15 and nothing at Nov 15; the status is kept
			expect(installmentRows(late.store).map((r) => r.installmentNumber)).toEqual([1]);
			expect(late.plan).toMatchObject({ status, currentMonth: 1 });
			// The Nov 15 interest depends on the principal released on Nov 6: the one left
			// after billing 1/6, not the whole purchase
			expect(late.store.statements[2].interestAmount.gt(0)).toBe(true);
		},
	);

	it.each([
		["paidOffAt is null (legacy row)", null],
		["paidOffAt is on or before the cut", new Date(2026, 9, 10)],
	])("does not bill a PAID_OFF plan whose %s", async (_label, paidOffAt) => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(12000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, { ...french, totalMonths: 6 });
		Object.assign(plan, { status: "PAID_OFF", paidOffAt });
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		expect(installmentRows(store)).toHaveLength(0);
		expect(plan).toMatchObject({ status: "PAID_OFF", currentMonth: 0, paidOffAt });
	});

	it("does not bill a CANCELLED plan without cancelledAt (legacy row)", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(12000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, { ...french, totalMonths: 6 });
		Object.assign(plan, { status: "CANCELLED", cancelledAt: null });
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		expect(installmentRows(store)).toHaveLength(0);
	});

	it("a due payoff request of a plan paid off after the cut closes it at the cut, like on time", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(6000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, {
			type: "MSI",
			totalMonths: 6,
			monthlyAmount: new Decimal(1000),
			interestRate: null,
		});
		Object.assign(plan, {
			payoffRequestedAt: new Date(2026, 9, 10),
			status: "PAID_OFF",
			paidOffAt: new Date(2026, 9, 20),
			paidOffByTransactionId: "tx-payment",
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		expect(installmentRows(store).map((r) => r.description)).toEqual(["TV (6/6, payoff)"]);
		// On time the cut closes it as PAID_OFF at periodEnd with no payment stamp, so
		// undoing the later payment does not reopen it
		expect(plan).toMatchObject({
			status: "PAID_OFF",
			currentMonth: 6,
			paidOffAt: store.statements[0].periodEnd,
			paidOffByTransactionId: null,
		});
	});
});

describe("Last installment billed at a cut generated after the plan closed (integration)", () => {
	const msi = { type: "MSI" as const, monthlyAmount: new Decimal(1000), interestRate: null };
	const french = {
		type: "MSCI" as const,
		amortization: "FRENCH" as const,
		monthlyAmount: new Decimal("2142.31"),
		interestRate: new Decimal("0.24"),
	};

	/**
	 * What TransactionsService does when the closing payment or refund is deleted: only
	 * a plan still PAID_OFF (reassignPaidOffPlans) or CANCELLED (reopenRefundedPlan) and
	 * with installments left reopens.
	 */
	function undoClose(plan: FakePlan): void {
		if (
			(plan.status === "PAID_OFF" || plan.status === "CANCELLED") &&
			plan.currentMonth < plan.totalMonths
		) {
			Object.assign(plan, {
				status: "ACTIVE",
				paidOffAt: null,
				paidOffByTransactionId: null,
				cancelledAt: null,
			});
		}
	}

	/**
	 * Purchase on Oct 5 in 6, billed on time at the Oct 15 – Feb 15 cuts (5/6). The plan
	 * is closed on Mar 20, after the Mar 15 cut but before it is generated (on Mar 21).
	 * Then the closing movement is deleted and the Apr 15 cut is generated.
	 */
	async function lateLastCut(
		terms: typeof msi | typeof french,
		amount: number,
		closedBy: "PAID_OFF" | "CANCELLED",
	) {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(amount, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, { ...terms, totalMonths: 6 });
		const { service } = await buildHarness(store);
		for (const [year, month] of [
			[2026, 9],
			[2026, 10],
			[2026, 11],
			[2027, 0],
			[2027, 1],
		]) {
			await generateAt(service, new Date(year, month, 16));
		}
		expect(plan.currentMonth).toBe(5);

		const MAR_20 = new Date(2027, 2, 20);
		const debt = store.accountBalance.toNumber();
		const closing =
			closedBy === "PAID_OFF"
				? store.addPayment(debt, MAR_20)
				: store.addMovement("INCOME", CARD_ACCOUNT_ID, null, debt, MAR_20, -debt);
		Object.assign(
			plan,
			closedBy === "PAID_OFF"
				? { status: "PAID_OFF", paidOffAt: MAR_20, paidOffByTransactionId: closing.id }
				: { status: "CANCELLED", cancelledAt: MAR_20 },
		);
		await generateAt(service, new Date(2027, 2, 21));
		const marRows = installmentRows(store).filter((r) => r.statementId === latest(store).id);
		const afterMarch = { ...plan };

		store.transactions = store.transactions.filter((t) => t.id !== closing.id);
		store.accountBalance = store.accountBalance.add(debt);
		undoClose(plan);
		const rowsBefore = installmentRows(store).length;
		await generateAt(service, new Date(2027, 3, 16));
		return { store, plan, marRows, afterMarch, rowsBefore };
	}

	it.each([
		["MSI", msi, 6000, "PAID_OFF"],
		["FRENCH MSCI", french, 12000, "PAID_OFF"],
		["MSI", msi, 6000, "CANCELLED"],
	] as const)(
		"%s %s after the cut: the late cut bills 6/6 and completes the plan for good",
		async (_label, terms, amount, closedBy) => {
			const { store, plan, marRows, afterMarch, rowsBefore } = await lateLastCut(
				terms,
				amount,
				closedBy,
			);

			expect(marRows.map((r) => r.description)).toEqual(["TV (6/6)"]);
			expect(afterMarch).toMatchObject({ status: "COMPLETED", currentMonth: 6 });
			// Deleting the closing movement does not reopen it; the next cut bills nothing
			expect(plan).toMatchObject({ status: "COMPLETED", currentMonth: 6 });
			expect(installmentRows(store)).toHaveLength(rowsBefore);
			expect(installmentRows(store).map((r) => r.installmentNumber)).toEqual([1, 2, 3, 4, 5, 6]);
		},
	);

	it("a plan already at its last installment bills nothing and completes", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(6000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, { ...msi, totalMonths: 6 });
		Object.assign(plan, {
			currentMonth: 6,
			missedInstallments: 2,
			payoffRequestedAt: new Date(2026, 9, 10),
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		expect(installmentRows(store)).toHaveLength(0);
		expect(plan).toMatchObject({ status: "COMPLETED", currentMonth: 6 });
	});

	it("a reopened plan paid off by a payment dated after the cut still bills its catch-up", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(6000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(purchase.id, { ...msi, totalMonths: 6 });
		const { service } = await buildHarness(store);
		await generateAt(service, new Date(2026, 9, 16));
		// Paid off on Oct 20, the Nov 15 and Dec 15 cuts skip it, the payment is undone:
		// reopened with 2 installments to catch up on
		const debt = store.accountBalance.toNumber();
		const first = store.addPayment(debt, new Date(2026, 9, 20));
		Object.assign(plan, { status: "PAID_OFF", paidOffAt: first.date });
		await generateAt(service, new Date(2026, 10, 16));
		await generateAt(service, new Date(2026, 11, 16));
		store.transactions = store.transactions.filter((t) => t.id !== first.id);
		store.accountBalance = store.accountBalance.add(debt);
		Object.assign(plan, { status: "ACTIVE", paidOffAt: null, missedInstallments: 2 });
		expect(installmentRows(store)).toHaveLength(1);

		// Paid off on Jan 20, before the Jan 15 cut is generated: what
		// payOffInstallmentPlans leaves (missedInstallments untouched)
		const JAN_20 = new Date(2027, 0, 20);
		const payment = store.addPayment(store.accountBalance.toNumber(), JAN_20);
		Object.assign(plan, {
			status: "PAID_OFF",
			paidOffAt: JAN_20,
			paidOffByTransactionId: payment.id,
		});
		await generateAt(service, new Date(2027, 0, 21));

		const janRows = installmentRows(store).filter((r) => r.statementId === latest(store).id);
		expect(janRows.map((r) => r.description)).toEqual(["TV (2/6)", "TV (3/6)", "TV (4/6)"]);
		expect(plan).toMatchObject({ status: "PAID_OFF", currentMonth: 4, missedInstallments: 0 });
	});
});

describe("Plan cancelled by a full refund (integration)", () => {
	/** What InstallmentPlansService.recordRefund leaves behind for a full refund. */
	function refundInFull(store: FakeStore, plan: FakePlan, amount: number, date: Date): void {
		store.addMovement("INCOME", CARD_ACCOUNT_ID, null, amount, date, -amount);
		// updatedAt moves on later writes: the release must follow cancelledAt
		Object.assign(plan, {
			status: "CANCELLED",
			cancelledAt: date,
			updatedAt: new Date(2026, 10, 30),
		});
	}

	it("MSI: bills nothing at the next cut and releases the unbilled principal on the refund day", async () => {
		const store = new FakeStore(new Decimal(0));
		const laptop = store.addExpense(1200000, new Date(2026, 9, 5), null, "Laptop");
		const plan = store.addPlan(laptop.id, {
			type: "MSI",
			totalMonths: 12,
			monthlyAmount: new Decimal(100000),
			interestRate: null,
		});
		store.addExpense(100000, new Date(2026, 9, 6));
		const { service } = await buildHarness(store);
		await generateAt(service, new Date(2026, 9, 16));
		expect(latest(store).noInterestPayment.toNumber()).toBe(200000);
		// Short on-time payment: the next period charges ADB interest
		store.addPayment(50000, new Date(2026, 9, 20));

		// After the Nov 4 due date: a refund on time would count as an abono and cover the PNGI
		refundInFull(store, plan, 1200000, new Date(2026, 10, 6));
		await generateAt(service, new Date(2026, 10, 16));
		const s2 = latest(store);

		// Only installment 1/12 was ever billed
		expect(installmentRows(store)).toHaveLength(1);
		expect(plan).toMatchObject({ status: "CANCELLED", currentMonth: 1 });
		// ADB walk without financed principal: 200,000 (Oct 16-19), 150,000 after the payment
		// (Oct 20 - Nov 5), then the refund (−1,200,000) and the release of the 1,100,000 still
		// unbilled on the same day leave 50,000 (Nov 6-15): 3,850,000 × 0.001 = 3,850 + IVA
		expect(s2.interestAmount.toNumber()).toBe(4466);
		// Revolving drops by the principal already billed: 150,000 − 100,000 = 50,000
		expect(s2.noInterestPayment.toNumber()).toBe(54466);
		expect(s2.balance.toNumber()).toBe(54466);
	});

	it("FRENCH MSCI: no more interest or IVA; the paid installment principal becomes saldo a favor", async () => {
		const store = new FakeStore(new Decimal(0));
		// Cents: 1,200,000 at 24% over 6, French payment 214,231
		const tv = store.addExpense(1200000, new Date(2026, 9, 5), null, "TV");
		const plan = store.addPlan(tv.id, {
			type: "MSCI",
			amortization: "FRENCH",
			totalMonths: 6,
			monthlyAmount: new Decimal(214231),
			interestRate: new Decimal("0.24"),
		});
		const { service } = await buildHarness(store);
		await generateAt(service, new Date(2026, 9, 16));
		store.addPayment(218071, new Date(2026, 9, 20));

		refundInFull(store, plan, 1200000, new Date(2026, 10, 1));
		await generateAt(service, new Date(2026, 10, 16));
		const s2 = latest(store);

		expect(installmentRows(store)).toHaveLength(1);
		// 1,227,840 billed at the first cut − 218,071 paid − 1,200,000 refunded: the
		// installment principal paid (214,231 − 24,000) is now in favor; billed interest stays
		expect(store.accountBalance.toNumber()).toBe(-190231);
		expect(s2.balance.toNumber()).toBe(-190231);
		expect(s2.interestAmount.toFixed(2)).toBe("0.00");
		expect(s2.noInterestPayment.toFixed(2)).toBe("0.00");
	});
});

// ─── Interest timing, financed principal, catch-up cap, cancelled statements ───

function pushStatement(
	store: FakeStore,
	periodStart: Date,
	periodEnd: Date,
	noInterestPayment: number,
	isActive = true,
): void {
	store.statements.push({
		id: store.nextId("stmt"),
		creditCardId: CARD_ID,
		periodStart,
		periodEnd,
		balance: new Decimal(noInterestPayment),
		minPayment: new Decimal(0),
		noInterestPayment: new Decimal(noInterestPayment),
		interestAmount: new Decimal(0),
		paymentDueDate: null,
		paidAmount: new Decimal(0),
		isPaid: false,
		isGenerated: true,
		isActive,
	});
}

describe("Interest trigger: on-time pagos y abonos (integration)", () => {
	// Statement 1: Sep 16 – Oct 15, PNGI 300,000, due Wed Nov 4 (amounts in cents)
	async function afterFirstStatement() {
		const store = new FakeStore(new Decimal(0));
		store.addExpense(300000, new Date(2026, 9, 5));
		const { service } = await buildHarness(store);
		await generateAt(service, new Date(2026, 9, 16));
		return { store, service };
	}

	it("charges interest when the full payment lands one day after the due date", async () => {
		const { store, service } = await afterFirstStatement();
		store.addPayment(300000, new Date(2026, 10, 5)); // Nov 5
		// paidAmount includes late payments and must not cancel the interest
		store.statements[0].paidAmount = new Decimal(300000);

		await generateAt(service, new Date(2026, 10, 16));

		// 20 days × 300,000 (Oct 16 – Nov 4) / 31 × 0.001 × 31 = 6,000 + IVA
		expect(latest(store).interestAmount.toNumber()).toBe(6960);
	});

	it("charges interest when the on-time payment is partial", async () => {
		const { store, service } = await afterFirstStatement();
		store.addPayment(200000, new Date(2026, 9, 25));

		await generateAt(service, new Date(2026, 10, 16));

		// (9 × 300,000 + 22 × 100,000) × 0.001 = 4,900 + IVA
		expect(latest(store).interestAmount.toNumber()).toBe(5684);
	});

	it("counts a refund on the due date toward the payment", async () => {
		const { store, service } = await afterFirstStatement();
		store.addPayment(250000, new Date(2026, 9, 25));
		store.addMovement("INCOME", CARD_ACCOUNT_ID, null, 50000, new Date(2026, 10, 4, 18), -50000);

		await generateAt(service, new Date(2026, 10, 16));

		expect(latest(store).interestAmount.toNumber()).toBe(0);
	});

	it("charges no interest in a 3-period catch-up when every PNGI was paid on time", async () => {
		const store = new FakeStore(new Decimal(0));
		pushStatement(store, new Date(2026, 5, 16), new Date(2026, 6, 15, 23, 59, 59, 999), 0);
		store.addExpense(120000, new Date(2026, 7, 1));
		store.addPayment(120000, new Date(2026, 7, 20)); // p1 due Sep 4
		store.addExpense(80000, new Date(2026, 8, 1));
		store.addPayment(80000, new Date(2026, 8, 20)); // p2 due Oct 5
		store.addExpense(50000, new Date(2026, 9, 1));
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 20));

		const generated = store.statements.slice(1);
		expect(generated.map((s) => s.balance.toNumber())).toEqual([120000, 80000, 50000]);
		expect(generated.map((s) => s.interestAmount.toNumber())).toEqual([0, 0, 0]);
	});
});

describe("Partial PNGI interest mode UNPAID_PORTION (integration)", () => {
	const UNPAID_PORTION = { partialPngiInterestMode: "UNPAID_PORTION" as const };
	const harness = (store: FakeStore, mode?: "WHOLE_BALANCE" | "UNPAID_PORTION", rate = "0.36") =>
		buildHarness(
			store,
			15,
			rate,
			2000000,
			"12",
			PROCESS_TZ,
			mode ? { partialPngiInterestMode: mode } : {},
		);

	// Statement 1: Sep 16 – Oct 15, PNGI 300,000, due Wed Nov 4 (amounts in cents)
	async function afterFirstStatement(mode?: "WHOLE_BALANCE" | "UNPAID_PORTION") {
		const store = new FakeStore(new Decimal(0));
		store.addExpense(300000, new Date(2026, 9, 5));
		const { service } = await harness(store, mode);
		await generateAt(service, new Date(2026, 9, 16));
		return { store, service };
	}

	it("counts the on-time partial payment from day 0 (PNGI 3500, 1000 paid, 400 purchase)", async () => {
		const store = new FakeStore(new Decimal(0));
		store.addExpense(100000, new Date(2026, 8, 20));
		store.addExpense(200000, new Date(2026, 9, 1));
		store.addExpense(50000, new Date(2026, 9, 10));
		store.addExpense(40000, new Date(2026, 9, 16)); // period 2 purchase
		const { service } = await buildHarness(
			store,
			15,
			"0.36",
			2000000,
			"12",
			PROCESS_TZ,
			UNPAID_PORTION,
		);
		await generateAt(service, new Date(2026, 9, 16));
		store.addPayment(100000, new Date(2026, 9, 25));

		await generateAt(service, new Date(2026, 10, 16));

		const s2 = latest(store);
		// 31 days × (350,000 - 100,000 + 40,000) = 8,990,000 × 0.001 = 8,990 + IVA = 10,428.4
		// (WHOLE_BALANCE: 11,472)
		expect(s2.interestAmount.toNumber()).toBe(10428);
		expect(s2.balance.toNumber()).toBe(300428);
		expect(s2.noInterestPayment.toNumber()).toBe(300428);
	});

	it("accrues only on the unpaid 1000 when 2000 of a 3000 PNGI is paid on time", async () => {
		const { store, service } = await afterFirstStatement("UNPAID_PORTION");
		store.addPayment(200000, new Date(2026, 9, 25));

		await generateAt(service, new Date(2026, 10, 16));

		// 31 × 100,000 × 0.001 = 3,100 + IVA (WHOLE_BALANCE: 5,684)
		expect(latest(store).interestAmount.toNumber()).toBe(3596);
	});

	it("equals WHOLE_BALANCE when nothing is paid on time", async () => {
		const results: number[] = [];
		for (const mode of ["WHOLE_BALANCE", "UNPAID_PORTION"] as const) {
			const { store, service } = await afterFirstStatement(mode);
			store.addPayment(300000, new Date(2026, 10, 5)); // one day after the due date
			await generateAt(service, new Date(2026, 10, 16));
			results.push(latest(store).interestAmount.toNumber());
		}
		expect(results).toEqual([6960, 6960]);
	});

	it("charges no interest when the full PNGI is paid on time", async () => {
		const { store, service } = await afterFirstStatement("UNPAID_PORTION");
		store.addPayment(300000, new Date(2026, 9, 25));

		await generateAt(service, new Date(2026, 10, 16));

		expect(latest(store).interestAmount.toNumber()).toBe(0);
	});

	// Period Sep 16 – Oct 15 (30 days) after a seeded statement due Mon Oct 5
	const seedStart = new Date(2026, 7, 16);
	const seedEnd = new Date(2026, 8, 15, 23, 59, 59, 999);

	it("still accrues interest on a cash advance of the period from its own day", async () => {
		const store = new FakeStore(new Decimal(100000));
		store.seedUnpaidStatement(seedStart, seedEnd, 100000);
		store.addPayment(40000, new Date(2026, 8, 18, 12)); // on time, short of the PNGI
		store.addMovement(
			"TRANSFER",
			CARD_ACCOUNT_ID,
			DEBIT_ACCOUNT_ID,
			200000,
			new Date(2026, 8, 20, 12),
			200000,
		);
		const { service } = await harness(store, "UNPAID_PORTION", "0.60");

		await generateAt(service, new Date(2026, 9, 16));

		// (4 × 60,000 + 26 × 260,000) / 30 × 0.60 / 360 × 30 = 11,666.67 + IVA = 13,533.33
		// (WHOLE_BALANCE: 2 × 100,000 + 2 × 60,000 + 26 × 260,000 → 13,688)
		expect(latest(store).interestAmount.toNumber()).toBe(13533);
	});

	it("shifts on-time credits only up to the opening revolving balance", async () => {
		const store = new FakeStore(new Decimal(100000));
		// PNGI above the opening debt (e.g. it also held mensualidades): 150,000 does not cover it
		store.seedUnpaidStatement(seedStart, seedEnd, 500000);
		store.addExpense(300000, new Date(2026, 8, 16));
		store.addPayment(150000, new Date(2026, 8, 25));
		const { service } = await harness(store, "UNPAID_PORTION");

		await generateAt(service, new Date(2026, 9, 16));

		// 100,000 moves to day 0, the other 50,000 stays on Sep 25:
		// (9 × 300,000 + 21 × 250,000) × 0.001 = 7,950 + IVA = 9,222
		// (no cap: 30 × 250,000 → 8,700; WHOLE_BALANCE: 9 × 400,000 + 21 × 250,000 → 10,266)
		expect(latest(store).interestAmount.toNumber()).toBe(9222);
	});

	/**
	 * Statement 1 (Sep 16 – Oct 15): MSI plan 120,000 / 12 (1/12 billed) + 500,000 revolving,
	 * PNGI 510,000 due Wed Nov 4 (amounts in cents). Then a full refund of the plan on
	 * Oct 25 (on time), as InstallmentPlansService.recordRefund leaves it.
	 */
	async function refundedPlanPeriod(mode: "WHOLE_BALANCE" | "UNPAID_PORTION", payment = 0) {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(120000, new Date(2026, 9, 5), null, "Headphones");
		const plan = store.addPlan(purchase.id, {
			type: "MSI",
			totalMonths: 12,
			monthlyAmount: new Decimal(10000),
			interestRate: null,
		});
		store.addExpense(500000, new Date(2026, 9, 6));
		const { service } = await harness(store, mode);
		await generateAt(service, new Date(2026, 9, 16));
		expect(latest(store).noInterestPayment.toNumber()).toBe(510000);

		const refundDate = new Date(2026, 9, 25);
		const refund = store.addMovement("INCOME", CARD_ACCOUNT_ID, null, 120000, refundDate, -120000);
		refund.refundedPlanId = plan.id;
		Object.assign(plan, { status: "CANCELLED", cancelledAt: refundDate });
		if (payment > 0) {
			store.addPayment(payment, refundDate);
		}
		await generateAt(service, new Date(2026, 10, 16));
		return latest(store).interestAmount.toNumber();
	}

	it("keeps an on-time plan refund on its date, like WHOLE_BALANCE", async () => {
		// The refund (−120,000) and the release of the 110,000 still financed both land on Oct 25:
		// (9 × 510,000 + 22 × 500,000) × 0.001 = 15,590 + IVA = 18,084.4 in both modes
		// (shifting the refund alone: 9 × 390,000 + 22 × 500,000 → 16,832)
		expect(await refundedPlanPeriod("WHOLE_BALANCE")).toBe(18084);
		expect(await refundedPlanPeriod("UNPAID_PORTION")).toBe(18084);
	});

	it("still shifts a payment made on time alongside a plan refund", async () => {
		// WHOLE_BALANCE: (9 × 510,000 + 22 × 400,000) × 0.001 = 13,390 + IVA = 15,532.4
		// UNPAID_PORTION: only the 100,000 payment moves to day 0:
		// (9 × 410,000 + 22 × 400,000) × 0.001 = 12,490 + IVA = 14,488.4
		expect(await refundedPlanPeriod("WHOLE_BALANCE", 100000)).toBe(15532);
		expect(await refundedPlanPeriod("UNPAID_PORTION", 100000)).toBe(14488);
	});

	it("does not shift on-time credits dated after the cut when the due day falls after it", async () => {
		// Statement 1: Sep 16 – Oct 15, PNGI 300,000, due Thu Nov 19 (35 days), after the Nov 15 cut
		const store = new FakeStore(new Decimal(0));
		store.addExpense(300000, new Date(2026, 9, 5));
		const { service } = await buildHarness(store, 15, "0.36", 2000000, "12", PROCESS_TZ, {
			...UNPAID_PORTION,
			paymentDueDays: 35,
		});
		await generateAt(service, new Date(2026, 9, 16));
		store.addPayment(100000, new Date(2026, 9, 25)); // on time, inside the period
		store.addPayment(100000, new Date(2026, 10, 18)); // on time, after the next cut

		await generateAt(service, new Date(2026, 10, 20));

		const s2 = latest(store);
		expect(s2.periodEnd.getTime()).toBeLessThan(new Date(2026, 10, 18).getTime());
		// 200,000 on time < 300,000 fires the trigger; only the Oct 25 payment moves to day 0:
		// 31 × 200,000 × 0.001 = 6,200 + IVA = 7,192 (shifting both: 31 × 100,000 → 3,596;
		// WHOLE_BALANCE: 9 × 300,000 + 22 × 200,000 → 8,236)
		expect(s2.interestAmount.toNumber()).toBe(7192);
	});
});

describe("Average daily balance excludes financed principal (integration)", () => {
	it("charges interest only on the revolving part when an MSI purchase is in the period", async () => {
		const store = new FakeStore(new Decimal(100000));
		// Previous PNGI 100,000 was never paid → interest applies to Sep 16 – Oct 15
		store.seedUnpaidStatement(
			new Date(2026, 7, 16),
			new Date(2026, 8, 15, 23, 59, 59, 999),
			100000,
		);
		const purchase = store.addExpense(300000, new Date(2026, 8, 25));
		store.addPlan(purchase.id, {
			type: "MSI",
			totalMonths: 3,
			monthlyAmount: new Decimal(100000),
			interestRate: null,
		});
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 16));

		const s = latest(store);
		// ADB = 100,000 every day (the MSI principal is financed) → 3,000 + IVA
		expect(s.interestAmount.toNumber()).toBe(3480);
		expect(s.balance.toNumber()).toBe(403480);
		// PNGI = 400,000 - 300,000 financed + 100,000 mensualidad + 3,480
		expect(s.noInterestPayment.toNumber()).toBe(203480);
	});
});

describe("Catch-up limits and cancelled statements (integration)", () => {
	it("generates only the most recent periods when the catch-up cap is exceeded", async () => {
		const store = new FakeStore(new Decimal(0));
		pushStatement(store, new Date(2025, 11, 16), new Date(2026, 0, 15, 23, 59, 59, 999), 0);
		const old = store.addExpense(1000, new Date(2026, 2, 1)); // in a skipped period
		store.addExpense(500, new Date(2026, 8, 1));
		const { service } = await buildHarness(store, 15, "0.36", 20000, "3");

		await generateAt(service, new Date(2026, 9, 20)); // 9 periods missed

		const generated = store.statements.slice(1);
		expect(generated.map((s) => s.periodStart)).toEqual([
			new Date(2026, 6, 16),
			new Date(2026, 7, 16),
			new Date(2026, 8, 16),
		]);
		// Rolled back from the current balance: skipped debt is carried, not lost
		expect(generated[0].balance.toFixed(2)).toBe("1000.00");
		// No adjacent previous statement → treated as a first statement
		expect(generated[0].interestAmount.toFixed(2)).toBe("0.00");
		expect(generated[1].interestAmount.gt(0)).toBe(true);
		expect(old.statementId).toBeNull();
	});

	it("ignores cancelled statements as cursor and as previous statement", async () => {
		const store = new FakeStore(new Decimal(0));
		pushStatement(store, new Date(2026, 5, 16), new Date(2026, 6, 15, 23, 59, 59, 999), 0);
		// Cancelled statement with an unpaid PNGI: must not trigger interest
		pushStatement(
			store,
			new Date(2026, 7, 16),
			new Date(2026, 8, 15, 23, 59, 59, 999),
			5000,
			false,
		);
		store.addExpense(1000, new Date(2026, 7, 1));
		const { service } = await buildHarness(store);

		await generateAt(service, new Date(2026, 9, 20));

		const generated = store.statements.slice(2);
		expect(generated.map((s) => s.periodStart)).toEqual([
			new Date(2026, 6, 16),
			new Date(2026, 8, 16),
		]);
		expect(generated.map((s) => s.interestAmount.toFixed(2))).toEqual(["0.00", "0.00"]);
	});
});

// ─── Automatic commissions: late payment fee and annual fee ───

describe("Automatic commissions (integration)", () => {
	const feeRows = (store: FakeStore, type: string) =>
		store.transactions.filter((t) => t.commissionType === type);

	/** Previous statement Sep 16 – Oct 15: PNGI 3000, minimum 600, due Wed Nov 4. */
	async function withPrevious(payment: number, paidOn: Date, lateFee = 400, dueDate?: Date) {
		const store = new FakeStore(new Decimal(0));
		store.addExpense(3000, new Date(2026, 9, 5));
		pushStatement(store, new Date(2026, 8, 16), new Date(2026, 9, 15, 23, 59, 59, 999), 3000);
		latest(store).minPayment = new Decimal(600);
		latest(store).paymentDueDate = dueDate ?? null;
		store.addPayment(payment, paidOn);
		const { service } = await buildHarness(store, 15, "0.36", 20000, "12", PROCESS_TZ, {
			lateFee,
		});
		await generateAt(service, new Date(2026, 10, 16));
		return { store, service };
	}

	it("charges min(lateFee, unpaid minimum) + IVA inside the next statement, once", async () => {
		const { store, service } = await withPrevious(300, new Date(2026, 9, 25));

		const [fee] = feeRows(store, "LATE_PAYMENT");
		// min(400, 600 − 300) = 300 × 1.16
		expect(fee.amount.toFixed(2)).toBe("348.00");
		expect(fee.date).toEqual(new Date(2026, 10, 4, 23, 59, 59, 999));
		const s = latest(store);
		expect(fee.statementId).toBe(s.id);
		// 3000 − 300 + 348 = 3048 at the cut, plus the period interest
		expect(s.balance.toFixed(2)).toBe(s.interestAmount.add(3048).toFixed(2));
		expect(s.noInterestPayment.toFixed(2)).toBe(s.interestAmount.add(3048).toFixed(2));
		expect(store.accountBalance.toFixed(2)).toBe(s.balance.toFixed(2));

		await generateAt(service, new Date(2026, 10, 20));
		expect(feeRows(store, "LATE_PAYMENT")).toHaveLength(1);
	});

	it("charges nothing when the minimum is covered by the due date", async () => {
		const { store } = await withPrevious(600, new Date(2026, 10, 4, 18));
		expect(feeRows(store, "LATE_PAYMENT")).toHaveLength(0);
	});

	it("charges the fee when the minimum is paid after the due date", async () => {
		const { store } = await withPrevious(600, new Date(2026, 10, 5));
		expect(feeRows(store, "LATE_PAYMENT")[0].amount.toFixed(2)).toBe("464.00");
	});

	it("charges a fee whose due day ends exactly at the cut inside that statement", async () => {
		const cut = new Date(2026, 10, 15, 23, 59, 59, 999);
		const { store } = await withPrevious(300, new Date(2026, 9, 25), 400, new Date(2026, 10, 15));

		const [fee] = feeRows(store, "LATE_PAYMENT");
		expect(fee.date).toEqual(cut);
		expect(fee.statementId).toBe(latest(store).id);
		expect(latest(store).periodEnd).toEqual(cut);
	});

	it("charges the fee of a due day past the next cut in the period where it ends", async () => {
		// Cut 31 + 30-day offset: Jan 31 statement is due Mon Mar 2, after the Feb 28 cut
		const store = new FakeStore(new Decimal(0));
		store.addExpense(3000, new Date(2026, 0, 10));
		pushStatement(store, new Date(2026, 0, 1), new Date(2026, 0, 31, 23, 59, 59, 999), 3000);
		latest(store).minPayment = new Decimal(600);
		const { service } = await buildHarness(store, 31, "0.36", 20000, "12", PROCESS_TZ, {
			lateFee: 400,
			paymentDueDays: 30,
		});

		await generateAt(service, new Date(2026, 2, 1)); // Feb statement
		expect(feeRows(store, "LATE_PAYMENT")).toHaveLength(0);

		await generateAt(service, new Date(2026, 3, 1)); // Mar statement
		const january = feeRows(store, "LATE_PAYMENT").find(
			(t) => t.date.getTime() === new Date(2026, 2, 2, 23, 59, 59, 999).getTime(),
		);
		expect(january?.amount.toFixed(2)).toBe("464.00");
		expect(january?.statementId).toBe(latest(store).id);
	});

	it("charges nothing when the card has no late fee", async () => {
		const { store } = await withPrevious(300, new Date(2026, 9, 25), 0);
		expect(feeRows(store, "LATE_PAYMENT")).toHaveLength(0);
	});

	it("charges no late fee in the first period after skipped catch-up periods", async () => {
		const store = new FakeStore(new Decimal(0));
		pushStatement(store, new Date(2025, 11, 16), new Date(2026, 0, 15, 23, 59, 59, 999), 3000);
		latest(store).minPayment = new Decimal(600);
		const { service } = await buildHarness(store, 15, "0.36", 20000, "3", PROCESS_TZ, {
			lateFee: 400,
		});

		await generateAt(service, new Date(2026, 9, 20));

		expect(store.statements).toHaveLength(4);
		expect(feeRows(store, "LATE_PAYMENT")).toHaveLength(0);
	});

	it("charges one annual fee when a cut-day change puts two cuts in its month", async () => {
		const store = new FakeStore(new Decimal(0));
		store.addExpense(580, new Date(2026, 2, 5, 23, 59, 59, 999), "ANNUAL_FEE");
		pushStatement(store, new Date(2026, 1, 6), new Date(2026, 2, 5, 23, 59, 59, 999), 580);
		// Cut day moved from 5 to 31: the next cut is Mar 31, in the same month
		const { service } = await buildHarness(store, 31, "0.36", 20000, "12", PROCESS_TZ, {
			annualFee: 500,
			annualFeeMonth: 3,
		});

		await generateAt(service, new Date(2026, 3, 2));

		expect(latest(store).periodEnd).toEqual(new Date(2026, 2, 31, 23, 59, 59, 999));
		expect(feeRows(store, "ANNUAL_FEE")).toHaveLength(1);
	});

	it("charges the annual fee + IVA only at the cut of its month across 12 periods", async () => {
		const store = new FakeStore(new Decimal(0));
		pushStatement(store, new Date(2025, 8, 16), new Date(2025, 9, 15, 23, 59, 59, 999), 0);
		const { service } = await buildHarness(store, 15, "0.36", 20000, "12", PROCESS_TZ, {
			annualFee: 500,
			annualFeeMonth: 3,
		});

		await generateAt(service, new Date(2026, 9, 20));

		expect(store.statements).toHaveLength(13);
		const fees = feeRows(store, "ANNUAL_FEE");
		expect(fees).toHaveLength(1);
		const march = store.statements.find((st) => st.id === fees[0].statementId);
		expect(march?.periodEnd).toEqual(new Date(2026, 2, 15, 23, 59, 59, 999));
		expect(fees[0].date).toEqual(march?.periodEnd);
		expect(fees[0].amount.toFixed(2)).toBe("580.00");
		expect(march?.balance.toFixed(2)).toBe("580.00");
	});
});

// ─── Profile timezone: boundaries are local days, whatever the process TZ ───

describe("Profile timezone America/Mexico_City (integration)", () => {
	const MX = "America/Mexico_City"; // UTC-6, no DST
	const mxHarness = (store: FakeStore, cutDay = 15) =>
		buildHarness(store, cutDay, "0.36", 20000, "12", MX);

	it("puts a purchase at 20:00 local on the cut day into the period that closes that day", async () => {
		const store = new FakeStore(new Decimal(0));
		const purchase = store.addExpense(1000, new Date("2026-10-16T02:00:00.000Z")); // Oct 15 20:00
		const { service } = await mxHarness(store);

		await generateAt(service, new Date("2026-10-16T18:00:00.000Z")); // Oct 16 12:00

		const s = latest(store);
		expect(s.periodStart).toEqual(new Date("2026-09-16T06:00:00.000Z")); // Sep 16 00:00
		expect(s.periodEnd).toEqual(new Date("2026-10-16T05:59:59.999Z")); // Oct 15 23:59:59.999
		expect(s.balance.toFixed(2)).toBe("1000.00");
		expect(purchase.statementId).toBe(s.id);
		// Oct 15 + 20 = Wed Nov 4, stored as local midnight
		expect(s.paymentDueDate).toEqual(new Date("2026-11-04T06:00:00.000Z"));
	});

	it("counts a payment at 20:00 local on the due date as on time, not one after midnight", async () => {
		const run = async (paidAt: string) => {
			const store = new FakeStore(new Decimal(0));
			store.addExpense(3000, new Date("2026-10-05T18:00:00.000Z"));
			const { service } = await mxHarness(store);
			await generateAt(service, new Date("2026-10-16T18:00:00.000Z"));
			store.addPayment(3000, new Date(paidAt));
			await generateAt(service, new Date("2026-11-16T18:00:00.000Z"));
			return latest(store).interestAmount.toFixed(2);
		};

		expect(await run("2026-11-05T02:00:00.000Z")).toBe("0.00"); // Nov 4 20:00 local
		expect(await run("2026-11-05T06:30:00.000Z")).not.toBe("0.00"); // Nov 5 00:30 local
	});

	it("clamps cut day 31 to the last local day of February", async () => {
		const store = new FakeStore(new Decimal(0));
		const { service } = await mxHarness(store, 31);

		await generateAt(service, new Date("2027-03-01T18:00:00.000Z")); // Mar 1 12:00
		await generateAt(service, new Date("2027-04-01T18:00:00.000Z")); // Apr 1 12:00

		const [feb, mar] = store.statements;
		expect(feb.periodStart).toEqual(new Date("2027-02-01T06:00:00.000Z"));
		expect(feb.periodEnd).toEqual(new Date("2027-03-01T05:59:59.999Z")); // Feb 28 end
		expect(mar.periodStart).toEqual(new Date("2027-03-01T06:00:00.000Z"));
		expect(mar.periodEnd).toEqual(new Date("2027-04-01T05:59:59.999Z")); // Mar 31 end
	});

	it("continues a legacy UTC-boundary statement without gap, overlap or duplicate", async () => {
		const store = new FakeStore(new Decimal(0));
		store.statements.push({
			id: "stmt-legacy",
			creditCardId: CARD_ID,
			periodStart: new Date("2026-09-16T00:00:00.000Z"),
			periodEnd: new Date("2026-10-15T23:59:59.999Z"),
			balance: new Decimal(0),
			minPayment: new Decimal(0),
			noInterestPayment: new Decimal(0),
			interestAmount: new Decimal(0),
			paymentDueDate: new Date("2026-11-04T00:00:00.000Z"),
			paidAmount: new Decimal(0),
			isPaid: true,
			isGenerated: true,
		});
		const purchase = store.addExpense(500, new Date("2026-10-16T02:00:00.000Z")); // Oct 15 20:00
		const { service } = await mxHarness(store);

		await generateAt(service, new Date("2026-11-16T18:00:00.000Z"));
		await generateAt(service, new Date("2026-11-16T18:00:00.000Z"));
		await generateAt(service, new Date("2026-12-16T18:00:00.000Z"));

		const [, transition, next] = store.statements;
		expect(store.statements).toHaveLength(3);
		// Starts 1 ms after the stored UTC end and closes at the local Nov 15 cut (~6h longer)
		expect(transition.periodStart).toEqual(new Date("2026-10-16T00:00:00.000Z"));
		expect(transition.periodEnd).toEqual(new Date("2026-11-16T05:59:59.999Z"));
		expect(purchase.statementId).toBe(transition.id);
		expect(next.periodStart).toEqual(new Date("2026-11-16T06:00:00.000Z"));
		expect(next.periodEnd).toEqual(new Date("2026-12-16T05:59:59.999Z"));
	});
});

describe("First period after a legacy UTC statement (Mexico City)", () => {
	it("counts 30 interest days from the old Nov 15 23:59:59.999Z cut to the local Dec 15 cut", async () => {
		const start = new Date("2026-11-16T00:00:00.000Z"); // Nov 15 18:00 local
		const end = new Date("2026-12-16T05:59:59.999Z"); // Dec 15 23:59:59.999 local
		expect(periodDayCounter(start, end, "America/Mexico_City").count).toBe(30);

		const store = new FakeStore(new Decimal(300000));
		store.statements.push({
			id: "stmt-legacy",
			creditCardId: CARD_ID,
			periodStart: new Date("2026-10-16T00:00:00.000Z"),
			periodEnd: new Date("2026-11-15T23:59:59.999Z"),
			balance: new Decimal(300000),
			minPayment: new Decimal(0),
			noInterestPayment: new Decimal(300000),
			interestAmount: new Decimal(0),
			paymentDueDate: new Date("2026-12-07T00:00:00.000Z"),
			paidAmount: new Decimal(0),
			isPaid: false,
			isGenerated: true,
		});
		const { service } = await buildHarness(store, 15, "0.36", 2000000, "12", "America/Mexico_City");

		await generateAt(service, new Date("2026-12-16T18:00:00.000Z"));

		const s = latest(store);
		expect(s.periodStart).toEqual(start);
		expect(s.periodEnd).toEqual(end);
		// Unpaid PNGI: 300,000 × 0.36 / 360 × 30 days = 9,000 + IVA (31 days would be 10,788)
		expect(s.interestAmount.toNumber()).toBe(10440);
	});
});

describe("calculatePaymentDueDate with a profile timezone", () => {
	const calc = new CreditCalculationService();
	const MX = "America/Mexico_City";

	it("moves a local weekend due day to Monday from the local cut date", () => {
		// Local cut Sat Oct 17 (UTC date Oct 18) + 20 = Fri Nov 6 local: a business day
		expect(calc.calculatePaymentDueDate(new Date("2026-10-18T05:59:59.999Z"), 20, MX)).toEqual(
			new Date("2026-11-06T06:00:00.000Z"),
		);
		// Local cut Sun Oct 18 + 20 = Sat Nov 7 → Mon Nov 9
		expect(calc.calculatePaymentDueDate(new Date("2026-10-19T05:59:59.999Z"), 20, MX)).toEqual(
			new Date("2026-11-09T06:00:00.000Z"),
		);
	});

	it("skips a Mexican holiday on the local due day", () => {
		// Local cut Tue Oct 27 + 20 = Mon Nov 16 (Revolución) → Tue Nov 17
		expect(calc.calculatePaymentDueDate(new Date("2026-10-28T05:59:59.999Z"), 20, MX)).toEqual(
			new Date("2026-11-17T06:00:00.000Z"),
		);
	});
});
