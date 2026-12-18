import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { CreditCalculationService } from "../credit-cards/calculations/credit-calculation.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { TransactionsService } from "../transactions/transactions.service";
import { StatementBackfillService } from "./statement-backfill.service";
import { StatementGenerationService } from "./statement-generation.service";

const Decimal = Prisma.Decimal;

/** Fixtures are process-local dates, so the profile timezone is the process one. */
const PROCESS_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
type Decimal = Prisma.Decimal;

/**
 * Backfill integration tests: real generation math, real payment application and the
 * real backfill over a generic in-memory Prisma fake. Statements are first generated
 * with the current code (the expected result), then corrupted the way the old math
 * stored them, then backfilled. Unlike the generation fake, `$transaction` rolls back.
 */

type Model = "account" | "creditCard" | "cardStatement" | "transaction" | "installmentPlan";
type Row = Record<string, unknown> & { id: string };
type Obj = Record<string, unknown>;

const RELATIONS: Partial<Record<Model, Record<string, [Model, string]>>> = {
	transaction: { billedPlan: ["installmentPlan", "installmentPlanId"] },
	installmentPlan: { transaction: ["transaction", "transactionId"] },
	cardStatement: { creditCard: ["creditCard", "creditCardId"] },
	creditCard: { account: ["account", "accountId"] },
};

const isObj = (v: unknown): v is Obj =>
	typeof v === "object" &&
	v !== null &&
	!(v instanceof Date) &&
	!Decimal.isDecimal(v) &&
	!Array.isArray(v);
const cmp = (v: unknown): unknown =>
	v instanceof Date ? v.getTime() : Decimal.isDecimal(v) ? new Decimal(v).toNumber() : v;

function matchValue(actual: unknown, cond: unknown): boolean {
	if (!isObj(cond)) return cmp(actual) === cmp(cond);
	const a = cmp(actual) as number;
	return Object.entries(cond).every(([op, v]) => {
		const b = cmp(v) as number;
		if (op === "in") return (v as unknown[]).map(cmp).includes(a);
		if (op === "not") return a !== b;
		if (op === "gt") return a > b;
		if (op === "gte") return a >= b;
		if (op === "lt") return a < b;
		if (op === "lte") return a <= b;
		throw new Error(`unsupported operator ${op}`);
	});
}

class FakeDb {
	tables: Record<Model, Row[]> = {
		account: [],
		creditCard: [],
		cardStatement: [],
		transaction: [],
		installmentPlan: [],
	};
	private seq = 0;

	private related(model: Model, key: string, row: Row): [Model, Row | undefined] | null {
		const rel = RELATIONS[model]?.[key];
		return rel ? [rel[0], this.tables[rel[0]].find((r) => r.id === row[rel[1]])] : null;
	}

	private matches(model: Model, row: Row, where: Obj): boolean {
		return Object.entries(where).every(([key, cond]) => {
			if (key === "OR") return (cond as Obj[]).some((c) => this.matches(model, row, c));
			const rel = isObj(cond) ? this.related(model, key, row) : null;
			if (rel) return rel[1] !== undefined && this.matches(rel[0], rel[1], cond as Obj);
			return matchValue(row[key], cond);
		});
	}

	private attach(model: Model, row: Row, include?: Obj): Row {
		const out: Row = { ...row };
		for (const [key, spec] of Object.entries(include ?? {})) {
			const rel = this.related(model, key, row);
			const nested = isObj(spec) && isObj(spec.include) ? spec.include : undefined;
			out[key] = rel?.[1] ? this.attach(rel[0], rel[1], nested) : null;
		}
		return out;
	}

	private find(model: Model, args: { where?: Obj; orderBy?: Obj | Obj[]; include?: Obj } = {}) {
		const rows = this.tables[model].filter((r) => this.matches(model, r, args.where ?? {}));
		const order = [args.orderBy ?? []].flat();
		rows.sort((x, y) => {
			for (const o of order) {
				const [key, dir] = Object.entries(o)[0];
				const d = (cmp(x[key]) as number) - (cmp(y[key]) as number);
				if (d) return dir === "desc" ? -d : d;
			}
			return 0;
		});
		return rows.map((r) => this.attach(model, r, args.include));
	}

