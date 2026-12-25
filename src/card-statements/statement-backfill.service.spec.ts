import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { CreditCalculationService } from "../credit-cards/calculations/credit-calculation.service";
import type {
	OpeningInstallmentPlanInput,
	OpeningStatementContext,
	OpeningStatementInput,
} from "../credit-cards/opening-statement";
import { importOpeningStatement } from "../credit-cards/opening-statement";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { CreateTransactionDto } from "../transactions/dto/transaction.dto";
import { TransactionsService } from "../transactions/transactions.service";
import { netCardDebtDelta } from "./card-debt-delta.util";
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

type Model =
	| "account"
	| "creditCard"
	| "cardStatement"
	| "transaction"
	| "installmentPlan"
	| "profile";
type Row = Record<string, unknown> & { id: string };
type Obj = Record<string, unknown>;

const RELATIONS: Partial<Record<Model, Record<string, [Model, string]>>> = {
	transaction: {
		billedPlan: ["installmentPlan", "installmentPlanId"],
		// Ownership filters of TransactionsService.findOne
		account: ["account", "accountId"],
		destinationAccount: ["account", "destinationAccountId"],
	},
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
		profile: [],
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
					: isObj(v) && "decrement" in v
						? new Decimal(row[key] as Decimal).sub(v.decrement as number)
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
					: model === "installmentPlan"
						? { importedMonths: 0 }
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
			deleteMany: async ({ where }: { where: Obj }) => {
				const kept = this.tables[model].filter((r) => !this.matches(model, r, where));
				const count = this.tables[model].length - kept.length;
				this.tables[model] = kept;
				return { count };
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

	it("recomputes interest with the current partial PNGI mode of the card, once", async () => {
		// Generated as WHOLE_BALANCE: 1000 of the 3500 PNGI paid on time → 114.72
		const { s2 } = await scenario(db, h, card.accountId, 1000);
		expect(new Decimal(s2.interestAmount as Decimal).toFixed(2)).toBe("114.72");
		const before = db.balance(card.accountId);
		const stored = db.tables.creditCard.find((c) => c.id === card.id) as Row;
		stored.partialPngiInterestMode = "UNPAID_PORTION";

		const summary = await h.backfill.run({ apply: true });

		expect(summary.failures).toEqual([]);
		expect(summary.statementsChanged).toBe(1);
		expect(summary.cards[0].changed[0].changes.interestAmount).toEqual({
			old: "114.72",
			new: "104.28",
		});
		expect(summary.interestDelta.toFixed(2)).toBe("-10.44");
		expect(new Decimal(s2.noInterestPayment as Decimal).toFixed(2)).toBe("3004.28");
		expect(Number(db.balance(card.accountId)) - Number(before)).toBeCloseTo(-10.44, 2);
		expect(interestRows(db).map((r) => new Decimal(r.amount as Decimal).toFixed(2))).toEqual([
			"104.28",
		]);

		const second = await h.backfill.run({ apply: true });

		expect(second.statementsChanged).toBe(0);
		expect(second.interestDelta.toFixed(2)).toBe("0.00");
	});

	it("posts no fees and reports no diff over statements with late and annual fees", async () => {
		const row = db.tables.creditCard.find((c) => c.id === card.id) as Row;
		Object.assign(row, {
			lateFee: new Decimal(400),
			annualFee: new Decimal(500),
			annualFeeMonth: 11,
		});
		// Oct 25 payment of 100 leaves the Oct 15 minimum unpaid → late fee in the Nov 15 cut
		const { s2 } = await scenario(db, h, card.accountId, 100);
		const fees = db.tables.transaction.filter(
			(t) => t.commissionType === "LATE_PAYMENT" || t.commissionType === "ANNUAL_FEE",
		);
		expect(fees.map((t) => t.commissionType).sort()).toEqual(["ANNUAL_FEE", "LATE_PAYMENT"]);
		expect(fees.every((t) => t.statementId === s2.id)).toBe(true);
		const feeTotal = fees.reduce((sum, t) => sum.add(t.amount as Decimal), new Decimal(0));

		// A payment on the Nov 15 statement settles its commissions first
		const payment = db.payment(card.accountId, 2000, new Date(2026, 10, 20));
		await inTx(db, (tx) =>
			h.transactions.applyPaymentToStatement(tx, {
				id: payment.id,
				date: payment.date as Date,
				amount: 2000,
				destinationAccountId: card.accountId,
			}),
		);
		expect(new Decimal(payment.appliedCommissions as Decimal).toFixed(2)).toBe(feeTotal.toFixed(2));
		const expected = view(db);

		const result = await h.backfill.run({ apply: true });

		expect(result.statementsChanged).toBe(0);
		expect(result.interestDelta.toFixed(2)).toBe("0.00");
		expect(view(db)).toEqual(expected);
	});

	it("leaves correctly generated statements with a LEGACY_FLAT MSCI plan untouched", async () => {
		// MSCI interest billed at each cut is in account.balance but not in the rollback
		// rows, and the plan advanced since: both must be rebuilt as of each cut.
		const purchase = db.expense(card.accountId, 1200, new Date(2026, 8, 20));
		db.insert("installmentPlan", {
			transactionId: purchase.id,
			type: "MSCI",
			amortization: "LEGACY_FLAT",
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

	it("leaves correctly generated statements with a FRENCH MSCI plan untouched", async () => {
		// Each cut added interest + IVA to account.balance; the backfill must reverse the
		// stored installmentInterest + installmentIva, not a flat re-split of the row.
		const purchase = db.expense(card.accountId, 1200, new Date(2026, 8, 20));
		db.insert("installmentPlan", {
			transactionId: purchase.id,
			type: "MSCI",
			amortization: "FRENCH",
			totalMonths: 3,
			currentMonth: 0,
			monthlyAmount: new Decimal("416.11"), // 1,200 at 24% annual (2% monthly) over 3
			interestRate: new Decimal("0.24"),
			status: "ACTIVE",
			updatedAt: new Date(0),
		});
		await scenario(db, h, card.accountId, 1000);
		const rows = db.tables.transaction.filter((t) => t.type === "INSTALLMENT");
		expect(rows.map((r) => new Decimal(r.installmentIva as Decimal).toFixed(2))).toEqual([
			"3.84", // 16% of 24.00 (2% of 1,200)
			"2.59", // 16% of 16.16 (2% of 807.89)
		]);
		const generated = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.statementsChanged).toBe(0);
		expect(view(db)).toEqual(generated);
	});

	it("leaves a cut that billed several rows of one plan (catch-up after a reopen) untouched", async () => {
		// A reopened FRENCH MSCI plan with 1 missed installment: the Oct 15 cut bills 1/3
		// and 2/3, the Nov 15 cut (with ADB interest) bills 3/3
		const purchase = db.expense(card.accountId, 1200, new Date(2026, 8, 20));
		db.insert("installmentPlan", {
			transactionId: purchase.id,
			type: "MSCI",
			amortization: "FRENCH",
			totalMonths: 3,
			currentMonth: 0,
			missedInstallments: 1,
			monthlyAmount: new Decimal("416.11"),
			interestRate: new Decimal("0.24"),
			status: "ACTIVE",
			updatedAt: new Date(0),
		});
		const { s1, s2 } = await scenario(db, h, card.accountId, 1000);
		const rows = db.tables.transaction.filter((t) => t.type === "INSTALLMENT");
		expect(rows.map((r) => [r.installmentNumber, r.statementId])).toEqual([
			[1, s1.id],
			[2, s1.id],
			[3, s2.id],
		]);
		expect(db.tables.installmentPlan[0]).toMatchObject({
			status: "COMPLETED",
			missedInstallments: 0,
		});
		expect(new Decimal(s2.interestAmount as Decimal).gt(0)).toBe(true);
		const generated = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.failures).toEqual([]);
		expect(summary.statementsChanged).toBe(0);
		expect(view(db)).toEqual(generated);
	});

	it.each([
		["MSI", { type: "MSI", monthlyAmount: new Decimal(400), interestRate: null }],
		[
			"LEGACY_FLAT MSCI",
			{
				type: "MSCI",
				amortization: "LEGACY_FLAT",
				monthlyAmount: new Decimal(420),
				interestRate: new Decimal("0.2"),
			},
		],
		[
			"FRENCH MSCI",
			{
				type: "MSCI",
				amortization: "FRENCH",
				monthlyAmount: new Decimal("416.11"),
				interestRate: new Decimal("0.24"),
			},
		],
	])("leaves statements with an early payoff row of a %s plan untouched", async (_label, terms) => {
		const purchase = db.expense(card.accountId, 1200, new Date(2026, 8, 20));
		const plan = db.insert("installmentPlan", {
			transactionId: purchase.id,
			totalMonths: 3,
			currentMonth: 0,
			status: "ACTIVE",
			updatedAt: new Date(0),
			payoffRequestedAt: null,
			...terms,
		});
		db.expense(card.accountId, 300, new Date(2026, 9, 1));
		await generateAt(db, h, card.accountId, new Date(2026, 9, 16));
		const payment = db.payment(card.accountId, 500, new Date(2026, 9, 25));
		await inTx(db, (tx) =>
			h.transactions.applyPaymentToStatement(tx, {
				id: payment.id,
				date: payment.date as Date,
				amount: 500,
				destinationAccountId: card.accountId,
			}),
		);
		plan.payoffRequestedAt = new Date(2026, 9, 26);
		// The Nov 15 cut is generated on the user's next read, ten days later
		await generateAt(db, h, card.accountId, new Date(2026, 10, 25));
		// @updatedAt of the payoff write (the fake does not stamp it): inside the next period
		plan.updatedAt = new Date(2026, 10, 25);
		db.expense(card.accountId, 200, new Date(2026, 10, 20));
		await generateAt(db, h, card.accountId, new Date(2026, 11, 16));
		const rows = db.tables.transaction.filter((t) => t.type === "INSTALLMENT");
		expect(rows.map((r) => [r.installmentNumber, r.description])).toEqual([
			[1, "Installment purchase (1/3)"],
			[3, "Installment purchase (3/3, payoff)"],
		]);
		expect(plan).toMatchObject({ status: "PAID_OFF", currentMonth: 3 });
		const generated = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.failures).toEqual([]);
		expect(summary.statementsChanged).toBe(0);
		expect(view(db)).toEqual(generated);
	});

	it.each([
		["a full refund that cancelled the plan", 1200],
		["a partial refund with the plan still active", 500],
	])("leaves statements around %s untouched", async (_label, refunded) => {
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
			cancelledAt: null,
		});
		db.expense(card.accountId, 300, new Date(2026, 9, 1));
		await generateAt(db, h, card.accountId, new Date(2026, 9, 16));
		// Short on-time payment, so the next period charges ADB interest
		const payment = db.payment(card.accountId, 500, new Date(2026, 9, 25));
		await inTx(db, (tx) =>
			h.transactions.applyPaymentToStatement(tx, {
				id: payment.id,
				date: payment.date as Date,
				amount: 500,
				destinationAccountId: card.accountId,
			}),
		);
		// What InstallmentPlansService.recordRefund writes, after the Nov 4 due date
		const refundDate = new Date(2026, 10, 6);
		db.addBalance(card.accountId, -refunded);
		db.insert("transaction", {
			accountId: card.accountId,
			type: "INCOME",
			amount: new Decimal(refunded),
			date: refundDate,
			categoryId: null,
			refundedPlanId: plan.id,
		});
		if (refunded === 1200) {
			Object.assign(plan, { status: "CANCELLED", cancelledAt: refundDate });
		}
		await generateAt(db, h, card.accountId, new Date(2026, 10, 16));
		// Later writes move updatedAt; the backfill must rely on cancelledAt
		plan.updatedAt = new Date(2026, 11, 1);
		db.expense(card.accountId, 200, new Date(2026, 10, 20));
		await generateAt(db, h, card.accountId, new Date(2026, 11, 16));
		const rows = db.tables.transaction.filter((t) => t.type === "INSTALLMENT");
		expect(rows).toHaveLength(refunded === 1200 ? 1 : 3);
		expect(new Decimal(db.tables.cardStatement[1].interestAmount as Decimal).gt(0)).toBe(true);
		const generated = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.failures).toEqual([]);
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

	it("releases an automatic payoff at paidOffAt even after updatedAt moved: no diffs", async () => {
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
			paidOffAt: null,
		});
		db.expense(card.accountId, 1000, new Date(2026, 9, 1));
		await generateAt(db, h, card.accountId, new Date(2026, 9, 16));
		// Late payment (after the Nov 4 due date) that clears the card on Nov 10
		const payment = db.payment(card.accountId, 2200, new Date(2026, 10, 10));
		await inTx(db, (tx) =>
			h.transactions.applyPaymentToStatement(tx, {
				id: payment.id,
				date: payment.date as Date,
				amount: 2200,
				destinationAccountId: card.accountId,
			}),
		);
		// What payOffInstallmentPlans writes
		Object.assign(plan, {
			status: "PAID_OFF",
			paidOffByTransactionId: payment.id,
			paidOffAt: payment.date,
		});
		// New revolving debt after the payoff: it accrues interest only once released
		db.expense(card.accountId, 500, new Date(2026, 10, 12));
		await generateAt(db, h, card.accountId, new Date(2026, 10, 16));
		expect(new Decimal(db.tables.cardStatement[1].interestAmount as Decimal).gt(0)).toBe(true);
		// A later write (e.g. a re-stamp to the same date) moves updatedAt past the period
		plan.updatedAt = new Date(2026, 11, 1);
		const generated = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.failures).toEqual([]);
		expect(summary.statementsChanged).toBe(0);
		expect(view(db)).toEqual(generated);

		// Without the stored date the release would follow updatedAt and change the interest
		plan.paidOffAt = null;
		const dry = await h.backfill.run({ apply: false });
		expect(dry.statementsChanged).toBe(1);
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

// ─── Plans billed by their status at the cut ────────────────────────────

describe("Installment plans billed by their status at a late-generated cut (integration)", () => {
	const PROFILE_ID = "profile-1";
	const DEBIT_ID = "acc-debit";
	const msi = { type: "MSI", monthlyAmount: new Decimal(400), interestRate: null };
	const french = {
		type: "MSCI",
		amortization: "FRENCH",
		monthlyAmount: new Decimal("416.11"), // 1,200 at 24% annual (2% monthly) over 3
		interestRate: new Decimal("0.24"),
	};

	let db: FakeDb;
	let h: Harness;
	let card: { id: string; accountId: string };

	/** Empty database with the card and the debit account that pays it. */
	async function reset(): Promise<void> {
		db = new FakeDb();
		card = seedCard(db, "card-a");
		db.tables.account.push({
			id: DEBIT_ID,
			profileId: PROFILE_ID,
			type: "DEBIT",
			balance: new Decimal(100000),
		});
		h = await buildHarness(db);
	}

	beforeEach(reset);

	/** Runs `fn` with the clock pinned to `now`, like a request served that day. */
	async function at<T>(now: Date, fn: () => Promise<T>): Promise<T> {
		const realNow = Date.now;
		Date.now = jest.fn(() => now.getTime());
		try {
			return await fn();
		} finally {
			Date.now = realNow;
		}
	}

	/** POST /transactions of a PAYMENT from the debit account to the card, served on `now`. */
	function payCard(amount: number, date: Date, now: Date) {
		const dto = {
			type: "PAYMENT",
			accountId: DEBIT_ID,
			destinationAccountId: card.accountId,
			amount,
			date: date.toISOString(),
		} as CreateTransactionDto;
		return at(now, () => h.transactions.create(PROFILE_ID, dto));
	}

	/**
	 * A future-dated card PAYMENT stored before the API started rejecting them
	 * (assertCardPaymentNotFuture): existing rows like it rely on billing by the status at
	 * the cut and the backfill.
	 */
	async function payCardBeforeValidation(amount: number, date: Date, now: Date) {
		const guard = jest
			.spyOn(
				TransactionsService.prototype as unknown as {
					assertCardPaymentNotFuture: () => Promise<void>;
				},
				"assertCardPaymentNotFuture",
			)
			.mockResolvedValue(undefined);
		try {
			return await payCard(amount, date, now);
		} finally {
			guard.mockRestore();
		}
	}

	it("the API rejects a card payment dated after today", async () => {
		db.tables.profile.push({ id: PROFILE_ID, timezone: PROCESS_TZ });

		await expect(payCard(1600, new Date(2026, 9, 20), new Date(2026, 9, 10))).rejects.toThrow(
			"A credit card payment cannot be dated after today",
		);
		expect(db.tables.transaction.filter((t) => t.type === "PAYMENT")).toHaveLength(0);
	});

	/**
	 * Purchase of 1,200 in 3 installments on Sep 20 plus 300 of revolving debt on Oct 1.
	 * A 1,600 PAYMENT dated Oct 20 clears the card, so the automatic payoff settles the
	 * plan. `late`: the payment is recorded on Oct 10 (before the API rejected future
	 * dates, see payCardBeforeValidation), before the Oct 15 cut can be
	 * generated (cuts are lazy and only exist once their day is over); otherwise it is
	 * recorded on its own date, Oct 20, after that cut. Then 200 of revolving debt on Nov 1 and the
	 * Nov 15 cut.
	 */
	async function scenario(terms: Obj, late: boolean) {
		await generateAt(db, h, card.accountId, new Date(2026, 8, 16));
		const purchase = db.expense(card.accountId, 1200, new Date(2026, 8, 20));
		const plan = db.insert("installmentPlan", {
			transactionId: purchase.id,
			totalMonths: 3,
			currentMonth: 0,
			status: "ACTIVE",
			updatedAt: new Date(0),
			payoffRequestedAt: null,
			paidOffAt: null,
			cancelledAt: null,
			missedInstallments: 0,
			...terms,
		});
		db.expense(card.accountId, 300, new Date(2026, 9, 1));
		const payDate = new Date(2026, 9, 20);
		if (late) {
			await payCardBeforeValidation(1600, payDate, new Date(2026, 9, 10));
			expect(plan).toMatchObject({ status: "PAID_OFF", paidOffAt: payDate });
			await generateAt(db, h, card.accountId, new Date(2026, 9, 16));
		} else {
			await payCard(1600, payDate, payDate);
		}
		db.expense(card.accountId, 200, new Date(2026, 10, 1));
		await generateAt(db, h, card.accountId, new Date(2026, 10, 16));
		return plan;
	}

	/** Frozen figures and billed rows: what must not depend on when the cut was generated. */
	function outcome(plan: Row) {
		const figures = db.tables.cardStatement.map((s) => ({
			periodEnd: (s.periodEnd as Date).getTime(),
			balance: new Decimal(s.balance as Decimal).toFixed(2),
			minPayment: new Decimal(s.minPayment as Decimal).toFixed(2),
			noInterestPayment: new Decimal(s.noInterestPayment as Decimal).toFixed(2),
			interestAmount: new Decimal(s.interestAmount as Decimal).toFixed(2),
		}));
		const rows = db.tables.transaction
			.filter((t) => t.type === "INSTALLMENT")
			.map((t) => ({
				number: t.installmentNumber,
				amount: new Decimal(t.amount as Decimal).toFixed(2),
				interest: t.installmentInterest ?? null,
				iva: t.installmentIva ?? null,
				cut: db.tables.cardStatement.findIndex((s) => s.id === t.statementId),
			}));
		return {
			figures,
			rows: JSON.parse(JSON.stringify(rows)),
			balance: db.balance(card.accountId),
			plan: {
				status: plan.status,
				currentMonth: plan.currentMonth,
				paidOffAt: (plan.paidOffAt as Date | null)?.getTime() ?? null,
				stamped: plan.paidOffByTransactionId !== null && plan.paidOffByTransactionId !== undefined,
			},
		};
	}

	it.each([
		["MSI", msi],
		["FRENCH MSCI", french],
	])(
		"%s: a cut generated after a future-dated payoff bills the plan like an on-time cut",
		async (_label, terms) => {
			const latePlan = await scenario(terms, true);
			const late = outcome(latePlan);
			await reset();
			const onTime = outcome(await scenario(terms, false));

			// Oct 15 bills 1/3: PNGI = 300 revolving + the mensualidad (+ MSCI IVA), the 800
			// still unbilled stays financed out of the revolving principal
			expect(late.rows).toHaveLength(1);
			expect(late.rows[0]).toMatchObject({ number: 1, cut: 1 });
			expect(late).toEqual(onTime);
			// The plan stays PAID_OFF at the payment date, one installment billed
			expect(late.plan).toEqual({
				status: "PAID_OFF",
				currentMonth: 1,
				paidOffAt: new Date(2026, 9, 20).getTime(),
				stamped: true,
			});
		},
	);

	it.each([
		["MSI", { type: "MSI", monthlyAmount: new Decimal(1000), interestRate: null }],
		[
			"FRENCH MSCI",
			{
				type: "MSCI",
				amortization: "FRENCH",
				monthlyAmount: new Decimal("1071.16"), // 6,000 at 24% annual (2% monthly) over 6
				interestRate: new Decimal("0.24"),
			},
		],
	])(
		"%s: deleting the payment that paid off a plan completed at a late cut keeps it COMPLETED",
		async (_label, terms) => {
			// 6,000 in 6 installments on Apr 20; the May..Sep cuts bill 1/6..5/6
			await generateAt(db, h, card.accountId, new Date(2026, 3, 16));
			const purchase = db.expense(card.accountId, 6000, new Date(2026, 3, 20));
			const plan = db.insert("installmentPlan", {
				transactionId: purchase.id,
				totalMonths: 6,
				currentMonth: 0,
				status: "ACTIVE",
				updatedAt: new Date(0),
				payoffRequestedAt: null,
				paidOffAt: null,
				cancelledAt: null,
				missedInstallments: 0,
				...terms,
			});
			for (let month = 4; month <= 8; month++) {
				await generateAt(db, h, card.accountId, new Date(2026, month, 16));
			}
			const installments = () =>
				db.tables.transaction.filter(
					(t) => t.type === "INSTALLMENT" && t.installmentPlanId === plan.id,
				);
			expect(plan).toMatchObject({ status: "ACTIVE", currentMonth: 5 });
			expect(installments().map((r) => r.installmentNumber)).toEqual([1, 2, 3, 4, 5]);

			// A PAYMENT dated Oct 20 (after the Oct 15 cut) clearing the card, recorded on
			// Oct 10 before future dates were rejected: the plan is paid off and stamped
			const amount = Number(db.balance(card.accountId));
			const payDate = new Date(2026, 9, 20);
			const payment = await payCardBeforeValidation(amount, payDate, new Date(2026, 9, 10));
			expect(db.balance(card.accountId)).toBe("0.00");
			expect(plan).toMatchObject({ status: "PAID_OFF", paidOffByTransactionId: payment.id });

			// The late Oct 15 cut bills 6/6 and completes the plan
			await generateAt(db, h, card.accountId, new Date(2026, 9, 21));
			expect(installments().map((r) => r.installmentNumber)).toEqual([1, 2, 3, 4, 5, 6]);
			expect(plan).toMatchObject({ status: "COMPLETED", currentMonth: 6 });

			const figures = () =>
				db.tables.cardStatement.map((s) => ({
					id: s.id,
					periodEnd: (s.periodEnd as Date).getTime(),
					balance: new Decimal(s.balance as Decimal).toFixed(2),
					minPayment: new Decimal(s.minPayment as Decimal).toFixed(2),
					noInterestPayment: new Decimal(s.noInterestPayment as Decimal).toFixed(2),
					interestAmount: new Decimal(s.interestAmount as Decimal).toFixed(2),
				}));
			const before = figures();
			const cardBalance = new Decimal(db.balance(card.accountId));
			const debitBalance = new Decimal(db.balance(DEBIT_ID));

			await at(new Date(2026, 9, 22), () => h.transactions.remove(payment.id, PROFILE_ID));

			expect(db.tables.transaction.some((t) => t.id === payment.id)).toBe(false);
			// Nothing left to bill: the plan is not reopened
			expect(plan).toMatchObject({
				status: "COMPLETED",
				currentMonth: 6,
				missedInstallments: 0,
			});
			expect(db.balance(card.accountId)).toBe(cardBalance.add(amount).toFixed(2));
			expect(db.balance(DEBIT_ID)).toBe(debitBalance.add(amount).toFixed(2));
			expect(figures()).toEqual(before);

			// The Nov 15 cut bills no installment of the plan
			await generateAt(db, h, card.accountId, new Date(2026, 10, 16));
			expect(db.tables.cardStatement).toHaveLength(before.length + 1);
			expect(installments().map((r) => r.installmentNumber)).toEqual([1, 2, 3, 4, 5, 6]);
			expect(plan).toMatchObject({ status: "COMPLETED", currentMonth: 6 });
		},
	);

	it("the backfill recomputes the late-generated statements with the same figures", async () => {
		await scenario(french, true);
		const figures = () =>
			db.tables.cardStatement.map((s) =>
				[s.balance, s.minPayment, s.noInterestPayment, s.interestAmount].map(String),
			);
		const before = figures();

		const summary = await h.backfill.run({ apply: true });

		expect(summary.failures).toEqual([]);
		expect(summary.interestDelta.toFixed(2)).toBe("0.00");
		expect(figures()).toEqual(before);
		// Known gap, out of scope here: a PAYMENT recorded before the cut it settles was
		// generated is never applied to it; the backfill re-applies it (payment fields only)
		const changedKeys = new Set(
			summary.cards.flatMap((c) => c.changed.flatMap((s) => Object.keys(s.changes))),
		);
		expect([...changedKeys].sort()).toEqual(["isPaid", "paidAmount", "remainingBalance"]);
	});

	it("the backfill keeps a statement that did not bill a plan paid off after its cut", async () => {
		// Generated before plans were billed by their status at the cut: the plan was
		// already PAID_OFF (legacy row, no paidOffAt) and the Oct 15 cut skipped it
		await generateAt(db, h, card.accountId, new Date(2026, 8, 16));
		const purchase = db.expense(card.accountId, 1200, new Date(2026, 8, 20));
		const plan = db.insert("installmentPlan", {
			transactionId: purchase.id,
			totalMonths: 3,
			currentMonth: 0,
			status: "PAID_OFF",
			updatedAt: new Date(2026, 9, 20),
			paidOffAt: null,
			...msi,
		});
		db.expense(card.accountId, 300, new Date(2026, 9, 1));
		await generateAt(db, h, card.accountId, new Date(2026, 9, 16));
		expect(db.tables.transaction.filter((t) => t.type === "INSTALLMENT")).toHaveLength(0);
		// The migration later stamps the payoff date, which is after the cut
		plan.paidOffAt = new Date(2026, 9, 20);
		const generated = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.failures).toEqual([]);
		expect(summary.statementsChanged).toBe(0);
		expect(view(db)).toEqual(generated);
	});

	it("the backfill leaves a cut that billed a plan cancelled after it untouched", async () => {
		await generateAt(db, h, card.accountId, new Date(2026, 8, 16));
		const purchase = db.expense(card.accountId, 1200, new Date(2026, 8, 20));
		const plan = db.insert("installmentPlan", {
			transactionId: purchase.id,
			totalMonths: 3,
			currentMonth: 0,
			status: "ACTIVE",
			updatedAt: new Date(0),
			cancelledAt: null,
			...french,
		});
		db.expense(card.accountId, 300, new Date(2026, 9, 1));
		// A full refund dated after the Oct 15 cut, already on the plan when the cut runs
		const refundDate = new Date(2026, 9, 20);
		db.addBalance(card.accountId, -1200);
		db.insert("transaction", {
			accountId: card.accountId,
			type: "INCOME",
			amount: new Decimal(1200),
			date: refundDate,
			categoryId: null,
			refundedPlanId: plan.id,
		});
		Object.assign(plan, { status: "CANCELLED", cancelledAt: refundDate });
		await generateAt(db, h, card.accountId, new Date(2026, 9, 16));
		db.expense(card.accountId, 200, new Date(2026, 10, 1));
		await generateAt(db, h, card.accountId, new Date(2026, 10, 16));
		const rows = db.tables.transaction.filter((t) => t.type === "INSTALLMENT");
		expect(rows.map((r) => r.installmentNumber)).toEqual([1]);
		expect(plan).toMatchObject({ status: "CANCELLED", currentMonth: 1 });
		const generated = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.failures).toEqual([]);
		expect(summary.statementsChanged).toBe(0);
		expect(view(db)).toEqual(generated);
	});
});

