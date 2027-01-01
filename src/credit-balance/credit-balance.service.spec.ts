import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { CreditCalculationService } from "../credit-cards/calculations/credit-calculation.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { TransactionsService } from "../transactions/transactions.service";
import { CreditBalanceService } from "./credit-balance.service";
import { RefundCreditBalanceDto } from "./dto/credit-balance.dto";

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

const PROFILE = "profile-1";
const TIME_ZONE = "America/Mexico_City";
/** Dec 26, 2026 12:00 in Mexico City. */
const NOW = new Date("2026-12-26T18:00:00.000Z");
const CARD_ACCOUNT = "acct-card";

interface FakeAccount {
	id: string;
	profileId: string;
	type: string;
	isActive: boolean;
	balance: Decimal;
}

interface FakeTransaction {
	id: string;
	accountId: string;
	destinationAccountId: string | null;
	type: string;
	amount: Decimal;
	description: string | null;
	date: Date;
	commissionType: string | null;
	parentTransactionId: string | null;
	createdAt: Date;
}

function account(
	id: string,
	type: string,
	balance: number,
	over: Partial<FakeAccount> = {},
): FakeAccount {
	return {
		id,
		profileId: PROFILE,
		type,
		isActive: true,
		balance: new Decimal(balance),
		...over,
	};
}

/**
 * In-memory Prisma transaction client: enough of the API for the refund and the real
 * TransactionsService.createWithin, so balances, the TRANSFER and any fee row are the
 * ones the production code writes.
 */
function makeFakeDb(cardBalance: number) {
	const accounts = new Map<string, FakeAccount>(
		[
			account(CARD_ACCOUNT, "CREDIT", cardBalance),
			account("acct-debit", "DEBIT", 500),
			account("acct-cash", "CASH", 0),
			account("acct-other-card", "CREDIT", 0),
			account("acct-loan", "LOAN", 20000),
			account("acct-inactive", "DEBIT", 0, { isActive: false }),
			account("acct-foreign", "DEBIT", 0, { profileId: "profile-2" }),
		].map((a) => [a.id, a]),
	);
	const card = {
		id: "card-1",
		accountId: CARD_ACCOUNT,
		isActive: true,
		creditLimit: new Decimal(10000),
		overLimitTolerance: new Decimal(0),
		cashAdvanceFeeRate: new Decimal("0.03"),
	};
	const transactions: FakeTransaction[] = [];
	const calls: string[] = [];

	const tx = {
		$queryRaw: jest.fn(async (sql: TemplateStringsArray, ...values: unknown[]) => {
			calls.push(`lock:${sql.join("?")}:${values.join(",")}`);
			return [];
		}),
		creditCard: {
			findFirst: jest.fn(async (args: { where: Record<string, unknown> }) => {
				const where = args.where;
				if (where.id !== undefined) {
					const owner = (where.account as { profileId: string }).profileId;
					if (where.id !== card.id || accounts.get(card.accountId)?.profileId !== owner) {
						return null;
					}
					return { ...card, account: { profile: { timezone: TIME_ZONE } } };
				}
				if (where.accountId !== card.accountId) return null;
				if (where.isActive === true && !card.isActive) return null;
				return { ...card };
			}),
		},
		account: {
			findFirst: jest.fn(async (args: { where: { id: string; profileId: string } }) => {
				const found = accounts.get(args.where.id);
				return found && found.profileId === args.where.profileId ? { ...found } : null;
			}),
			findUniqueOrThrow: jest.fn(async (args: { where: { id: string } }) => {
				calls.push("read-balance");
				const found = accounts.get(args.where.id);
				if (!found) throw new Error("not found");
				return { balance: found.balance };
			}),
			update: jest.fn(
				async (args: {
					where: { id: string };
					data: { balance: { increment?: number; decrement?: number } };
				}) => {
					const found = accounts.get(args.where.id);
					if (!found) throw new Error("not found");
					const { increment, decrement } = args.data.balance;
					found.balance = found.balance.add(increment ?? 0).sub(decrement ?? 0);
					return { ...found };
				},
			),
		},
		transaction: {
			create: jest.fn(async (args: { data: Record<string, unknown> }) => {
				const data = args.data;
				const row: FakeTransaction = {
					id: `tx-${transactions.length + 1}`,
					accountId: data.accountId as string,
					destinationAccountId: (data.destinationAccountId as string | null) ?? null,
					type: data.type as string,
					amount: new Decimal(data.amount as number),
					description: (data.description as string | undefined) ?? null,
					date: data.date as Date,
					commissionType: (data.commissionType as string | null) ?? null,
					parentTransactionId: (data.parentTransactionId as string | undefined) ?? null,
					createdAt: NOW,
				};
				transactions.push(row);
				return row;
			}),
			// Latest movement of the card (the refund date lookup)
			findFirst: jest.fn(async (args: { where: { OR: Array<Record<string, string>> } }) => {
				calls.push("latest-movement");
				const own = transactions.filter((t) =>
					args.where.OR.some(
						(c) =>
							(c.accountId !== undefined && t.accountId === c.accountId) ||
							(c.destinationAccountId !== undefined &&
								t.destinationAccountId === c.destinationAccountId),
					),
				);
				own.sort((a, b) => b.date.getTime() - a.date.getTime());
				return own[0] ? { date: own[0].date } : null;
			}),
		},
		category: { findFirst: jest.fn() },
	};
	const prisma = {
		$transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
	};
	return {
		tx,
		prisma,
		accounts,
		card,
		transactions,
		calls,
		/** Seeds an existing card movement (no balance effect). */
		seedMovement: (date: Date, over: Partial<FakeTransaction> = {}) => {
			transactions.push({
				id: `seed-${transactions.length + 1}`,
				accountId: "acct-debit",
				destinationAccountId: CARD_ACCOUNT,
				type: "PAYMENT",
				amount: new Decimal(100),
				description: null,
				date,
				commissionType: null,
				parentTransactionId: null,
				createdAt: NOW,
				...over,
			});
		},
	};
}