	private write(row: Row, data: Obj): void {
		for (const [key, v] of Object.entries(data)) {
			row[key] =
				isObj(v) && "increment" in v
					? new Decimal(row[key] as Decimal).add(v.increment as number)
					: v;
		}
	}

	insert(model: Model, data: Obj): Row {
		this.seq += 1;
		const defaults: Obj =
			model === "transaction"
				? {
						destinationAccountId: null,
						statementId: null,
						commissionType: null,
						installmentPlanId: null,
						installmentNumber: null,
						appliedStatementId: null,
						appliedCommissions: 0,
						appliedInterest: 0,
						appliedPrincipal: 0,
						appliedInstallments: 0,
					}
				: model === "cardStatement"
					? { paidAmount: 0, isPaid: false, isActive: true, remainingBalance: null }
					: {};
		const row: Row = {
			id: `${model}-${this.seq}`,
			createdAt: new Date(this.seq),
			...defaults,
			...data,
		};
		this.tables[model].push(row);
		return row;
	}

	private delegate(model: Model) {
		const byId = (where: Obj) => {
			const row = this.tables[model].find((r) => r.id === where.id);
			if (!row) throw new Error(`${model} ${String(where.id)} not found`);
			return row;
		};
		return {
			findMany: async (args?: { where?: Obj; orderBy?: Obj | Obj[]; include?: Obj }) =>
				this.find(model, args),
			findFirst: async (args?: { where?: Obj; orderBy?: Obj | Obj[]; include?: Obj }) =>
				this.find(model, args)[0] ?? null,
			findUnique: async ({ where }: { where: Obj }) =>
				this.find(model, {
					where: isObj(where.creditCardId_periodStart) ? where.creditCardId_periodStart : where,
				})[0] ?? null,
			create: async ({ data }: { data: Obj }) => ({ ...this.insert(model, data) }),
			update: async ({ where, data }: { where: Obj; data: Obj }) => {
				const row = byId(where);
				this.write(row, data);
				return { ...row };
			},
			updateMany: async ({ where, data }: { where: Obj; data: Obj }) => {
				const rows = this.tables[model].filter((r) => this.matches(model, r, where));
				for (const row of rows) this.write(row, data);
				return { count: rows.length };
			},
			delete: async ({ where }: { where: Obj }) => {
				const row = byId(where);
				this.tables[model] = this.tables[model].filter((r) => r !== row);
				return row;
			},
			aggregate: async ({ where, _sum }: { where: Obj; _sum: Obj }) => {
				const rows = this.find(model, { where });
				const sums: Obj = {};
				for (const key of Object.keys(_sum)) {
					sums[key] = rows.reduce((s, r) => s.add(r[key] as Decimal), new Decimal(0));
				}
				return { _sum: sums };
			},
		};
	}

	client(): Obj {
		const models = Object.keys(this.tables) as Model[];
		const client: Obj = Object.fromEntries(models.map((m) => [m, this.delegate(m)]));
		client.$queryRaw = async () => []; // row locks are a no-op in memory
		client.$transaction = async (cb: (tx: unknown) => Promise<unknown>) => {
			const snapshot = Object.fromEntries(
				models.map((m) => [m, this.tables[m].map((r) => ({ ...r }))]),
			);
			try {
				return await cb(client);
			} catch (error) {
				this.tables = snapshot as Record<Model, Row[]>;
				throw error;
			}
		};
		return client;
	}

	expense(accountId: string, amount: number, date: Date): Row {
		this.addBalance(accountId, amount);
		return this.insert("transaction", {
			accountId,
			type: "EXPENSE",
			amount: new Decimal(amount),
			date,
		});
	}