// ─── Card registered with debt: imported last statement ─────────────────

describe("Opening statement import (integration)", () => {
	const REGISTERED = new Date(2026, 11, 10, 10); // card created Dec 10, cut day 5
	const ACCOUNT_CREATED = new Date(2026, 11, 10, 9);
	const NEXT_CUT_READ = new Date(2027, 0, 6); // after the Jan 5 cut
	let db: FakeDb;
	let h: Harness;
	let card: { id: string; accountId: string };

	beforeEach(async () => {
		db = new FakeDb();
		card = seedCard(db, "card-i");
		Object.assign(db.tables.creditCard[0], { cutDay: 5, createdAt: REGISTERED });
		Object.assign(db.tables.account[0], { createdAt: ACCOUNT_CREATED });
		// What AccountsService.create posts for a 15,000 current balance
		db.expense(card.accountId, 15000, ACCOUNT_CREATED).description = "Opening balance";
		h = await buildHarness(db);
	});

	const base: OpeningStatementInput = {
		cutDate: "2026-12-05",
		statementBalance: 12000,
		noInterestPayment: 11500,
		minPayment: 600,
	};

	/** MSI 12,000 in 12, 3 billed: 9,000 pending, 3,000 billed principal. */
	const laptop = (
		overrides: Partial<OpeningInstallmentPlanInput> = {},
	): OpeningInstallmentPlanInput => ({
		description: "Laptop",
		type: "MSI",
		originalAmount: 12000,
		totalMonths: 12,
		billedMonths: 3,
		purchaseDate: "2026-09-01",
		...overrides,
	});

	function importStatement(input: Partial<OpeningStatementInput>): Promise<Row> {
		const ctx = {
			card: db.tables.creditCard[0],
			account: db.tables.account[0],
			timeZone: PROCESS_TZ,
		} as unknown as OpeningStatementContext;
		return inTx(db, (tx) =>
			importOpeningStatement(tx, { ...base, ...input }, ctx, new CreditCalculationService()),
		) as Promise<Row>;
	}

	const cardRows = () =>
		db.tables.transaction.filter(
			(t) => t.accountId === card.accountId || t.destinationAccountId === card.accountId,
		) as unknown as Parameters<typeof netCardDebtDelta>[0];

	it("keeps account.balance and redistributes the opening balance", async () => {
		const imported = await importStatement({ paidAmount: 11500, paymentDate: "2026-12-08" });

		expect(db.balance(card.accountId)).toBe("15000.00");
		expect(netCardDebtDelta(cardRows(), card.accountId).toFixed(2)).toBe("15000.00");
		expect(db.tables.transaction.map((t) => [t.type, Number(t.amount), t.description])).toEqual([
			["EXPENSE", 12000, "Balance at last cut"],
			["INCOME", 11500, "Payment registered at card import"],
			["EXPENSE", 14500, "Purchases since last cut (imported)"],
		]);
		expect(db.tables.transaction[0].statementId).toBe(imported.id);
		expect(imported).toMatchObject({ isImported: true, isPaid: true, interestAmount: 0 });
		expect(imported.periodStart).toEqual(new Date(2026, 10, 6));
		expect(imported.periodEnd).toEqual(new Date(2026, 11, 5, 23, 59, 59, 999));
	});

	it("PNGI paid on time: first generated statement has no interest and is estimated", async () => {
		const imported = await importStatement({ paidAmount: 11500, paymentDate: "2026-12-08" });
		await generateAt(db, h, card.accountId, NEXT_CUT_READ);

		const next = db.tables.cardStatement[1];
		expect(next.periodStart).toEqual(new Date((imported.periodEnd as Date).getTime() + 1));
		expect(next.isEstimated).toBe(true);
		expect(new Decimal(next.interestAmount as Decimal).toFixed(2)).toBe("0.00");
		expect(new Decimal(next.balance as Decimal).toFixed(2)).toBe("15000.00");
	});

	it("partial payment: interest on the first statement walks from the imported balance", async () => {
		await importStatement({ paidAmount: 5000, paymentDate: "2026-12-08" });
		await generateAt(db, h, card.accountId, NEXT_CUT_READ);

		const next = db.tables.cardStatement[1];
		// Dec 6-7 × 12,000 + Dec 8-9 × 7,000 + Dec 10 - Jan 5 (27 days) × 15,000 = 443,000
		// × 0.36 / 360 = 443.00 pre-IVA; × 1.16 = 513.88
		expect(new Decimal(next.interestAmount as Decimal).toFixed(2)).toBe("513.88");
		expect(next.isEstimated).toBe(true);
	});

	it("PNGI 0 is settled", async () => {
		const imported = await importStatement({
			statementBalance: 0,
			noInterestPayment: 0,
			minPayment: 0,
		});
		expect(imported).toMatchObject({ isPaid: true });
		expect(Number(imported.remainingBalance)).toBe(0);
		expect(db.balance(card.accountId)).toBe("15000.00");
	});

	it.each([
		[{ cutDate: "2026-12-04" }, "cut day"],
		[{ cutDate: "2026-12-10" }, "past date"],
		[{ cutDate: "2026-11-05" }, "most recent cut"],
		[{ noInterestPayment: 12500 }, "noInterestPayment cannot exceed"],
		[{ minPayment: 12000 }, "minPayment cannot exceed"],
		[{ statementBalance: 0, noInterestPayment: 0, minPayment: 10 }, "minPayment must be 0"],
		[{ paymentDueDate: "2027-01-05" }, "before the next cut"],
		[{ installmentPlans: [laptop({ originalAmount: 20000 })] }, "pending principal"],
		[{ installmentPlans: [laptop({ billedMonths: 12 })] }, "lower than totalMonths"],
		[{ installmentPlans: [laptop({ type: "MSCI" })] }, "required for MSCI"],
		[{ installmentPlans: [laptop({ purchaseDate: "2026-12-06" })] }, "on or before the cut"],
		[
			// 2,000 instead of the French 1,134.72: 12,000 at 24% is paid off by the 7th
			{
				installmentPlans: [laptop({ type: "MSCI", interestRate: 0.24, monthlyAmount: 2000 })],
			},
			"pays the plan off before its last installment",
		],
		[
			// MSI bills the stored mensualidad: 12 × 1,050 = 12,600 would over-bill 12,000 by 600
			{ installmentPlans: [laptop({ monthlyAmount: 1050 })] },
			"must match originalAmount",
		],
		[
			// 12 × 950 = 11,400 would leave 600 of the purchase never billed
			{ installmentPlans: [laptop({ monthlyAmount: 950 })] },
			"must match originalAmount",
		],
	])("rejects %j", async (input, message) => {
		await expect(importStatement(input)).rejects.toThrow(message);
		expect(db.tables.cardStatement).toHaveLength(0);
	});

	it.each([
		// bank-rounded 10,000 / 12: 12 × 833.34 = 10,000.08, within 12 × 0.01
		["a bank-rounded mensualidad", { originalAmount: 10000, monthlyAmount: 833.34 }, 833.34],
		// 0.12 / 24 rounds to 0.01: 24 × 0.01 = 0.24, 0.12 off, within 24 × 0.01
		[
			"a tiny purchase with a computed mensualidad",
			{ originalAmount: 0.12, totalMonths: 24 },
			0.01,
		],
	])("accepts an MSI plan with %s", async (_label, over, monthly) => {
		await importStatement({ installmentPlans: [laptop(over)] });

		expect(Number(db.tables.installmentPlan[0].monthlyAmount)).toBe(monthly);
	});

	it("without paymentDate, a card registered after the due date still paid on time", async () => {
		await importStatement({ paidAmount: 11500, paymentDueDate: "2026-12-08" });
		await generateAt(db, h, card.accountId, NEXT_CUT_READ);

		const payment = db.tables.transaction.find((t) => t.type === "INCOME") as Row;
		expect(payment.date).toEqual(new Date(2026, 11, 8, 12));
		expect(new Decimal(db.tables.cardStatement[1].interestAmount as Decimal).toFixed(2)).toBe(
			"0.00",
		);
	});

	it("debt below statementBalance − paidAmount is extra credit to the statement", async () => {
		const imported = await importStatement({ statementBalance: 16000, noInterestPayment: 15500 });

		expect(Number(imported.paidAmount)).toBe(1000);
		expect(Number(imported.remainingBalance)).toBe(14500);
		expect(imported.isPaid).toBe(false);
		expect(db.tables.transaction.map((t) => [t.type, Number(t.amount), t.description])).toEqual([
			["EXPENSE", 16000, "Balance at last cut"],
			["INCOME", 1000, "Payment registered at card import"],
		]);
		expect(db.balance(card.accountId)).toBe("15000.00");
	});

	it("extra credit above the PNGI caps paidAmount and keeps the full row", async () => {
		const imported = await importStatement({
			statementBalance: 16000,
			noInterestPayment: 500,
			minPayment: 100,
			paidAmount: 200,
		});

		expect(imported).toMatchObject({ isPaid: true });
		expect(Number(imported.paidAmount)).toBe(500);
		expect(Number(imported.remainingBalance)).toBe(0);
		const credit = db.tables.transaction.filter((t) => t.type === "INCOME");
		expect(credit.map((t) => Number(t.amount))).toEqual([1000]); // 200 paid + 800 extra credit
		expect(netCardDebtDelta(cardRows(), card.accountId).toFixed(2)).toBe("15000.00");
	});

	it("rejects an account with movements on or before the cut", async () => {
		db.expense(card.accountId, 100, new Date(2026, 11, 1));
		await expect(importStatement({})).rejects.toThrow("movements on or before the cut");
	});

	it("without an import, the first statement after an opening balance is estimated", async () => {
		await generateAt(db, h, card.accountId, NEXT_CUT_READ);

		const [first] = db.tables.cardStatement;
		expect(first.isEstimated).toBe(true);
		expect(new Decimal(first.interestAmount as Decimal).toFixed(2)).toBe("0.00");
	});

	it("backfill keeps the imported statement and recomputes nothing else", async () => {
		await importStatement({ paidAmount: 5000, paymentDate: "2026-12-08" });
		const payment = db.payment(card.accountId, 1000, new Date(2026, 11, 20));
		await inTx(db, (tx) =>
			h.transactions.applyPaymentToStatement(tx, {
				id: payment.id,
				date: payment.date as Date,
				amount: 1000,
				destinationAccountId: card.accountId,
			}),
		);
		expect(Number(db.tables.cardStatement[0].paidAmount)).toBe(6000);
		await generateAt(db, h, card.accountId, NEXT_CUT_READ);
		const expected = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.statementsChanged).toBe(0);
		expect(view(db)).toEqual(expected);
	});

	// ─── Running MSI/MSCI plans at the imported cut ───

	const linkedNet = (statementId: string) =>
		netCardDebtDelta(
			cardRows().filter((t) => (t as unknown as Row).statementId === statementId),
			card.accountId,
		).toFixed(2);

	it("imports running plans: linked rows net to statementBalance, balance unchanged", async () => {
		const msci = laptop({ description: "Phone", type: "MSCI", originalAmount: 6000 });
		Object.assign(msci, { totalMonths: 6, billedMonths: 2, interestRate: 0.12 });
		const imported = await importStatement({
			statementBalance: 16000,
			installmentPlans: [laptop(), msci],
		});

		expect(db.balance(card.accountId)).toBe("15000.00");
		expect(netCardDebtDelta(cardRows(), card.accountId).toFixed(2)).toBe("15000.00");
		expect(linkedNet(imported.id)).toBe("16000.00");
		const linked = db.tables.transaction.filter((t) => t.statementId === imported.id);
		expect(linked.map((t) => [t.type, Number(t.amount), t.description])).toEqual([
			// 16,000 − 9,000 MSI pending − 4,039.67 MSCI pending (French balance after 2 of 6)
			["EXPENSE", 2960.33, "Balance at last cut"],
			["EXPENSE", 12000, "Laptop"],
			["EXPENSE", 6000, "Phone"],
			["INCOME", 4960.33, "Installments billed before card import"], // 3,000 + 1,960.33
		]);
		expect(
			db.tables.installmentPlan.map((p) => [
				p.currentMonth,
				p.importedMonths,
				Number(p.monthlyAmount),
				p.interestRate === null ? null : Number(p.interestRate),
				p.amortization,
			]),
		).toEqual([
			[3, 3, 1000, null, "FRENCH"],
			// same French payment as purchases: 6,000 at 12% annual (1% monthly) over 6
			[2, 2, 1035.29, 0.12, "FRENCH"],
		]);
	});

	it("unpaid imported PNGI: interest only on revolving debt, next installment is 4/12", async () => {
		await importStatement({
			statementBalance: 12000,
			noInterestPayment: 3000,
			minPayment: 300,
			installmentPlans: [laptop()],
		});
		await generateAt(db, h, card.accountId, NEXT_CUT_READ);

		const next = db.tables.cardStatement[1];
		// Without the 9,000 financed: Dec 6-9 × 3,000 + Dec 10 - Jan 5 (27 days) × 6,000
		// = 174,000 × 0.36 / 360 = 174.00 pre-IVA; × 1.16 = 201.84
		expect(new Decimal(next.interestAmount as Decimal).toFixed(2)).toBe("201.84");
		// PNGI = 6,000 revolving + 201.84 interest + 1,000 mensualidad
		expect(new Decimal(next.noInterestPayment as Decimal).toFixed(2)).toBe("7201.84");
		const installment = db.tables.transaction.find((t) => t.type === "INSTALLMENT") as Row;
		expect(installment).toMatchObject({ installmentNumber: 4, description: "Laptop (4/12)" });
		expect(installment.statementId).toBe(next.id);
		expect(db.tables.installmentPlan[0]).toMatchObject({ currentMonth: 4, status: "ACTIVE" });
	});

	it("a plan with one installment left bills it at the next cut and completes", async () => {
		await importStatement({ installmentPlans: [laptop({ billedMonths: 11 })] });
		await generateAt(db, h, card.accountId, NEXT_CUT_READ);

		const installment = db.tables.transaction.find((t) => t.type === "INSTALLMENT") as Row;
		expect(installment.installmentNumber).toBe(12);
		expect(db.tables.installmentPlan[0]).toMatchObject({ currentMonth: 12, status: "COMPLETED" });
	});

	it("backfill shows no diffs after an import with plans and one generated statement", async () => {
		await importStatement({
			statementBalance: 12000,
			noInterestPayment: 3000,
			minPayment: 300,
			installmentPlans: [laptop()],
		});
		await generateAt(db, h, card.accountId, NEXT_CUT_READ);
		const expected = view(db);

		const summary = await h.backfill.run({ apply: true });

		expect(summary.statementsChanged).toBe(0);
		expect(view(db)).toEqual(expected);
	});
});
