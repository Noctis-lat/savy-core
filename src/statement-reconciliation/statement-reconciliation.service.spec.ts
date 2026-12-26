import { BadRequestException, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { StatementBackfillService } from "../card-statements/statement-backfill.service";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { computeStatementStatus } from "../card-statements/statement-status.util";
import { FakeDb, PROCESS_TZ, type Row, seedCard } from "../card-statements/testing/fake-db";
import { CreditCalculationService } from "../credit-cards/calculations/credit-calculation.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { TransactionsService } from "../transactions/transactions.service";
import type { UpsertStatementReconciliationDto } from "./dto/statement-reconciliation.dto";
import { StatementReconciliationService } from "./statement-reconciliation.service";

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

/**
 * Statement reconciliation over the in-memory Prisma fake, with statements generated
 * by the real generation math. Fixture dates are process-local, like the profile.
 */
async function buildHarness(db: FakeDb) {
	const moduleRef = await Test.createTestingModule({
		providers: [
			StatementReconciliationService,
			StatementGenerationService,
			StatementBackfillService,
			TransactionsService,
			CreditCalculationService,
			{ provide: PrismaService, useValue: db.client() },
			{ provide: ConfigService, useValue: { get: () => undefined } },
		],
	}).compile();
	return {
		reconciliation: moduleRef.get(StatementReconciliationService),
		generation: moduleRef.get(StatementGenerationService),
		backfill: moduleRef.get(StatementBackfillService),
		transactions: moduleRef.get(TransactionsService),
	};
}

type Harness = Awaited<ReturnType<typeof buildHarness>>;

function inTx(db: FakeDb, cb: (tx: Tx) => Promise<unknown>): Promise<unknown> {
	const run = db.client().$transaction as (cb: (tx: Tx) => Promise<unknown>) => Promise<unknown>;
	return run(cb);
}

/** Runs `fn` with the clock pinned to `now`. */
async function at<T>(now: Date, fn: () => Promise<T>): Promise<T> {
	const realNow = Date.now;
	Date.now = jest.fn(() => now.getTime());
	try {
		return await fn();
	} finally {
		Date.now = realNow;
	}
}

function generateAt(db: FakeDb, h: Harness, accountId: string, now: Date): Promise<unknown> {
	return at(now, () => inTx(db, (tx) => h.generation.generateForAccount(tx, accountId)));
}

/** Records a card PAYMENT and applies it with the real routine, like the API does. */
async function pay(db: FakeDb, h: Harness, accountId: string, amount: number, date: Date) {
	const payment = db.payment(accountId, amount, date);
	await inTx(db, (tx) =>
		h.transactions.applyPaymentToStatement(tx, {
			id: payment.id,
			date,
			amount,
			destinationAccountId: accountId,
		}),
	);
	return payment;
}

const money = (value: unknown) => new Decimal(value as Decimal).toFixed(2);

const PROFILE_ID = "profile-1";

/** Bank figures of the Sep 16 – Oct 15, 2026 cut (computed: 3500 / 3500 / 250, due Nov 4). */
const bankFigures: UpsertStatementReconciliationDto = {
	balance: 3650,
	noInterestPayment: 3400,
	minPayment: 300,
	paymentDueDate: "2026-11-05",
	interestAmount: 10,
	interestIva: 1.6,
	fees: 150,
	notes: "Bank charged a fee",
};

describe("StatementReconciliationService (record bank figures)", () => {
	let db: FakeDb;
	let h: Harness;
	let card: { id: string; accountId: string };
	let statement: Row;

	beforeEach(async () => {
		db = new FakeDb();
		card = seedCard(db, "card-r");
		h = await buildHarness(db);
		db.expense(card.accountId, 1000, new Date(2026, 8, 20));
		db.expense(card.accountId, 2500, new Date(2026, 9, 1));
		await generateAt(db, h, card.accountId, new Date(2026, 9, 16));
		[statement] = db.tables.cardStatement;
	});

	const upsert = (dto: UpsertStatementReconciliationDto = bankFigures, id = statement.id) =>
		h.reconciliation.upsert(id, PROFILE_ID, dto, PROCESS_TZ);

	it("records the bank figures with a snapshot of the computed figures and their differences", async () => {
		const result = await upsert();

		expect(result.statementId).toBe(statement.id);
		expect(result.bank).toEqual({
			balance: 3650,
			noInterestPayment: 3400,
			minPayment: 300,
			paymentDueDate: new Date(2026, 10, 5),
			interestAmount: 10,
			interestIva: 1.6,
			fees: 150,
		});
		expect(result.computed).toEqual({
			balance: 3500,
			noInterestPayment: 3500,
			minPayment: 250,
			paymentDueDate: new Date(2026, 10, 4),
			interestAmount: 0,
		});
		expect(result.differences).toEqual({
			balance: 150,
			noInterestPayment: -100,
			minPayment: 50,
			paymentDueDays: 1,
			interestAmount: 11.6,
		});
		expect(result).toMatchObject({
			notes: "Bank charged a fee",
			isAdopted: false,
			adoptedAt: null,
		});
		expect(db.tables.statementReconciliation).toHaveLength(1);
	});

	it("never adjusts the statement or the card balance", async () => {
		const before = { ...statement };
		const balance = db.balance(card.accountId);

		await upsert();

		expect(db.tables.cardStatement[0]).toEqual(before);
		expect(db.balance(card.accountId)).toBe(balance);
	});

	it("replacing the bank figures keeps the original snapshot and clears omitted figures", async () => {
		await upsert();
		// The statement changes afterwards (e.g. the backfill recomputes it)
		statement.balance = new Decimal(3600);

		const result = await upsert({
			balance: 3500,
			noInterestPayment: 3500,
			minPayment: 250,
			paymentDueDate: "2026-11-04",
		});

		expect(result.computed.balance).toBe(3500);
		expect(result.differences).toEqual({
			balance: 0,
			noInterestPayment: 0,
			minPayment: 0,
			paymentDueDays: 0,
			interestAmount: null,
		});
		expect(result.bank).toMatchObject({ interestAmount: null, interestIva: null, fees: null });
		expect(result.notes).toBeNull();
		expect(db.tables.statementReconciliation).toHaveLength(1);
	});

	it("returns the recorded reconciliation and 404 when there is none", async () => {
		await expect(h.reconciliation.findOne(statement.id, PROFILE_ID)).rejects.toThrow(
			NotFoundException,
		);
		await upsert();

		const found = await h.reconciliation.findOne(statement.id, PROFILE_ID, PROCESS_TZ);

		expect(found.differences.balance).toBe(150);
	});

	it("404 for a statement of another profile", async () => {
		await expect(h.reconciliation.upsert(statement.id, "other", bankFigures)).rejects.toThrow(
			NotFoundException,
		);
		await upsert();
		await expect(h.reconciliation.findOne(statement.id, "other")).rejects.toThrow(
			NotFoundException,
		);
		await expect(h.reconciliation.remove(statement.id, "other")).rejects.toThrow(NotFoundException);
	});

	it.each([
		["imported", { isImported: true }],
		["inactive", { isActive: false }],
		["manual (not generated)", { isGenerated: false }],
	])("rejects an %s statement", async (_label, patch) => {
		Object.assign(statement, patch);

		await expect(upsert()).rejects.toThrow(BadRequestException);
		expect(db.tables.statementReconciliation).toHaveLength(0);
	});

	it.each([
		["on the cut", "2026-10-15"],
		["on the next cut", "2026-11-15"],
		["not a real date", "2026-02-30"],
	])("rejects a due date %s", async (_label, paymentDueDate) => {
		await expect(upsert({ ...bankFigures, paymentDueDate })).rejects.toThrow(BadRequestException);
	});

	it("rejects replacing or deleting adopted figures (undo first)", async () => {
		await upsert();
		db.tables.statementReconciliation[0].adoptedAt = new Date(2026, 9, 20);

		await expect(upsert()).rejects.toThrow(BadRequestException);
		await expect(h.reconciliation.remove(statement.id, PROFILE_ID)).rejects.toThrow(
			BadRequestException,
		);
		expect(db.tables.statementReconciliation).toHaveLength(1);
	});

	it("deletes figures that are not adopted", async () => {
		await upsert();

		await h.reconciliation.remove(statement.id, PROFILE_ID);

		expect(db.tables.statementReconciliation).toHaveLength(0);
		await expect(h.reconciliation.remove(statement.id, PROFILE_ID)).rejects.toThrow(
			NotFoundException,
		);
	});
});

describe("StatementReconciliationService (adopt the bank figures)", () => {
	const DURING_CYCLE = new Date(2026, 10, 10); // after the Nov 4 due date, before the Nov 15 cut
	let db: FakeDb;
	let h: Harness;
	let card: { id: string; accountId: string };
	let statement: Row;

	/** First cut Oct 15: 3,500 billed (PNGI 3,500, min 250, due Nov 4); 400 after the cut. */
	beforeEach(async () => {
		db = new FakeDb();
		card = seedCard(db, "card-r");
		h = await buildHarness(db);
		db.expense(card.accountId, 1000, new Date(2026, 8, 20));
		db.expense(card.accountId, 2500, new Date(2026, 9, 1));
		db.expense(card.accountId, 400, new Date(2026, 9, 16));
		await generateAt(db, h, card.accountId, new Date(2026, 9, 16));
		[statement] = db.tables.cardStatement;
	});

	const record = (dto: Partial<UpsertStatementReconciliationDto> = {}) =>
		h.reconciliation.upsert(
			statement.id,
			PROFILE_ID,
			{ ...bankFigures, interestAmount: undefined, interestIva: undefined, ...dto },
			PROCESS_TZ,
		);
	const adopt = (now = DURING_CYCLE, id = statement.id) =>
		at(now, () => h.reconciliation.adopt(id, PROFILE_ID, PROCESS_TZ));
	const undo = (now = DURING_CYCLE, id = statement.id) =>
		at(now, () => h.reconciliation.undoAdopt(id, PROFILE_ID, PROCESS_TZ));
	const status = () => computeStatementStatus(statement as never, DURING_CYCLE, PROCESS_TZ);

	it("adopts the bank PNGI, minimum payment and due date and re-applies the payments", async () => {
		const payment = await pay(db, h, card.accountId, 3400, new Date(2026, 9, 25));
		expect(status()).toBe("partial");
		await record({ noInterestPayment: 3400, minPayment: 300, paymentDueDate: "2026-11-05" });
		const balance = db.balance(card.accountId);

		const result = await adopt();

		expect(result.isAdopted).toBe(true);
		expect(result.adoptedAt).toEqual(DURING_CYCLE);
		expect(money(statement.noInterestPayment)).toBe("3400.00");
		expect(money(statement.minPayment)).toBe("300.00");
		expect(statement.paymentDueDate).toEqual(new Date(2026, 10, 5));
		// Balance and interest are never adjusted
		expect(money(statement.balance)).toBe("3500.00");
		expect(money(statement.interestAmount)).toBe("0.00");
		expect(db.balance(card.accountId)).toBe(balance);
		// Payment re-applied against the bank PNGI: partial → paid
		expect(money(statement.paidAmount)).toBe("3400.00");
		expect(money(statement.remainingBalance)).toBe("0.00");
		expect(statement.isPaid).toBe(true);
		expect(status()).toBe("paid");
		const stored = db.tables.transaction.find((t) => t.id === payment.id) as Row;
		expect(stored.appliedStatementId).toBe(statement.id);
		expect(money(stored.appliedPrincipal)).toBe("3400.00");
	});

	it("a higher bank PNGI applies the payments left over once the statement was paid", async () => {
		const first = await pay(db, h, card.accountId, 3500, new Date(2026, 9, 25));
		const extra = await pay(db, h, card.accountId, 200, new Date(2026, 9, 28));
		expect(db.tables.transaction.find((t) => t.id === extra.id)?.appliedStatementId).toBeNull();
		await record({ noInterestPayment: 3600 });

		await adopt();

		const rows = db.tables.transaction;
		expect(money(rows.find((t) => t.id === first.id)?.appliedPrincipal)).toBe("3500.00");
		expect(rows.find((t) => t.id === extra.id)?.appliedStatementId).toBe(statement.id);
		expect(money(rows.find((t) => t.id === extra.id)?.appliedPrincipal)).toBe("100.00");
		expect(money(statement.paidAmount)).toBe("3600.00");
		expect(statement.isPaid).toBe(true);
	});

	it("undo restores the computed figures and re-applies the payments", async () => {
		await pay(db, h, card.accountId, 3400, new Date(2026, 9, 25));
		await record({ noInterestPayment: 3400, minPayment: 300, paymentDueDate: "2026-11-05" });
		await adopt();

		const result = await undo();

		expect(result).toMatchObject({ isAdopted: false, adoptedAt: null });
		expect(money(statement.noInterestPayment)).toBe("3500.00");
		expect(money(statement.minPayment)).toBe("250.00");
		expect(statement.paymentDueDate).toEqual(new Date(2026, 10, 4));
		expect(money(statement.paidAmount)).toBe("3400.00");
		expect(money(statement.remainingBalance)).toBe("100.00");
		expect(statement.isPaid).toBe(false);
		expect(status()).toBe("partial");
		// Not adopted any more: the figures can be replaced and deleted again
		await expect(record({ balance: 3500 })).resolves.toMatchObject({ isAdopted: false });
		await h.reconciliation.remove(statement.id, PROFILE_ID);
	});

	it("rejects adopting twice and undoing figures that are not adopted", async () => {
		await record();
		await expect(undo()).rejects.toThrow(BadRequestException);
		await adopt();
		await expect(adopt()).rejects.toThrow(BadRequestException);
	});

	it("only the latest statement adopts: a passed cut is generated first", async () => {
		await record();

		// Nov 16: the Nov 15 cut is generated inside the request, so Oct 15 is not the latest
		await expect(adopt(new Date(2026, 10, 16))).rejects.toThrow(BadRequestException);

		// The whole request rolled back (the fake restores copies of the rows)
		expect(db.tables.cardStatement).toHaveLength(1);
		expect(db.tables.statementReconciliation[0].adoptedAt).toBeNull();
		expect(money(db.tables.cardStatement[0].noInterestPayment)).toBe("3500.00");

		// Generated by an earlier read, the Nov 15 cut is the latest one
		await generateAt(db, h, card.accountId, new Date(2026, 10, 16));
		await expect(adopt(new Date(2026, 10, 16))).rejects.toThrow(BadRequestException);
	});

	it("rejects an imported statement, and 404 for another profile or without figures", async () => {
		await expect(adopt()).rejects.toThrow(NotFoundException);
		await record();
		await expect(
			at(DURING_CYCLE, () => h.reconciliation.adopt(statement.id, "other", PROCESS_TZ)),
		).rejects.toThrow(NotFoundException);
		// A failed request rolls back by restoring copies of the rows
		db.tables.cardStatement[0].isImported = true;
		await expect(adopt()).rejects.toThrow(BadRequestException);
	});

	describe("next period", () => {
		const NEXT_CUT_READ = new Date(2026, 10, 16);

		it("charges no interest when the on-time payments cover the adopted PNGI", async () => {
			await pay(db, h, card.accountId, 3400, new Date(2026, 9, 25));
			await record({ noInterestPayment: 3400 });
			await adopt();

			await generateAt(db, h, card.accountId, NEXT_CUT_READ);

			const next = db.tables.cardStatement[1];
			expect(money(next.interestAmount)).toBe("0.00");
		});

		it("charges interest with the computed PNGI the same payments did not cover", async () => {
			await pay(db, h, card.accountId, 3400, new Date(2026, 9, 25));

			await generateAt(db, h, card.accountId, NEXT_CUT_READ);

			const next = db.tables.cardStatement[1];
			expect(new Decimal(next.interestAmount as Decimal).gt(0)).toBe(true);
		});

		it("caps the late fee with the adopted minimum payment", async () => {
			Object.assign(db.tables.creditCard[0], { lateFee: new Decimal(400) });
			await pay(db, h, card.accountId, 200, new Date(2026, 9, 25));
			await record({ minPayment: 300 });
			await adopt();

			await generateAt(db, h, card.accountId, NEXT_CUT_READ);

			const fees = db.tables.transaction.filter((t) => t.commissionType === "LATE_PAYMENT");
			// Unpaid minimum = 300 − 200 = 100 (computed: 250 − 200 = 50), + 16% IVA
			expect(fees.map((f) => money(f.amount))).toEqual(["116.00"]);
			// Due day of the adopted date (Nov 5), not the computed one (Nov 4)
			expect(fees[0].date).toEqual(new Date(2026, 10, 5, 23, 59, 59, 999));
		});
	});

	describe("backfill", () => {
		it("keeps the adopted figures, uses them as the previous statement and reports no diffs", async () => {
			await pay(db, h, card.accountId, 3400, new Date(2026, 9, 25));
			await record({ noInterestPayment: 3400, minPayment: 300 });
			await adopt();
			await generateAt(db, h, card.accountId, new Date(2026, 10, 16));
			const snapshot = JSON.stringify(db.tables);

			const summary = await h.backfill.run({ apply: true });

			expect(summary.failures).toEqual([]);
			expect(summary.statementsChanged).toBe(0);
			expect(JSON.stringify(db.tables)).toBe(snapshot);
			expect(money(statement.noInterestPayment)).toBe("3400.00");
			expect(money(db.tables.cardStatement[1].interestAmount)).toBe("0.00");
		});

		it("does not recompute an adopted statement even when its figures are stale", async () => {
			await pay(db, h, card.accountId, 3400, new Date(2026, 9, 25));
			await record({ noInterestPayment: 3400 });
			await adopt();
			statement.balance = new Decimal(9999);

			const summary = await h.backfill.run({ apply: true });

			expect(summary.statementsChanged).toBe(0);
			expect(money(statement.balance)).toBe("9999.00");
			expect(money(statement.paidAmount)).toBe("3400.00");
		});

		it("recomputes a statement whose reconciliation is not adopted", async () => {
			await record();
			statement.minPayment = new Decimal(123);

			const summary = await h.backfill.run({ apply: true });

			expect(summary.statementsChanged).toBe(1);
			expect(money(statement.minPayment)).toBe("250.00");
			// The snapshot stays as recorded
			expect(money(db.tables.statementReconciliation[0].computedMinPayment)).toBe("250.00");
		});
	});
});

describe("TransactionsService.reapplyStatementPayments (integration)", () => {
	let db: FakeDb;
	let h: Harness;
	let card: { id: string; accountId: string };

	beforeEach(async () => {
		db = new FakeDb();
		card = seedCard(db, "card-t");
		h = await buildHarness(db);
		db.expense(card.accountId, 3500, new Date(2026, 9, 1));
		await generateAt(db, h, card.accountId, new Date(2026, 9, 16));
	});

	const applied = () =>
		db.tables.transaction
			.filter((t) => t.type === "PAYMENT")
			.map((t) => ({
				id: t.id,
				appliedStatementId: t.appliedStatementId,
				appliedPrincipal: money(t.appliedPrincipal),
			}));
	const paidState = (s: Row) => ({
		paidAmount: money(s.paidAmount),
		remainingBalance: money(s.remainingBalance),
		isPaid: s.isPaid,
	});

	it("rebuilds the same application as payments recorded one by one, in any order", async () => {
		// Recorded out of date order: the later payment first
		await pay(db, h, card.accountId, 3000, new Date(2026, 9, 28));
		await pay(db, h, card.accountId, 1000, new Date(2026, 9, 20));
		const [statement] = db.tables.cardStatement;
		// One by one: 3000 applied, then 500 of the 1000 (capped at the PNGI)
		expect(applied().map((p) => p.appliedPrincipal)).toEqual(["3000.00", "500.00"]);

		await inTx(db, (tx) => h.transactions.reapplyStatementPayments(tx, statement.id));

		// Oldest first, like the window re-application after a removal: 1000, then 2500
		expect(applied().map((p) => p.appliedPrincipal)).toEqual(["2500.00", "1000.00"]);
		expect(paidState(statement)).toEqual({
			paidAmount: "3500.00",
			remainingBalance: "0.00",
			isPaid: true,
		});
	});

	it("is idempotent and matches the backfill's re-application", async () => {
		await pay(db, h, card.accountId, 1000, new Date(2026, 9, 20));
		await pay(db, h, card.accountId, 1200, new Date(2026, 9, 28));
		const [statement] = db.tables.cardStatement;
		await inTx(db, (tx) => h.transactions.reapplyStatementPayments(tx, statement.id));
		const once = { applied: applied(), state: paidState(statement) };

		await inTx(db, (tx) => h.transactions.reapplyStatementPayments(tx, statement.id));
		expect({ applied: applied(), state: paidState(statement) }).toEqual(once);

		await h.backfill.run({ apply: true });
		const after = db.tables.cardStatement[0];
		expect({ applied: applied(), state: paidState(after) }).toEqual(once);
		expect(once.state).toEqual({
			paidAmount: "2200.00",
			remainingBalance: "1300.00",
			isPaid: false,
		});
	});
});