	payment(accountId: string, amount: number, date: Date): Row {
		this.addBalance(accountId, -amount);
		return this.insert("transaction", {
			accountId: "acc-debit",
			destinationAccountId: accountId,
			type: "PAYMENT",
			amount: new Decimal(amount),
			date,
		});
	}

	addBalance(accountId: string, delta: Decimal | number): void {
		const account = this.tables.account.find((a) => a.id === accountId);
		if (account) account.balance = new Decimal(account.balance as Decimal).add(delta);
	}

	balance(accountId: string): string {
		return new Decimal(
			this.tables.account.find((a) => a.id === accountId)?.balance as Decimal,
		).toFixed(2);
	}
}

// ─── Harness ────────────────────────────────────────────────────────────

function seedCard(db: FakeDb, id: string): { id: string; accountId: string } {
	const accountId = `acc-${id}`;
	db.tables.account.push({
		id: accountId,
		profileId: "profile-1",
		profile: { timezone: PROCESS_TZ },
		type: "CREDIT",
		balance: new Decimal(0),
	});
	db.tables.creditCard.push({
		id,
		accountId,
		cutDay: 15,
		interestRate: new Decimal("0.36"),
		creditLimit: new Decimal(20000),
		paymentDueDays: 20,
		createdAt: new Date(2026, 0, 1),
		isActive: true,
	});
	return { id, accountId };
}

async function buildHarness(db: FakeDb) {
	const moduleRef = await Test.createTestingModule({
		providers: [
			StatementBackfillService,
			StatementGenerationService,
			TransactionsService,
			CreditCalculationService,
			{ provide: PrismaService, useValue: db.client() },
			{ provide: ConfigService, useValue: { get: () => undefined } },
		],
	}).compile();
	return {
		backfill: moduleRef.get(StatementBackfillService),
		generation: moduleRef.get(StatementGenerationService),
		transactions: moduleRef.get(TransactionsService),
	};
}

type Harness = Awaited<ReturnType<typeof buildHarness>>;
type Tx = Prisma.TransactionClient;

function inTx(db: FakeDb, cb: (tx: Tx) => Promise<unknown>): Promise<unknown> {
	const run = db.client().$transaction as (cb: (tx: Tx) => Promise<unknown>) => Promise<unknown>;
	return run(cb);
}

async function generateAt(db: FakeDb, h: Harness, accountId: string, now: Date): Promise<void> {
	const realNow = Date.now;
	Date.now = jest.fn(() => now.getTime());
	try {
		await inTx(db, (tx) => h.generation.generateForAccount(tx, accountId));
	} finally {
		Date.now = realNow;
	}
}

/**
 * Two cuts (Oct 15, Nov 15) generated with the current code: 3,500 billed in the
 * first period, 400 in the second, and one payment on Oct 25 (before the Nov 4 due
 * date) applied with the real routine.
 */
async function scenario(db: FakeDb, h: Harness, accountId: string, paymentAmount: number) {
	db.expense(accountId, 1000, new Date(2026, 8, 20));
	db.expense(accountId, 2000, new Date(2026, 9, 1));
	db.expense(accountId, 500, new Date(2026, 9, 10));
	db.expense(accountId, 400, new Date(2026, 9, 16));
	await generateAt(db, h, accountId, new Date(2026, 9, 16));
	const payment = db.payment(accountId, paymentAmount, new Date(2026, 9, 25));
	await inTx(db, (tx) =>
		h.transactions.applyPaymentToStatement(tx, {
			id: payment.id,
			date: payment.date as Date,
			amount: paymentAmount,
			destinationAccountId: accountId,
		}),
	);
	await generateAt(db, h, accountId, new Date(2026, 10, 16));
	const [s1, s2] = db.tables.cardStatement;
	return { payment, s1, s2 };
}

/** Everything the backfill may touch, normalized for comparison. */
function view(db: FakeDb) {
	return JSON.parse(JSON.stringify(db.tables), (_k, v) =>
		typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v,
	);
}

