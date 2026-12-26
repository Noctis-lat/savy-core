import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { FakeDb, type Row, seedCard } from "../card-statements/testing/fake-db";
import { CreditCalculationService } from "../credit-cards/calculations/credit-calculation.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { UserTransactionType } from "../transactions/dto/transaction.dto";
import { TransactionsService } from "../transactions/transactions.service";
import { CreditBalanceService } from "./credit-balance.service";

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

const PROFILE_ID = "profile-1";
const DEBIT = "acc-debit";

/**
 * Credit balance refund over the in-memory Prisma fake with the real refund,
 * transaction and statement generation services: the refund of an overpayment must
 * never be read as a cash advance by the next cut. Fixture dates are process-local.
 */
async function buildHarness(db: FakeDb) {
	const moduleRef = await Test.createTestingModule({
		providers: [
			CreditBalanceService,
			StatementGenerationService,
			TransactionsService,
			CreditCalculationService,
			{ provide: PrismaService, useValue: db.client() },
			{ provide: ConfigService, useValue: { get: () => undefined } },
		],
	}).compile();
	return {
		refunds: moduleRef.get(CreditBalanceService),
		generation: moduleRef.get(StatementGenerationService),
		transactions: moduleRef.get(TransactionsService),
	};
}

/** Generates the card's pending statements with the clock pinned to `now`. */
function generateAt(db: FakeDb, h: Harness, accountId: string, now: Date): Promise<unknown> {
	const run = db.client().$transaction as (cb: (tx: Tx) => Promise<unknown>) => Promise<unknown>;
	return at(now, () => run((tx) => h.generation.generateForAccount(tx, accountId)));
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

type Harness = Awaited<ReturnType<typeof buildHarness>>;

describe("Credit balance refund → next cut (integration)", () => {
	let db: FakeDb;
	let h: Harness;
	let card: { id: string; accountId: string };

	beforeEach(async () => {
		db = new FakeDb();
		card = seedCard(db, "card-cb");
		const cardRow = db.tables.creditCard.find((c) => c.id === card.id) as Row;
		// 6.5% cash-advance fee: any amount drawn from the line would post a fee row
		Object.assign(cardRow, {
			cashAdvanceFeeRate: new Decimal("0.065"),
			overLimitTolerance: new Decimal(0),
		});
		Object.assign(db.tables.account.find((a) => a.id === card.accountId) as Row, {
			isActive: true,
		});
		db.tables.account.push({
			id: DEBIT,
			profileId: PROFILE_ID,
			type: "DEBIT",
			isActive: true,
			balance: new Decimal(5000),
		});
		h = await buildHarness(db);

		// Sep 16 – Oct 15 statement: 1000 of purchases
		db.expense(card.accountId, 1000, new Date(2026, 8, 20, 12));
		await generateAt(db, h, card.accountId, new Date(2026, 9, 16, 9));
	});

	const overpay = (date: Date) =>
		at(date, () =>
			h.transactions.create(PROFILE_ID, {
				type: UserTransactionType.PAYMENT,
				accountId: DEBIT,
				destinationAccountId: card.accountId,
				amount: 1500,
				date: date.toISOString(),
			}),
		);

	it.each([
		["a payment days before", new Date(2026, 9, 20, 12), 0],
		["a payment at the same instant", new Date(2026, 9, 25, 12), 1],
	])(
		"refunding the full credit balance after %s accrues no cash-advance interest or fee",
		async (_label, paymentDate, refundOffsetMs) => {
			const refundAt = new Date(2026, 9, 25, 12);
			await overpay(paymentDate);
			expect(db.balance(card.accountId)).toBe("-500.00");

			const result = await at(refundAt, () =>
				h.refunds.refund(card.id, PROFILE_ID, { amount: 500, destinationAccountId: DEBIT }),
			);
			expect(result.transaction.date).toEqual(new Date(refundAt.getTime() + refundOffsetMs));
			expect(result.card.creditBalance).toBe(0);
			expect(db.balance(card.accountId)).toBe("0.00");

			// Oct 16 – Nov 15 cut: the previous PNGI was paid on time, so only cash
			// advances could accrue interest, and the refund drew nothing from the line
			await generateAt(db, h, card.accountId, new Date(2026, 10, 16, 9));
			const cut = db.tables.cardStatement.find(
				(s) => (s.periodStart as Date).getTime() === new Date(2026, 9, 16).getTime(),
			);
			expect(cut).toBeDefined();
			expect(new Decimal(cut?.interestAmount as Decimal).toNumber()).toBe(0);
			expect(new Decimal(cut?.balance as Decimal).toNumber()).toBe(0);
			expect(db.tables.transaction.filter((t) => t.commissionType === "CASH_ADVANCE")).toEqual([]);
			expect(db.tables.transaction.filter((t) => t.commissionType === "INTEREST_CHARGE")).toEqual(
				[],
			);
		},
	);
});
