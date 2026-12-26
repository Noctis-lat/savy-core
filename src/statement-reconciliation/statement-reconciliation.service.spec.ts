import { BadRequestException, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { FakeDb, PROCESS_TZ, type Row, seedCard } from "../card-statements/testing/fake-db";
import { CreditCalculationService } from "../credit-cards/calculations/credit-calculation.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { UpsertStatementReconciliationDto } from "./dto/statement-reconciliation.dto";
import { StatementReconciliationService } from "./statement-reconciliation.service";

const Decimal = Prisma.Decimal;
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
			CreditCalculationService,
			{ provide: PrismaService, useValue: db.client() },
			{ provide: ConfigService, useValue: { get: () => undefined } },
		],
	}).compile();
	return {
		reconciliation: moduleRef.get(StatementReconciliationService),
		generation: moduleRef.get(StatementGenerationService),
	};
}

type Harness = Awaited<ReturnType<typeof buildHarness>>;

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