function interestRows(db: FakeDb): Row[] {
	return db.tables.transaction.filter((t) => t.commissionType === "INTEREST_CHARGE");
}

/** What the old payment code left behind: a double-counted paidAmount and no breakdown. */
function corruptPayment(s1: Row, payment: Row, paidAmount: number): void {
	s1.paidAmount = new Decimal(paidAmount);
	s1.isPaid = false;
	Object.assign(payment, { appliedStatementId: null, appliedPrincipal: 0 });
}

// ─── Tests ──────────────────────────────────────────────────────────────

describe("StatementBackfillService (integration)", () => {
	let db: FakeDb;
	let h: Harness;
	let card: { id: string; accountId: string };

	beforeEach(async () => {
		db = new FakeDb();
		card = seedCard(db, "card-a");
		h = await buildHarness(db);
	});

	/** Partial on-time payment → second statement charges interest; then old-style corruption. */
	async function oldStyleInterest() {
		const { payment, s1, s2 } = await scenario(db, h, card.accountId, 1000);
		const expected = view(db);
		const interest = new Decimal(s2.interestAmount as Decimal);
		expect(interest.gt(10)).toBe(true);
		const [row] = interestRows(db);
		// Old math: different interest, left out of balance/PNGI, wrong minimum payment
		const oldInterest = interest.sub(10);
		row.amount = oldInterest;
		db.addBalance(card.accountId, -10);
		Object.assign(s2, {
			interestAmount: oldInterest,
			balance: new Decimal(s2.balance as Decimal).sub(interest),
			noInterestPayment: new Decimal(s2.noInterestPayment as Decimal).sub(interest),
			minPayment: new Decimal(123),
		});
		corruptPayment(s1, payment, 1500);
		return { expected, s2 };
	}

	it("reports no diff for legacy UTC-boundary statements once the profile is in Mexico City", async () => {
		// Generate as the old code did in production (process TZ = UTC)
		const account = db.tables.account.find((a) => a.id === card.accountId) as Row;
		account.profile = { timezone: "UTC" };
		db.expense(card.accountId, 3000, new Date("2026-10-01T12:00:00.000Z"));
		// 03:00Z = previous local day in Mexico City: day buckets must not move
		db.expense(card.accountId, 400, new Date("2026-10-20T03:00:00.000Z"));
		await generateAt(db, h, card.accountId, new Date("2026-10-16T12:00:00.000Z"));
		const payment = db.payment(card.accountId, 1000, new Date("2026-10-25T12:00:00.000Z"));
		await inTx(db, (tx) =>
			h.transactions.applyPaymentToStatement(tx, {
				id: payment.id,
				date: payment.date as Date,
				amount: 1000,
				destinationAccountId: card.accountId,
			}),
		);
		await generateAt(db, h, card.accountId, new Date("2026-11-16T12:00:00.000Z"));
		const [s1, s2] = db.tables.cardStatement;
		expect(s1.periodEnd).toEqual(new Date("2026-10-15T23:59:59.999Z"));
		expect(new Decimal(s2.interestAmount as Decimal).gt(0)).toBe(true);

		account.profile = { timezone: "America/Mexico_City" };
		const summary = await h.backfill.run({ apply: false });

		expect(summary.failures).toEqual([]);
		expect(summary.statementsChanged).toBe(0);
	});

	it("reproduces the UTC day count of a legacy period across New York spring-forward", async () => {
		// Generate as the old code did in production (process TZ = UTC)
		const account = db.tables.account.find((a) => a.id === card.accountId) as Row;
		account.profile = { timezone: "UTC" };
		db.expense(card.accountId, 3000, new Date("2027-02-01T12:00:00.000Z"));
		// 03:00Z = previous local day in New York: buckets must not move
		db.expense(card.accountId, 400, new Date("2027-03-10T03:00:00.000Z"));
		await generateAt(db, h, card.accountId, new Date("2027-02-16T12:00:00.000Z"));
		await generateAt(db, h, card.accountId, new Date("2027-03-16T12:00:00.000Z"));
		const [, s2] = db.tables.cardStatement;
		// Feb 16 – Mar 15 (28 UTC days) crosses Mar 14, 2027 (DST starts in New York)
		expect(s2.periodStart).toEqual(new Date("2027-02-16T00:00:00.000Z"));
		expect(new Decimal(s2.interestAmount as Decimal).gt(0)).toBe(true);

		account.profile = { timezone: "America/New_York" };
		const summary = await h.backfill.run({ apply: false });

		expect(summary.failures).toEqual([]);
		expect(summary.statementsChanged).toBe(0);
	});

	it("corrects an old-style statement and moves account.balance by the interest delta", async () => {
		const { expected } = await oldStyleInterest();
		const before = db.balance(card.accountId);

		const summary = await h.backfill.run({ apply: true });

		expect(view(db)).toEqual(expected);
		expect(Number(db.balance(card.accountId)) - Number(before)).toBeCloseTo(10, 2);
		expect(summary.interestDelta.toFixed(2)).toBe("10.00");
		expect(summary.statementsChanged).toBe(2);
		expect(summary.failures).toEqual([]);
	});

	it("deletes the INTEREST_CHARGE row and reduces the balance when interest should be 0", async () => {
		// Full PNGI paid on time → no interest on the second statement
		const { payment, s1, s2 } = await scenario(db, h, card.accountId, 3500);
		const expected = view(db);
		expect(interestRows(db)).toHaveLength(0);
		db.insert("transaction", {
			accountId: card.accountId,
			type: "EXPENSE",
			amount: new Decimal(50),
			date: s2.periodEnd,
			commissionType: "INTEREST_CHARGE",
			statementId: s2.id,
		});
		db.addBalance(card.accountId, 50);
		Object.assign(s2, { interestAmount: new Decimal(50) });
		corruptPayment(s1, payment, 0);

		const summary = await h.backfill.run({ apply: true });

		expect(interestRows(db)).toHaveLength(0);
		expect(db.balance(card.accountId)).toBe("400.00");
		expect(summary.interestDelta.toFixed(2)).toBe("-50.00");
		expect(view(db)).toEqual(expected);
	});

	it("re-applies payments with a stored breakdown and sets isPaid", async () => {
		const { payment, s1 } = await scenario(db, h, card.accountId, 3500);
		corruptPayment(s1, payment, 0);

		await h.backfill.run({ apply: true });

		const stored = db.tables.transaction.find((t) => t.id === payment.id);
		expect(stored?.appliedStatementId).toBe(s1.id);
		expect(new Decimal(stored?.appliedPrincipal as Decimal).toFixed(2)).toBe("3500.00");
		expect(s1.isPaid).toBe(true);
		expect(new Decimal(s1.paidAmount as Decimal).toFixed(2)).toBe("3500.00");
		expect(new Decimal(s1.remainingBalance as Decimal).toFixed(2)).toBe("0.00");
	});

	it("dry run reports the diff but persists nothing", async () => {
		await oldStyleInterest();
		const corrupted = view(db);

		const summary = await h.backfill.run({ apply: false });

		expect(summary.applied).toBe(false);
		expect(summary.statementsChanged).toBe(2);
		expect(summary.cards[0].changed[1].changes.interestAmount).toBeDefined();
		expect(view(db)).toEqual(corrupted);
	});

	it("is idempotent: a second apply reports 0 changes", async () => {
		await oldStyleInterest();
		await h.backfill.run({ apply: true });
		const once = view(db);

		const second = await h.backfill.run({ apply: true });

		expect(second.statementsChanged).toBe(0);
		expect(second.interestDelta.toFixed(2)).toBe("0.00");
		expect(view(db)).toEqual(once);
	});

	it("leaves correctly generated statements with an MSCI plan untouched", async () => {
		// MSCI interest billed at each cut is in account.balance but not in the rollback
		// rows, and the plan advanced since: both must be rebuilt as of each cut.
		const purchase = db.expense(card.accountId, 1200, new Date(2026, 8, 20));
		db.insert("installmentPlan", {
			transactionId: purchase.id,
			type: "MSCI",
			totalMonths: 3,
			currentMonth: 0,
			monthlyAmount: new Decimal(420),
			interestRate: new Decimal("0.2"),
			status: "ACTIVE",
			updatedAt: new Date(0),
		});
		await scenario(db, h, card.accountId, 1000);
		expect(db.tables.installmentPlan[0].currentMonth).toBe(2);
		const generated = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.statementsChanged).toBe(0);
		expect(view(db)).toEqual(generated);
	});

	it("fails only the card whose statement has duplicate INTEREST_CHARGE rows", async () => {
		const { s2 } = await oldStyleInterest();
		const { id: _id, ...duplicate } = interestRows(db)[0];
		db.insert("transaction", { ...duplicate, statementId: s2.id });
		const corrupted = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.failures).toEqual([
			{ cardId: card.id, error: expect.stringContaining("2 INTEREST_CHARGE rows") },
		]);
		expect(view(db)).toEqual(corrupted);
	});

	it("keeps a plan paid off during a period and reopened later financed in that period", async () => {
		const purchase = db.expense(card.accountId, 1200, new Date(2026, 8, 20));
		const plan = db.insert("installmentPlan", {
			transactionId: purchase.id,
			type: "MSI",
			totalMonths: 3,
			currentMonth: 0,
			monthlyAmount: new Decimal(400),
			interestRate: null,
			status: "ACTIVE",
			updatedAt: new Date(0),
		});
		db.expense(card.accountId, 1000, new Date(2026, 9, 1));
		await generateAt(db, h, card.accountId, new Date(2026, 9, 16));
		// Late payment (after the Nov 4 due date) that paid the plan off on Nov 10
		const payment = db.payment(card.accountId, 1000, new Date(2026, 10, 10));
		await inTx(db, (tx) =>
			h.transactions.applyPaymentToStatement(tx, {
				id: payment.id,
				date: payment.date as Date,
				amount: 1000,
				destinationAccountId: card.accountId,
			}),
		);
		Object.assign(plan, { status: "PAID_OFF", updatedAt: new Date(2026, 10, 10) });
		await generateAt(db, h, card.accountId, new Date(2026, 10, 16));
		const s2 = db.tables.cardStatement[1];
		const generated = new Decimal(s2.interestAmount as Decimal);
		const principal = (s: Row) =>
			new Decimal(s.noInterestPayment as Decimal).sub(s.interestAmount as Decimal).toNumber();
		const principalBefore = principal(s2);
		// The payment is undone later and the plan reopens: its payoff moment is lost
		Object.assign(plan, { status: "ACTIVE", updatedAt: new Date(2026, 10, 20) });

		await h.backfill.run({ apply: true });

		// Still financed (dropping it would charge more than generation did), but the
		// whole period now: never more than generation, and not billed into the PNGI
		const after = db.tables.cardStatement[1];
		const interest = new Decimal(after.interestAmount as Decimal);
		expect(generated.gt(0)).toBe(true);
		expect(interest.gt(0)).toBe(true);
		expect(interest.lt(generated)).toBe(true);
		expect(principal(after)).toBe(principalBefore);
	});

	it("logs a failing card and keeps processing the others", async () => {
		const other = seedCard(db, "card-b");
		await oldStyleInterest();
		await scenario(db, h, other.accountId, 1000);
		const original = h.generation.computePeriodFigures.bind(h.generation);
		jest
			.spyOn(h.generation, "computePeriodFigures")
			.mockImplementation((tx, c, period, previous, inputs) =>
				c.id === card.id
					? Promise.reject(new Error("boom"))
					: original(tx, c, period, previous, inputs),
			);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.failures).toEqual([{ cardId: card.id, error: "boom" }]);
		expect(summary.cards.map((c) => c.cardId)).toEqual([other.id]);
	});
});