describe("CreditBalanceService.refund", () => {
	let db: ReturnType<typeof makeFakeDb>;
	let generation: { generateForAccount: jest.Mock };
	let service: CreditBalanceService;

	async function setup(cardBalance: number) {
		db = makeFakeDb(cardBalance);
		generation = {
			generateForAccount: jest.fn(async () => {
				db.calls.push("generate");
			}),
		};
		const moduleRef = await Test.createTestingModule({
			providers: [
				CreditBalanceService,
				TransactionsService,
				CreditCalculationService,
				{ provide: PrismaService, useValue: db.prisma },
				{ provide: StatementGenerationService, useValue: generation },
			],
		}).compile();
		service = moduleRef.get(CreditBalanceService);
	}

	beforeEach(() => {
		jest.useFakeTimers().setSystemTime(NOW);
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	const balanceOf = (id: string) => db.accounts.get(id)?.balance.toNumber();

	it("transfers the credit balance once, with no cash-advance fee", async () => {
		await setup(-1000);

		const result = await service.refund("card-1", PROFILE, {
			amount: 600,
			destinationAccountId: "acct-debit",
		});

		// Balances moved once: the card toward 0, the destination up
		expect(balanceOf(CARD_ACCOUNT)).toBe(-400);
		expect(balanceOf("acct-debit")).toBe(1100);
		expect(db.tx.account.update).toHaveBeenCalledTimes(2);
		// A single TRANSFER and no CASH_ADVANCE fee row (nothing drawn from the credit line)
		expect(db.transactions).toHaveLength(1);
		expect(db.transactions[0]).toMatchObject({
			type: "TRANSFER",
			accountId: CARD_ACCOUNT,
			destinationAccountId: "acct-debit",
			description: "Credit balance refund",
			date: NOW,
		});
		expect(db.transactions.some((t) => t.commissionType === "CASH_ADVANCE")).toBe(false);
		expect(result).toEqual({
			transaction: {
				id: "tx-1",
				accountId: CARD_ACCOUNT,
				destinationAccountId: "acct-debit",
				type: "TRANSFER",
				amount: 600,
				description: "Credit balance refund",
				date: NOW,
				createdAt: NOW,
			},
			card: {
				id: "card-1",
				currentBalance: -400,
				debt: 0,
				creditBalance: 400,
				availableCredit: 10400,
			},
		});
	});

	it("refunds the whole credit balance to a CASH account, leaving the card at 0 with no fee", async () => {
		await setup(-1000);

		const result = await service.refund("card-1", PROFILE, {
			amount: 1000,
			destinationAccountId: "acct-cash",
			description: "Refund to wallet",
		});

		expect(balanceOf(CARD_ACCOUNT)).toBe(0);
		expect(balanceOf("acct-cash")).toBe(1000);
		expect(db.transactions).toHaveLength(1);
		expect(db.transactions[0].description).toBe("Refund to wallet");
		expect(result.card).toEqual({
			id: "card-1",
			currentBalance: 0,
			debt: 0,
			creditBalance: 0,
			availableCredit: 10000,
		});
	});

	it("locks the card account and generates pending statements before reading the balance", async () => {
		await setup(-100000);
		// A pending cut posts 10,000 cents of fees: only 90,000 cents of credit are left
		generation.generateForAccount.mockImplementation(async () => {
			db.calls.push("generate");
			const card = db.accounts.get(CARD_ACCOUNT);
			if (card) card.balance = card.balance.add(10000);
		});

		await expect(
			service.refund("card-1", PROFILE, { amount: 95000, destinationAccountId: "acct-debit" }),
		).rejects.toThrow("at most $900.00 can be refunded");

		expect(generation.generateForAccount).toHaveBeenCalledWith(db.tx, CARD_ACCOUNT);
		expect(db.calls).toEqual([
			`lock:SELECT id FROM accounts WHERE id = ? FOR UPDATE:${CARD_ACCOUNT}`,
			"generate",
			"latest-movement",
			"read-balance",
		]);
		expect(db.transactions).toHaveLength(0);
	});

	it("rejects an amount above the credit balance", async () => {
		await setup(-1000);

		await expect(
			service.refund("card-1", PROFILE, { amount: 1001, destinationAccountId: "acct-debit" }),
		).rejects.toThrow("at most $10.00 can be refunded");
		expect(db.transactions).toHaveLength(0);
		expect(balanceOf(CARD_ACCOUNT)).toBe(-1000);
	});

	it("rejects a refund when the card has no credit balance", async () => {
		await setup(2500);

		await expect(
			service.refund("card-1", PROFILE, { amount: 1, destinationAccountId: "acct-debit" }),
		).rejects.toThrow("at most $0.00 can be refunded");
	});

	it.each([
		["a CREDIT account", "acct-other-card", BadRequestException],
		["a LOAN account", "acct-loan", BadRequestException],
		["an inactive account", "acct-inactive", BadRequestException],
		["an account of another profile", "acct-foreign", NotFoundException],
		["a missing account", "acct-missing", NotFoundException],
	])("rejects %s as destination", async (_label, destinationAccountId, error) => {
		await setup(-1000);

		await expect(
			service.refund("card-1", PROFILE, { amount: 100, destinationAccountId }),
		).rejects.toThrow(error);
		expect(generation.generateForAccount).not.toHaveBeenCalled();
		expect(db.transactions).toHaveLength(0);
	});

	it("rejects an inactive card", async () => {
		await setup(-1000);
		db.card.isActive = false;

		await expect(
			service.refund("card-1", PROFILE, { amount: 100, destinationAccountId: "acct-debit" }),
		).rejects.toThrow("Reactivate the card first");
		expect(db.transactions).toHaveLength(0);
	});

	it("returns 404 for a card of another profile", async () => {
		await setup(-1000);

		await expect(
			service.refund("card-1", "profile-2", { amount: 100, destinationAccountId: "acct-debit" }),
		).rejects.toThrow(NotFoundException);
	});

	it("dates the refund at the current instant when every card movement is earlier", async () => {
		await setup(-1000);
		db.seedMovement(new Date(NOW.getTime() - 1));
		// A movement of another account dated later does not move the refund
		db.seedMovement(new Date(NOW.getTime() + 60_000), {
			accountId: "acct-debit",
			destinationAccountId: "acct-other-card",
		});

		const result = await service.refund("card-1", PROFILE, {
			amount: 100,
			destinationAccountId: "acct-debit",
		});

		expect(result.transaction.date).toEqual(NOW);
	});

	it.each([
		["at the same instant", 0, 1],
		["dated later today", 3_600_000, 3_600_001],
	])(
		"dates the refund 1 ms after a card movement %s",
		async (_label, movementOffset, refundOffset) => {
			await setup(-1000);
			db.seedMovement(new Date(NOW.getTime() + movementOffset));
			// The card as origin also counts (e.g. an earlier refund of the same instant)
			db.seedMovement(new Date(NOW.getTime() - 5), {
				accountId: CARD_ACCOUNT,
				destinationAccountId: "acct-cash",
				type: "TRANSFER",
			});

			const result = await service.refund("card-1", PROFILE, {
				amount: 100,
				destinationAccountId: "acct-debit",
			});

			const expected = new Date(NOW.getTime() + refundOffset);
			expect(result.transaction.date).toEqual(expected);
			expect(db.transactions.at(-1)?.date).toEqual(expected);
		},
	);
});

describe("RefundCreditBalanceDto validation", () => {
	const errorsOf = async (body: Record<string, unknown>) =>
		(await validate(plainToInstance(RefundCreditBalanceDto, body))).map((e) => e.property);

	it("accepts a positive amount of integer cents and a destination", async () => {
		expect(await errorsOf({ amount: 120050, destinationAccountId: "acct-1" })).toEqual([]);
	});

	it("rejects a zero, negative or fractional amount of cents", async () => {
		expect(await errorsOf({ amount: 0, destinationAccountId: "acct-1" })).toEqual(["amount"]);
		expect(await errorsOf({ amount: -5, destinationAccountId: "acct-1" })).toEqual(["amount"]);
		expect(await errorsOf({ amount: 10.5, destinationAccountId: "acct-1" })).toEqual(["amount"]);
		expect(await errorsOf({ amount: 1.005, destinationAccountId: "acct-1" })).toEqual(["amount"]);
	});

	it("requires a destination", async () => {
		expect(await errorsOf({ amount: 1 })).toEqual(["destinationAccountId"]);
	});

	it("rejects a date: the refund is always dated now (forbidNonWhitelisted → 400)", async () => {
		const errors = await validate(
			plainToInstance(RefundCreditBalanceDto, {
				amount: 1,
				destinationAccountId: "a",
				date: "2026-12-20T12:00:00.000Z",
			}),
			{ whitelist: true, forbidNonWhitelisted: true },
		);
		expect(errors.map((e) => [e.property, Object.keys(e.constraints ?? {})])).toEqual([
			["date", ["whitelistValidation"]],
		]);
	});
});
