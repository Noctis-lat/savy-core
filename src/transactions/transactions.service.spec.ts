import { BadRequestException } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { CreditCalculationService } from "../credit-cards/calculations/credit-calculation.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
	CreateTransactionDto,
	QueryTransactionsDto,
	UpdateTransactionDto,
} from "./dto/transaction.dto";
import { TransactionsService } from "./transactions.service";

const generation = { generateForAccount: jest.fn() };

const Decimal = Prisma.Decimal;

/** Type alias for the DTO's TransactionType enum (not exported from the DTO module). */
type TxType = "INCOME" | "EXPENSE" | "TRANSFER" | "PAYMENT";

describe("TransactionsService", () => {
	let service: TransactionsService;
	let prisma: {
		account: { findMany: jest.Mock };
		transaction: {
			findMany: jest.Mock;
			count: jest.Mock;
			groupBy: jest.Mock;
			aggregate: jest.Mock;
		};
	};

	beforeEach(async () => {
		prisma = {
			account: { findMany: jest.fn().mockResolvedValue([{ id: "a-1" }]) },
			transaction: {
				findMany: jest.fn().mockResolvedValue([]),
				count: jest.fn().mockResolvedValue(0),
				groupBy: jest.fn(),
				aggregate: jest.fn(),
			},
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TransactionsService,
				{ provide: StatementGenerationService, useValue: generation },
				{ provide: PrismaService, useValue: prisma },
				{ provide: CreditCalculationService, useValue: {} },
			],
		}).compile();
		service = module.get(TransactionsService);
	});

	it("applies sortBy and order to the findMany orderBy", async () => {
		await service.findAllByProfile("p1", { sortBy: "amount", order: "asc" });

		const call = prisma.transaction.findMany.mock.calls[0][0];
		expect(call.orderBy).toEqual({ amount: "asc" });
	});

	it("defaults sortBy=date and order=desc", async () => {
		await service.findAllByProfile("p1", {});

		const call = prisma.transaction.findMany.mock.calls[0][0];
		expect(call.orderBy).toEqual({ date: "desc" });
	});

	it("includes totalPages in the result", async () => {
		prisma.transaction.count.mockResolvedValue(120);
		const result = await service.findAllByProfile("p1", { limit: 50 });
		expect(result.totalPages).toBe(3);
	});

	it("scopes transactions to a bankId by intersecting owned accounts", async () => {
		prisma.account.findMany
			.mockResolvedValueOnce([{ id: "a-1" }, { id: "a-2" }]) // owned
			.mockResolvedValueOnce([{ id: "a-2" }]); // accounts of the bank
		await service.findAllByProfile("p1", { bankId: "bank-1" });

		const call = prisma.transaction.findMany.mock.calls[0][0];
		expect(call.where.AND[0].OR[0].accountId.in).toEqual(["a-2"]);
	});

	it("applies search as a case-insensitive contains on description", async () => {
		await service.findAllByProfile("p1", { search: "grocery" });

		const call = prisma.transaction.findMany.mock.calls[0][0];
		expect(call.where.AND).toContainEqual({
			description: { contains: "grocery", mode: "insensitive" },
		});
	});

	it("omits info when includeInfo is not set", async () => {
		const result = await service.findAllByProfile("p1", {});
		expect(result.info).toBeUndefined();
		expect(prisma.transaction.groupBy).not.toHaveBeenCalled();
		expect(prisma.transaction.aggregate).not.toHaveBeenCalled();
	});
});

describe("TransactionsService — cash-flow info", () => {
	let service: TransactionsService;
	let prisma: {
		account: { findMany: jest.Mock };
		transaction: {
			findMany: jest.Mock;
			count: jest.Mock;
			groupBy: jest.Mock;
			aggregate: jest.Mock;
		};
	};

	type Where = { AND: Record<string, unknown>[] };
	type DateFilter = { gte?: Date; lte?: Date; lt?: Date };
	interface Sums {
		INCOME?: number;
		EXPENSE?: number;
		refunds?: number;
	}

	const dateOf = (where: Where): DateFilter | undefined =>
		(where.AND.find((c) => "date" in c) as { date: DateFilter } | undefined)?.date;

	/** Returns `current` sums for the range starting at `currentFrom`, `previous` otherwise. */
	const mockSums = (current: Sums, previous: Sums = {}, currentFrom?: Date) => {
		const pick = (where: Where): Sums => {
			const gte = dateOf(where)?.gte;
			return !currentFrom || gte?.getTime() === currentFrom.getTime() ? current : previous;
		};
		prisma.transaction.groupBy.mockImplementation(({ where }: { where: Where }) => {
			const sums = pick(where);
			return Promise.resolve(
				(["INCOME", "EXPENSE"] as const)
					.filter((type) => sums[type] !== undefined)
					.map((type) => ({ type, _sum: { amount: new Decimal(sums[type] ?? 0) } })),
			);
		});
		prisma.transaction.aggregate.mockImplementation(({ where }: { where: Where }) => {
			const refunds = pick(where).refunds;
			return Promise.resolve({
				_sum: { amount: refunds === undefined ? null : new Decimal(refunds) },
			});
		});
	};

	beforeEach(async () => {
		prisma = {
			account: { findMany: jest.fn().mockResolvedValue([{ id: "a-1" }]) },
			transaction: {
				findMany: jest.fn().mockResolvedValue([]),
				count: jest.fn().mockResolvedValue(0),
				groupBy: jest.fn(),
				aggregate: jest.fn(),
			},
		};
		mockSums({});
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TransactionsService,
				{ provide: StatementGenerationService, useValue: generation },
				{ provide: PrismaService, useValue: prisma },
				{ provide: CreditCalculationService, useValue: {} },
			],
		}).compile();
		service = module.get(TransactionsService);
	});

	it("sums only INCOME and EXPENSE (fee rows included) and subtracts plan refunds from expenses", async () => {
		// Amounts in integer cents
		mockSums({ INCOME: 100000, EXPENSE: 40050, refunds: 10025 });

		const result = await service.findAllByProfile("p1", { includeInfo: true });

		expect(result.info).toEqual({
			totalIncome: 100000,
			totalExpenses: 30025,
			netFlow: 69975,
			comparison: null,
		});

		const groupWhere: Where = prisma.transaction.groupBy.mock.calls[0][0].where;
		expect(prisma.transaction.groupBy.mock.calls[0][0].by).toEqual(["type"]);
		// TRANSFER, PAYMENT and INSTALLMENT never count; refunds are not income
		expect(groupWhere.AND).toContainEqual({ type: { in: ["INCOME", "EXPENSE"] } });
		expect(groupWhere.AND).toContainEqual({ refundedPlanId: null });
		// Cash advance fee rows (parentTransactionId set) are not excluded
		expect(JSON.stringify(groupWhere)).not.toContain("parentTransactionId");

		const refundWhere: Where = prisma.transaction.aggregate.mock.calls[0][0].where;
		expect(refundWhere.AND).toContainEqual({ type: "INCOME" });
		expect(refundWhere.AND).toContainEqual({ refundedPlanId: { not: null } });
	});

	it("does not subtract refunds when the type filter is INCOME (expenses stay 0)", async () => {
		mockSums({ INCOME: 500, refunds: 200 });

		const result = await service.findAllByProfile("p1", { includeInfo: true, type: "INCOME" });

		expect(prisma.transaction.aggregate).not.toHaveBeenCalled();
		expect(result.info).toMatchObject({ totalIncome: 500, totalExpenses: 0, netFlow: 500 });
		expect(prisma.transaction.groupBy.mock.calls[0][0].where.AND).toContainEqual({
			type: "INCOME",
		});
	});

	it("reports zero totals when the type filter excludes INCOME and EXPENSE", async () => {
		const result = await service.findAllByProfile("p1", { includeInfo: true, type: "TRANSFER" });

		expect(result.info).toEqual({
			totalIncome: 0,
			totalExpenses: 0,
			netFlow: 0,
			comparison: null,
		});
		expect(Object.is(result.info?.netFlow, -0)).toBe(false);
	});

	const MX = "America/Mexico_City";

	it("compares month-to-date with the previous month up to the same day", async () => {
		// 09:30 on Dec 26 in Mexico City.
		const now = new Date("2026-12-26T15:30:00.000Z");
		const currentFrom = new Date("2026-12-01T00:00:00.000Z");
		mockSums(
			{ INCOME: 3000, EXPENSE: 1100, refunds: 100 },
			{ INCOME: 2400, EXPENSE: 1250, refunds: 50 },
			currentFrom,
		);

		const result = await service.findAllByProfile("p1", {
			includeInfo: true,
			period: "month",
			categoryId: "cat-1",
			timeZone: MX,
			now,
		});

		expect(result.info).toEqual({
			totalIncome: 3000,
			totalExpenses: 1000,
			netFlow: 2000,
			comparison: {
				from: new Date("2026-11-01T00:00:00.000Z"),
				to: new Date("2026-11-26T23:59:59.999Z"),
				totalIncome: 2400,
				totalExpenses: 1200,
				netFlow: 1200,
				change: { totalIncome: 25, totalExpenses: -16.67, netFlow: 66.67 },
			},
		});

		const groupDates = prisma.transaction.groupBy.mock.calls.map(([{ where }]) => dateOf(where));
		expect(groupDates).toEqual([
			{ gte: currentFrom, lte: new Date("2026-12-26T23:59:59.999Z") },
			{
				gte: new Date("2026-11-01T00:00:00.000Z"),
				lte: new Date("2026-11-26T23:59:59.999Z"),
			},
		]);
		// Filters propagate to both the current and the previous queries
		for (const [{ where }] of [
			...prisma.transaction.groupBy.mock.calls,
			...prisma.transaction.aggregate.mock.calls,
		]) {
			expect(where.AND).toContainEqual({ categoryId: "cat-1" });
		}
	});

	it("uses the local day at 20:30 in Mexico City (already the next day in UTC)", async () => {
		await service.findAllByProfile("p1", {
			includeInfo: true,
			period: "day",
			timeZone: MX,
			now: new Date("2026-12-31T02:30:00.000Z"),
		});

		const listWhere: Where = prisma.transaction.findMany.mock.calls[0][0].where;
		expect(dateOf(listWhere)).toEqual({
			gte: new Date("2026-12-30T00:00:00.000Z"),
			lte: new Date("2026-12-30T23:59:59.999Z"),
		});
		const groupDates = prisma.transaction.groupBy.mock.calls.map(([{ where }]) => dateOf(where));
		expect(groupDates[1]).toEqual({
			gte: new Date("2026-12-29T00:00:00.000Z"),
			lte: new Date("2026-12-29T23:59:59.999Z"),
		});
	});

	it("compares a rolling week with the 7 calendar days before it", async () => {
		await service.findAllByProfile("p1", {
			includeInfo: true,
			period: "week",
			timeZone: MX,
			now: new Date("2026-12-26T15:30:00.000Z"),
		});

		const groupDates = prisma.transaction.groupBy.mock.calls.map(([{ where }]) => dateOf(where));
		expect(groupDates).toEqual([
			{
				gte: new Date("2026-12-20T00:00:00.000Z"),
				lte: new Date("2026-12-26T23:59:59.999Z"),
			},
			{
				gte: new Date("2026-12-13T00:00:00.000Z"),
				lte: new Date("2026-12-19T23:59:59.999Z"),
			},
		]);
	});

	it("returns null changes when the previous values are 0", async () => {
		const currentFrom = new Date("2026-07-01T00:00:00.000Z");
		mockSums({ INCOME: 100, EXPENSE: 40 }, {}, currentFrom);

		const result = await service.findAllByProfile("p1", {
			includeInfo: true,
			from: currentFrom,
			to: new Date("2026-07-31T23:59:59.999Z"),
			timeZone: MX,
			now: new Date("2026-12-26T15:30:00.000Z"),
		});

		expect(result.info?.comparison).toMatchObject({
			from: new Date("2026-05-31T00:00:00.000Z"),
			to: new Date("2026-06-30T23:59:59.999Z"),
			totalIncome: 0,
			totalExpenses: 0,
			netFlow: 0,
			change: { totalIncome: null, totalExpenses: null, netFlow: null },
		});
	});

	it("has no comparison when only one of from/to is given", async () => {
		mockSums({ INCOME: 100 });

		const result = await service.findAllByProfile("p1", {
			includeInfo: true,
			from: new Date("2026-07-01T00:00:00.000Z"),
		});

		expect(result.info?.comparison).toBeNull();
		expect(prisma.transaction.groupBy).toHaveBeenCalledTimes(1);
		expect(dateOf(prisma.transaction.groupBy.mock.calls[0][0].where)).toEqual({
			gte: new Date("2026-07-01T00:00:00.000Z"),
		});
	});
});

// ─── Over-Limit Validation (T-035) ──────────────────────────────────────
//
// Spec: over-limit-validation/spec.md
// Over-limit validation always runs for EXPENSE on CREDIT accounts.

describe("TransactionsService — over-limit validation (create)", () => {
	let service: TransactionsService;
	let prisma: {
		account: Record<string, jest.Mock>;
		transaction: Record<string, jest.Mock>;
		category: Record<string, jest.Mock>;
		creditCard: Record<string, jest.Mock>;
		installmentPlan: Record<string, jest.Mock>;
		cardStatement: Record<string, jest.Mock>;
		$transaction: jest.Mock;
	};

	/** Builds a CreateTransactionDto-like input (plain object — service reads fields directly). */
	function buildExpenseDto(accountId: string, amount: number): CreateTransactionDto {
		return {
			accountId,
			destinationAccountId: null,
			categoryId: undefined,
			type: "EXPENSE" as TxType,
			amount,
			description: "test",
			note: undefined,
			date: undefined,
		} as unknown as CreateTransactionDto;
	}

	/**
	 * Wires a mock tx for the create() flow with an account, optional credit card,
	 * and standard transaction.create + account.update delegates.
	 */
	function setupCreateMocks(opts: {
		account: { id: string; type: string; balance: Prisma.Decimal; profileId: string };
		creditCard?: { creditLimit: Prisma.Decimal; overLimitTolerance: Prisma.Decimal } | null;
		createdTxId?: string;
	}) {
		const tx: Record<string, Record<string, jest.Mock>> = {};
		tx.account = {
			findFirst: jest.fn().mockResolvedValue(opts.account),
			update: jest.fn().mockResolvedValue(opts.account),
		};
		tx.transaction = {
			create: jest.fn().mockResolvedValue({
				id: opts.createdTxId ?? "tx-new",
				accountId: opts.account.id,
				type: "EXPENSE",
				amount: new Decimal(0),
			}),
		};
		tx.category = {
			findFirst: jest.fn().mockResolvedValue(null),
		};
		tx.creditCard = {
			findFirst: jest.fn().mockResolvedValue(opts.creditCard ?? null),
		};
		tx.installmentPlan = { create: jest.fn().mockResolvedValue({}) };
		tx.cardStatement = {
			findFirst: jest.fn().mockResolvedValue(null), // no unpaid statement
			update: jest.fn().mockResolvedValue({}),
		};
		prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
			return cb(tx);
		});
		return tx;
	}

	beforeEach(async () => {
		prisma = {
			account: {},
			transaction: {},
			category: {},
			creditCard: {},
			installmentPlan: {},
			cardStatement: {},
			$transaction: jest.fn(),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TransactionsService,
				{ provide: StatementGenerationService, useValue: generation },
				{ provide: PrismaService, useValue: prisma },
				{ provide: CreditCalculationService, useValue: {} },
			],
		}).compile();
		service = module.get(TransactionsService);
	});

	it("(1) EXPENSE on CREDIT within limit is accepted", async () => {
		const tx = setupCreateMocks({
			account: {
				id: "acc-credit",
				type: "CREDIT",
				balance: new Decimal(3000),
				profileId: "p1",
			},
			creditCard: { creditLimit: new Decimal(10000), overLimitTolerance: new Decimal(0) },
		});

		await service.create("p1", buildExpenseDto("acc-credit", 5000));

		expect(tx.transaction.create).toHaveBeenCalledTimes(1);
	});

	it("(2) EXPENSE on CREDIT at exact limit is accepted", async () => {
		const tx = setupCreateMocks({
			account: {
				id: "acc-credit",
				type: "CREDIT",
				balance: new Decimal(3000),
				profileId: "p1",
			},
			creditCard: { creditLimit: new Decimal(10000), overLimitTolerance: new Decimal(0) },
		});

		await service.create("p1", buildExpenseDto("acc-credit", 7000));

		expect(tx.transaction.create).toHaveBeenCalledTimes(1);
	});

	it("(3) EXPENSE on CREDIT over limit is rejected with BadRequestException", async () => {
		setupCreateMocks({
			account: {
				id: "acc-credit",
				type: "CREDIT",
				balance: new Decimal(3000),
				profileId: "p1",
			},
			creditCard: { creditLimit: new Decimal(10000), overLimitTolerance: new Decimal(0) },
		});

		await expect(service.create("p1", buildExpenseDto("acc-credit", 8000))).rejects.toThrow(
			BadRequestException,
		);
	});

	it("(3b) the over-limit check uses the current limit, never the limit history", async () => {
		const tx = setupCreateMocks({
			account: {
				id: "acc-credit",
				type: "CREDIT",
				balance: new Decimal(3000),
				profileId: "p1",
			},
			// Lowered from 10,000 to 5,000: 3,000 + 2,500 fit the old limit, not the current one
			creditCard: { creditLimit: new Decimal(5000), overLimitTolerance: new Decimal(0) },
		});

		await expect(service.create("p1", buildExpenseDto("acc-credit", 2500))).rejects.toThrow(
			BadRequestException,
		);
		// No limit history delegate is wired: the check only reads the card row
		expect(tx.creditLimitChange).toBeUndefined();
		expect(tx.creditCard.findFirst.mock.calls[0][0]).not.toHaveProperty(
			"include.creditLimitChanges",
		);
	});

	it("(4) EXPENSE exceeding limit+tolerance is rejected", async () => {
		setupCreateMocks({
			account: {
				id: "acc-credit",
				type: "CREDIT",
				balance: new Decimal(9500),
				profileId: "p1",
			},
			creditCard: { creditLimit: new Decimal(10000), overLimitTolerance: new Decimal(100) },
		});

		// 9500 + 700 = 10200 > 10000 + 100 = 10100
		await expect(service.create("p1", buildExpenseDto("acc-credit", 700))).rejects.toThrow(
			BadRequestException,
		);
	});

	it("(5) EXPENSE within tolerance is accepted", async () => {
		const tx = setupCreateMocks({
			account: {
				id: "acc-credit",
				type: "CREDIT",
				balance: new Decimal(9500),
				profileId: "p1",
			},
			creditCard: { creditLimit: new Decimal(10000), overLimitTolerance: new Decimal(1000) },
		});

		// 9500 + 700 = 10200 <= 10000 + 1000 = 11000
		await service.create("p1", buildExpenseDto("acc-credit", 700));

		expect(tx.transaction.create).toHaveBeenCalledTimes(1);
	});

	it("(6) EXPENSE on DEBIT bypasses over-limit validation", async () => {
		const tx = setupCreateMocks({
			account: {
				id: "acc-debit",
				type: "DEBIT",
				balance: new Decimal(100),
				profileId: "p1",
			},
			creditCard: null, // no credit card for DEBIT
		});

		// 5000 expense on 100 balance → would be -4900; no credit limit to check
		await service.create("p1", buildExpenseDto("acc-debit", 5000));

		expect(tx.transaction.create).toHaveBeenCalledTimes(1);
		expect(tx.creditCard.findFirst).not.toHaveBeenCalled();
	});

	it("(7) PAYMENT on CREDIT bypasses over-limit validation", async () => {
		const tx = setupCreateMocks({
			account: {
				id: "acc-source",
				type: "DEBIT",
				balance: new Decimal(10000),
				profileId: "p1",
			},
			creditCard: null,
		});
		// PAYMENT needs a destination CREDIT account
		tx.account.findFirst
			.mockResolvedValueOnce({
				id: "acc-source",
				type: "DEBIT",
				balance: new Decimal(10000),
				profileId: "p1",
			})
			.mockResolvedValueOnce({
				id: "acc-credit",
				type: "CREDIT",
				balance: new Decimal(9000),
				profileId: "p1",
			});
		tx.creditCard.findFirst = jest.fn().mockResolvedValue({
			creditLimit: new Decimal(10000),
			overLimitTolerance: new Decimal(0),
		});

		const dto = {
			accountId: "acc-source",
			destinationAccountId: "acc-credit",
			type: "PAYMENT" as TxType,
			amount: 5000,
		} as unknown as CreateTransactionDto;

		await service.create("p1", dto);

		expect(tx.transaction.create).toHaveBeenCalledTimes(1);
		// PAYMENT must not trigger over-limit check on the credit destination
		expect(tx.creditCard.findFirst).not.toHaveBeenCalled();
	});

	it("(8) TRANSFER from CREDIT (cash advance) over the limit is rejected", async () => {
		const tx = setupCreateMocks({
			account: {
				id: "acc-credit",
				type: "CREDIT",
				balance: new Decimal(9000),
				profileId: "p1",
			},
			creditCard: {
				creditLimit: new Decimal(10000),
				overLimitTolerance: new Decimal(0),
			},
		});
		tx.account.findFirst
			.mockResolvedValueOnce({
				id: "acc-credit",
				type: "CREDIT",
				balance: new Decimal(9000),
				profileId: "p1",
			})
			.mockResolvedValueOnce({
				id: "acc-debit",
				type: "DEBIT",
				balance: new Decimal(1000),
				profileId: "p1",
			});

		const dto = {
			accountId: "acc-credit",
			destinationAccountId: "acc-debit",
			type: "TRANSFER" as TxType,
			amount: 2000,
		} as unknown as CreateTransactionDto;

		// 9000 + 2000 = 11000 > 10000
		await expect(service.create("p1", dto)).rejects.toThrow(BadRequestException);
		expect(tx.transaction.create).not.toHaveBeenCalled();
	});

	it("(9) saldo a favor spending within limit is accepted", async () => {
		const tx = setupCreateMocks({
			account: {
				id: "acc-credit",
				type: "CREDIT",
				balance: new Decimal(-1000), // saldo a favor
				profileId: "p1",
			},
			creditCard: { creditLimit: new Decimal(10000), overLimitTolerance: new Decimal(0) },
		});

		// -1000 + 5000 = 4000 <= 10000
		await service.create("p1", buildExpenseDto("acc-credit", 5000));

		expect(tx.transaction.create).toHaveBeenCalledTimes(1);
	});
});

// ─── InstallmentPlan Creation (T-037) ───────────────────────────────────
//
// Spec: installment-plans/spec.md
// MSI: monthlyAmount = amount / msiMonths, interestRate = null
// MSCI: FRENCH amortization, monthlyAmount via calculateMsciMonthlyAmount (annual rate),
// interestRate = rate; the rate is required and > 0

describe("TransactionsService — installment plan creation (create)", () => {
	let service: TransactionsService;
	let prisma: {
		account: Record<string, jest.Mock>;
		transaction: Record<string, jest.Mock>;
		category: Record<string, jest.Mock>;
		creditCard: Record<string, jest.Mock>;
		installmentPlan: Record<string, jest.Mock>;
		$transaction: jest.Mock;
	};
	let calcService: { calculateMsciMonthlyAmount: jest.Mock };

	function setupCreateMocksForPlan(opts: {
		amount: number;
		creditCard?: { creditLimit: Prisma.Decimal; overLimitTolerance: Prisma.Decimal } | null;
	}) {
		const account = {
			id: "acc-credit",
			type: "CREDIT",
			balance: new Decimal(0),
			profileId: "p1",
		};
		const tx: Record<string, Record<string, jest.Mock>> = {};
		tx.account = {
			findFirst: jest.fn().mockResolvedValue(account),
			update: jest.fn().mockResolvedValue(account),
		};
		tx.transaction = {
			create: jest.fn().mockResolvedValue({
				id: "tx-new",
				accountId: account.id,
				type: "EXPENSE",
				amount: new Decimal(opts.amount),
			}),
		};
		tx.category = { findFirst: jest.fn().mockResolvedValue(null) };
		tx.creditCard = {
			findFirst: jest.fn().mockResolvedValue(
				opts.creditCard ?? {
					creditLimit: new Decimal(100000),
					overLimitTolerance: new Decimal(0),
				},
			),
		};
		tx.installmentPlan = { create: jest.fn().mockResolvedValue({ id: "plan-1" }) };
		prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
			return cb(tx);
		});
		return tx;
	}

	beforeEach(async () => {
		calcService = {
			calculateMsciMonthlyAmount: jest.fn().mockReturnValue(new Decimal(560)),
		};

		prisma = {
			account: {},
			transaction: {},
			category: {},
			creditCard: {},
			installmentPlan: {},
			$transaction: jest.fn(),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TransactionsService,
				{ provide: StatementGenerationService, useValue: generation },
				{ provide: PrismaService, useValue: prisma },
				{ provide: CreditCalculationService, useValue: calcService },
			],
		}).compile();
		service = module.get(TransactionsService);
	});

	it("(1) MSI 12 months on 6000 → plan created with type MSI, monthlyAmount 500, interestRate null", async () => {
		const tx = setupCreateMocksForPlan({ amount: 6000 });

		const dto = {
			accountId: "acc-credit",
			destinationAccountId: null,
			categoryId: undefined,
			type: "EXPENSE" as TxType,
			amount: 6000,
			description: "MSI purchase",
			note: undefined,
			date: undefined,
			msiMonths: 12,
			msiType: "MSI" as const,
			msiRate: undefined,
			commissionType: undefined,
		} as unknown as CreateTransactionDto;

		await service.create("p1", dto);

		expect(tx.installmentPlan.create).toHaveBeenCalledTimes(1);
		const planData = tx.installmentPlan.create.mock.calls[0][0].data;
		expect(planData.transactionId).toBe("tx-new");
		expect(planData.type).toBe("MSI");
		expect(planData.totalMonths).toBe(12);
		expect(planData.currentMonth).toBe(0);
		expect(new Decimal(planData.monthlyAmount).toString()).toBe("500");
		expect(planData.interestRate).toBeNull();
		expect(planData.status).toBe("ACTIVE");
	});

	it("(1b) MSI with an msiRate sent anyway → the rate is ignored, interestRate null", async () => {
		const tx = setupCreateMocksForPlan({ amount: 6000 });

		const dto = {
			accountId: "acc-credit",
			type: "EXPENSE" as TxType,
			amount: 6000,
			msiMonths: 12,
			msiType: "MSI" as const,
			msiRate: 12,
		} as unknown as CreateTransactionDto;

		await service.create("p1", dto);

		const planData = tx.installmentPlan.create.mock.calls[0][0].data;
		expect(planData.interestRate).toBeNull();
		expect(new Decimal(planData.monthlyAmount).toString()).toBe("500");
		expect(calcService.calculateMsciMonthlyAmount).not.toHaveBeenCalled();
	});

	it("(2) MSCI 12 months on 6000 at 0.12 → monthlyAmount via calc service, interestRate stored", async () => {
		const tx = setupCreateMocksForPlan({ amount: 6000 });

		const dto = {
			accountId: "acc-credit",
			destinationAccountId: null,
			categoryId: undefined,
			type: "EXPENSE" as TxType,
			amount: 6000,
			description: "MSCI purchase",
			note: undefined,
			date: undefined,
			msiMonths: 12,
			msiType: "MSCI" as const,
			msiRate: 0.12,
			commissionType: undefined,
		} as unknown as CreateTransactionDto;

		await service.create("p1", dto);

		expect(calcService.calculateMsciMonthlyAmount).toHaveBeenCalledTimes(1);
		const calcArgs = calcService.calculateMsciMonthlyAmount.mock.calls[0];
		expect(new Decimal(calcArgs[0]).toString()).toBe("6000");
		expect(new Decimal(calcArgs[1]).toString()).toBe("0.12");
		expect(calcArgs[2]).toBe(12);

		expect(tx.installmentPlan.create).toHaveBeenCalledTimes(1);
		const planData = tx.installmentPlan.create.mock.calls[0][0].data;
		expect(planData.type).toBe("MSCI");
		expect(new Decimal(planData.interestRate).toString()).toBe("0.12");
		expect(planData.amortization).toBe("FRENCH");
		expect(planData.status).toBe("ACTIVE");
	});

	const bigCard = { creditLimit: new Decimal(5000000), overLimitTolerance: new Decimal(0) };

	it("(2c) MSCI 1,200,000 cents at 24% over 6 → stores the French payment 214231", async () => {
		// Real French annuity: 1200000 × 0.02 / (1 − 1.02^−6) = 214230.97… → 214231
		const real = new CreditCalculationService();
		calcService.calculateMsciMonthlyAmount.mockImplementation(
			(principal: Prisma.Decimal, rate: Prisma.Decimal, months: number) =>
				real.calculateMsciMonthlyAmount(principal, rate, months),
		);
		const tx = setupCreateMocksForPlan({ amount: 1200000, creditCard: bigCard });

		await service.create("p1", {
			accountId: "acc-credit",
			type: "EXPENSE",
			amount: 1200000,
			msiMonths: 6,
			msiType: "MSCI",
			msiRate: 0.24,
		} as unknown as CreateTransactionDto);

		const planData = tx.installmentPlan.create.mock.calls[0][0].data;
		expect(new Decimal(planData.monthlyAmount).toString()).toBe("214231");
		expect(new Decimal(planData.interestRate).toFixed(4)).toBe("0.2400");
	});

	it("(2d) MSCI: rounds a fractional payment from the calc service to whole cents", async () => {
		calcService.calculateMsciMonthlyAmount.mockReturnValue(new Decimal("53309.27"));
		const tx = setupCreateMocksForPlan({ amount: 600000, creditCard: bigCard });

		await service.create("p1", {
			accountId: "acc-credit",
			type: "EXPENSE",
			amount: 600000,
			msiMonths: 12,
			msiType: "MSCI",
			msiRate: 0.12,
		} as unknown as CreateTransactionDto);

		const planData = tx.installmentPlan.create.mock.calls[0][0].data;
		expect(new Decimal(planData.monthlyAmount).toString()).toBe("53309");
	});

	it("(1c) MSI 3 months on 100,000 cents → monthlyAmount 33333 whole cents", async () => {
		const tx = setupCreateMocksForPlan({ amount: 100000, creditCard: bigCard });

		await service.create("p1", {
			accountId: "acc-credit",
			type: "EXPENSE",
			amount: 100000,
			msiMonths: 3,
			msiType: "MSI",
		} as unknown as CreateTransactionDto);

		const planData = tx.installmentPlan.create.mock.calls[0][0].data;
		// 100000 / 3 = 33333.33…
		expect(new Decimal(planData.monthlyAmount).toString()).toBe("33333");
	});

	it.each([
		["missing", undefined],
		["zero", 0],
	])(
		"(2b) MSCI with a %s msiRate → 400 and no plan created (the transaction rolls back)",
		async (_label, msiRate) => {
			const tx = setupCreateMocksForPlan({ amount: 6000 });

			const dto = {
				accountId: "acc-credit",
				type: "EXPENSE" as TxType,
				amount: 6000,
				msiMonths: 12,
				msiType: "MSCI" as const,
				msiRate,
			} as unknown as CreateTransactionDto;

			await expect(service.create("p1", dto)).rejects.toThrow(
				"msiRate is required for MSCI plans and must be an annual rate greater than 0",
			);
			expect(tx.installmentPlan.create).not.toHaveBeenCalled();
			expect(calcService.calculateMsciMonthlyAmount).not.toHaveBeenCalled();
		},
	);

	it("(3) no msiMonths → no installmentPlan.create call", async () => {
		const tx = setupCreateMocksForPlan({ amount: 1000 });

		const dto = {
			accountId: "acc-credit",
			destinationAccountId: null,
			categoryId: undefined,
			type: "EXPENSE" as TxType,
			amount: 1000,
			description: "regular purchase",
			note: undefined,
			date: undefined,
			msiMonths: undefined,
			msiType: undefined,
			msiRate: undefined,
			commissionType: undefined,
		} as unknown as CreateTransactionDto;

		await service.create("p1", dto);

		expect(tx.installmentPlan.create).not.toHaveBeenCalled();
	});
});

// ─── PAYMENT application to statement ───────────────────────────────────
//
// A PAYMENT to a CREDIT card is applied to the latest active statement cut
// before it: commissions → interest (+IVA) → revolving → MSCI → MSI, capped at
// the PNGI still owed. The breakdown is stored on the payment and reversed on
// edit/delete.

describe("TransactionsService — PAYMENT application to statement", () => {
	let service: TransactionsService;
	let prisma: { transaction: { findFirst: jest.Mock }; $transaction: jest.Mock };
	let tx: Record<string, Record<string, jest.Mock>>;

	const source = { id: "acc-debit", type: "DEBIT", balance: new Decimal(10000), profileId: "p1" };
	const card = { id: "acc-credit", type: "CREDIT", balance: new Decimal(9000), profileId: "p1" };
	// PNGI 5000 = 100 commission + 300 interest + 4100 revolving + 300 MSCI + 200 MSI
	const statement = {
		id: "stmt-1",
		creditCardId: "card-1",
		periodEnd: new Date("2026-11-01T00:00:00.000Z"),
		isPaid: false,
		paidAmount: new Decimal(0),
		interestAmount: new Decimal(300),
		noInterestPayment: new Decimal(5000),
	};
	const linked = [
		{ type: "EXPENSE", amount: new Decimal(100), commissionType: "LATE_PAYMENT", billedPlan: null },
		{
			type: "EXPENSE",
			amount: new Decimal(300),
			commissionType: "INTEREST_CHARGE",
			billedPlan: null,
		},
		{ type: "EXPENSE", amount: new Decimal(2500), commissionType: null, billedPlan: null },
		{
			type: "INSTALLMENT",
			amount: new Decimal(300),
			commissionType: null,
			billedPlan: { type: "MSCI" },
		},
		{
			type: "INSTALLMENT",
			amount: new Decimal(200),
			commissionType: null,
			billedPlan: { type: "MSI" },
		},
	];

	/** cardStatement.findFirst by query shape: by id, next statement, or payment target. */
	const statements = (byId: object, target: object | null = statement) =>
		jest.fn().mockImplementation(({ where }) => {
			if (where.id) return byId;
			if (where.periodEnd?.gt) return null;
			return target;
		});

	/** Unapplied payments returned for a statement window re-application. */
	let unapplied: object[];
	let cardBalance: Prisma.Decimal;
	/** Plan stamped by the payment being undone, and the cuts that skipped it. */
	const stampedPlan = {
		id: "plan-1",
		totalMonths: 6,
		currentMonth: 1,
		createdAt: new Date("2026-10-01T12:00:00.000Z"),
		transaction: { date: new Date("2026-10-01T12:00:00.000Z") },
	};
	/**
	 * In-memory statements and INSTALLMENT rows: cardStatement.count and
	 * transaction.count evaluate the reopen filters against them, so the missed count
	 * comes from real data instead of a single mocked number.
	 */
	type FakeCut = {
		id: string;
		accountId: string;
		isActive: boolean;
		isImported: boolean;
		periodEnd: Date;
		createdAt: Date;
	};
	type FakeRow = { installmentPlanId: string; type: string; statementId: string };
	type CutWhere = {
		creditCard: { accountId: string };
		isActive: boolean;
		isImported: boolean;
		periodEnd: { gte: Date };
		createdAt: { gt: Date };
	};
	let cuts: FakeCut[];
	let rows: FakeRow[];
	const matchesCut = (cut: FakeCut, where: CutWhere) =>
		cut.accountId === where.creditCard.accountId &&
		cut.isActive === where.isActive &&
		cut.isImported === where.isImported &&
		cut.periodEnd.getTime() >= where.periodEnd.gte.getTime() &&
		cut.createdAt.getTime() > where.createdAt.gt.getTime();
	/** A generated cut of the card, created at its periodEnd. */
	const cut = (id: string, periodEnd: string, extra: Partial<FakeCut> = {}): FakeCut => ({
		id,
		accountId: "acc-credit",
		isActive: true,
		isImported: false,
		periodEnd: new Date(periodEnd),
		createdAt: new Date(periodEnd),
		...extra,
	});
	/** `count` INSTALLMENT rows of plan-1 billed on `statementId`. */
	const billedOn = (statementId: string, count = 1): FakeRow[] =>
		Array.from({ length: count }, () => ({
			installmentPlanId: "plan-1",
			type: "INSTALLMENT",
			statementId,
		}));

	/** Asserts the stamped plan reopened with `missed` installments to catch up on. */
	const expectReopened = (paymentId: string, missed: number) => {
		expect(tx.installmentPlan.findMany).toHaveBeenCalledWith({
			where: { paidOffByTransactionId: paymentId, status: "PAID_OFF" },
			include: { transaction: { select: { date: true } } },
		});
		expect(tx.installmentPlan.update).toHaveBeenLastCalledWith({
			where: { id: "plan-1" },
			data: {
				status: "ACTIVE",
				paidOffByTransactionId: null,
				paidOffAt: null,
				missedInstallments: missed,
			},
		});
	};

	beforeEach(async () => {
		unapplied = [];
		cardBalance = card.balance;
		cuts = [];
		rows = [];
		generation.generateForAccount.mockReset();
		tx = {
			account: {
				findFirst: jest
					.fn()
					.mockImplementation(({ where }) =>
						where.id === "acc-debit" ? source : { ...card, balance: cardBalance },
					),
				update: jest.fn().mockResolvedValue({}),
			},
			transaction: {
				create: jest.fn().mockResolvedValue({ id: "tx-pay" }),
				update: jest.fn().mockImplementation(({ where, data }) => ({ id: where.id, ...data })),
				delete: jest.fn().mockResolvedValue({}),
				findMany: jest
					.fn()
					.mockImplementation(({ where }) => (where.statementId ? linked : unapplied)),
				findFirst: jest.fn().mockResolvedValue(null),
				aggregate: jest.fn().mockResolvedValue({ _sum: {} }),
				count: jest
					.fn()
					.mockImplementation(
						async ({
							where,
						}: {
							where: { installmentPlanId: string; type: string; statement: CutWhere };
						}) =>
							rows.filter(
								(r) =>
									r.installmentPlanId === where.installmentPlanId &&
									r.type === where.type &&
									cuts.some((c) => c.id === r.statementId && matchesCut(c, where.statement)),
							).length,
					),
			},
			category: { findFirst: jest.fn() },
			creditCard: {
				findFirst: jest.fn().mockResolvedValue({ id: "card-1", accountId: "acc-credit" }),
			},
			cardStatement: {
				findFirst: statements(statement),
				update: jest.fn().mockResolvedValue({}),
				count: jest
					.fn()
					.mockImplementation(
						async ({ where }: { where: CutWhere }) =>
							cuts.filter((c) => matchesCut(c, where)).length,
					),
			},
			installmentPlan: {
				updateMany: jest.fn().mockResolvedValue({ count: 0 }),
				findMany: jest.fn().mockResolvedValue([stampedPlan]),
				update: jest.fn().mockResolvedValue({}),
			},
		};
		prisma = {
			transaction: { findFirst: jest.fn() },
			$transaction: jest.fn(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TransactionsService,
				{ provide: StatementGenerationService, useValue: generation },
				CreditCalculationService,
				{ provide: PrismaService, useValue: prisma },
			],
		}).compile();
		service = module.get(TransactionsService);
	});

	const pay = (amount: number) =>
		service.create("p1", {
			accountId: "acc-debit",
			destinationAccountId: "acc-credit",
			type: "PAYMENT" as TxType,
			amount,
			date: "2026-11-10T12:00:00.000Z",
		} as unknown as CreateTransactionDto);

	const breakdownOf = () => {
		const data = tx.transaction.update.mock.calls[0][0].data;
		return [
			data.appliedCommissions,
			data.appliedInterest,
			data.appliedPrincipal,
			data.appliedInstallments,
		].map((d: Prisma.Decimal) => d.toNumber());
	};

	it("targets the latest active statement cut before the payment", async () => {
		await pay(600);

		expect(tx.cardStatement.findFirst).toHaveBeenCalledWith({
			where: {
				creditCard: { accountId: "acc-credit" },
				isActive: true,
				periodEnd: { lt: new Date("2026-11-10T12:00:00.000Z") },
			},
			orderBy: { periodEnd: "desc" },
		});
	});

	it("counts INTEREST_CHARGE only as interest, and applies commissions first", async () => {
		await pay(600);

		expect(breakdownOf()).toEqual([100, 300, 200, 0]);
		const update = tx.cardStatement.update.mock.calls[0][0];
		expect(update.data.paidAmount.toNumber()).toBe(600);
		expect(update.data.remainingBalance.toNumber()).toBe(4400);
		expect(update.data.isPaid).toBe(false);
	});

	it("caps the application at the PNGI; the excess only lowers the card balance", async () => {
		await pay(7000);

		expect(breakdownOf()).toEqual([100, 300, 4100, 500]);
		const update = tx.cardStatement.update.mock.calls[0][0];
		expect(update.data.paidAmount.toNumber()).toBe(5000);
		expect(update.data.remainingBalance.toNumber()).toBe(0);
		expect(update.data.isPaid).toBe(true);
		expect(tx.account.update).toHaveBeenCalledWith({
			where: { id: "acc-credit" },
			data: { balance: { decrement: 7000 } },
		});
	});

	it("subtracts what earlier payments already covered", async () => {
		tx.cardStatement.findFirst.mockResolvedValue({ ...statement, paidAmount: new Decimal(4600) });
		tx.transaction.aggregate.mockResolvedValue({
			_sum: {
				appliedCommissions: new Decimal(100),
				appliedInterest: new Decimal(300),
				appliedPrincipal: new Decimal(4100),
				appliedInstallments: new Decimal(100),
			},
		});

		await pay(1000);

		// 400 left: MSCI 200 left, then MSI 200
		expect(breakdownOf()).toEqual([0, 0, 0, 400]);
	});

	it("counts the IVA of FRENCH MSCI rows in the MSCI bucket, not as revolving", async () => {
		// PNGI 5000 = 100 commission + 300 interest + 4038.40 revolving + 300 MSCI + 61.60 IVA + 200 MSI
		const withIva = linked.map((row) =>
			row.billedPlan?.type === "MSCI" ? { ...row, installmentIva: new Decimal("61.60") } : row,
		);
		tx.transaction.findMany.mockImplementation(({ where }) =>
			where.statementId ? withIva : unapplied,
		);

		await pay(7000);

		// revolving 4,038.40; installments 361.60 MSCI + 200 MSI
		expect(breakdownOf()).toEqual([100, 300, 4038.4, 561.6]);
	});

	it("sums amount + IVA (null IVA as 0) when LEGACY_FLAT and FRENCH MSCI rows share a statement", async () => {
		// PNGI 5000 = 100 commission + 300 interest + 1919.29 revolving
		//   + 300 LEGACY_FLAT MSCI (no IVA) + 2142.31 FRENCH MSCI + 38.40 IVA + 200 MSI
		const mixed = [
			...linked.filter((row) => row.billedPlan?.type !== "MSCI"),
			{ ...linked[3], installmentIva: null },
			{
				type: "INSTALLMENT",
				amount: new Decimal("2142.31"),
				installmentIva: new Decimal("38.40"),
				commissionType: null,
				billedPlan: { type: "MSCI" },
			},
		];
		tx.transaction.findMany.mockImplementation(({ where }) =>
			where.statementId ? mixed : unapplied,
		);
		const waterfall = jest.spyOn(CreditCalculationService.prototype, "applyPaymentWaterfall");

		await pay(7000);

		const input = waterfall.mock.calls[0][0];
		expect(new Decimal(input.msciMensualidadTotal).toFixed(2)).toBe("2480.71");
		expect(new Decimal(input.msiMensualidadTotal).toFixed(2)).toBe("200.00");
		expect(new Decimal(input.revolvingPrincipal).toFixed(2)).toBe("1919.29");
		// installments 2,480.71 MSCI + 200 MSI
		expect(breakdownOf()).toEqual([100, 300, 1919.29, 2680.71]);
		waterfall.mockRestore();
	});

	it("does not touch a statement that is already paid", async () => {
		tx.cardStatement.findFirst.mockResolvedValue({ ...statement, isPaid: true });

		await pay(500);

		expect(tx.cardStatement.update).not.toHaveBeenCalled();
		expect(tx.transaction.update).not.toHaveBeenCalled();
	});

	it("deleting an applied PAYMENT reverses its breakdown and reopens plans it paid off", async () => {
		prisma.transaction.findFirst.mockResolvedValue({
			id: "tx-pay",
			type: "PAYMENT",
			accountId: "acc-debit",
			destinationAccountId: "acc-credit",
			amount: new Decimal(600),
			statementId: null,
			appliedStatementId: "stmt-1",
			appliedCommissions: new Decimal(100),
			appliedInterest: new Decimal(300),
			appliedPrincipal: new Decimal(200),
			appliedInstallments: new Decimal(0),
		});
		tx.cardStatement.findFirst = statements({ ...statement, paidAmount: new Decimal(5000) });

		await service.remove("tx-pay", "p1");

		const update = tx.cardStatement.update.mock.calls[0][0];
		expect(update.data.paidAmount.toNumber()).toBe(4400);
		expect(update.data.remainingBalance.toNumber()).toBe(600);
		expect(update.data.isPaid).toBe(false);
		expectReopened("tx-pay", 0);
		expect(tx.transaction.delete).toHaveBeenCalledWith({ where: { id: "tx-pay" } });
	});

	it("editing an applied PAYMENT reverses it, then reapplies the new amount", async () => {
		prisma.transaction.findFirst.mockResolvedValue({
			id: "tx-pay",
			type: "PAYMENT",
			accountId: "acc-debit",
			destinationAccountId: "acc-credit",
			categoryId: null,
			amount: new Decimal(600),
			date: new Date("2026-11-10T12:00:00.000Z"),
			statementId: null,
			appliedStatementId: "stmt-1",
			appliedCommissions: new Decimal(100),
			appliedInterest: new Decimal(300),
			appliedPrincipal: new Decimal(200),
			appliedInstallments: new Decimal(0),
		});
		tx.cardStatement.findFirst = statements({ ...statement, paidAmount: new Decimal(600) });

		await service.update("tx-pay", "p1", { amount: 1000, date: "2026-11-10T12:00:00.000Z" });

		const [reverse, reapply] = tx.cardStatement.update.mock.calls.map((c) => c[0].data);
		expect(reverse.paidAmount.toNumber()).toBe(0);
		expect(reapply.paidAmount.toNumber()).toBe(1000);
		expect(tx.transaction.update).toHaveBeenCalledWith({
			where: { id: "tx-pay" },
			data: expect.objectContaining({ appliedStatementId: null }),
		});
	});

	const appliedPayment = (id: string, amount: number) => ({
		id,
		type: "PAYMENT",
		accountId: "acc-debit",
		destinationAccountId: "acc-credit",
		amount: new Decimal(amount),
		statementId: null,
		appliedStatementId: "stmt-1",
		appliedCommissions: new Decimal(100),
		appliedInterest: new Decimal(300),
		appliedPrincipal: new Decimal(amount - 400),
		appliedInstallments: new Decimal(0),
	});

	it("generates pending statements before storing the payment, then applies it to the new one", async () => {
		const stmtN = { ...statement, id: "stmt-N" };
		tx.cardStatement.findFirst = statements(stmtN, null);
		const order: string[] = [];
		generation.generateForAccount.mockImplementation(async () => {
			order.push("generate");
			tx.cardStatement.findFirst = statements(stmtN, stmtN);
		});
		tx.transaction.create.mockImplementation(async () => {
			order.push("create");
			return { id: "tx-pay" };
		});

		await pay(600);

		expect(generation.generateForAccount).toHaveBeenCalledWith(tx, "acc-credit");
		expect(order).toEqual(["generate", "create"]);
		expect(tx.cardStatement.update.mock.calls[0][0].where.id).toBe("stmt-N");
	});

	it("returns the payment with its applied breakdown", async () => {
		const result = await pay(600);

		expect(result).toMatchObject({ id: "tx-pay", appliedStatementId: "stmt-1" });
	});

	it("re-applies a later unapplied payment when the one that paid the statement is deleted", async () => {
		// A paid the whole PNGI; B (recorded later) found the statement paid and was not applied
		prisma.transaction.findFirst.mockResolvedValue(appliedPayment("tx-A", 5000));
		tx.cardStatement.findFirst = statements(
			{ ...statement, paidAmount: new Decimal(5000) },
			statement,
		);
		unapplied = [
			{ id: "tx-B", date: new Date("2026-11-12T12:00:00.000Z"), amount: new Decimal(1000) },
		];

		await service.remove("tx-A", "p1");

		expect(tx.transaction.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({
					id: { not: "tx-A" },
					appliedStatementId: null,
					date: { gt: statement.periodEnd },
				}),
			}),
		);
		expect(tx.transaction.update).toHaveBeenCalledWith({
			where: { id: "tx-B" },
			data: expect.objectContaining({ appliedStatementId: "stmt-1" }),
		});
		const lastUpdate = tx.cardStatement.update.mock.calls.at(-1)?.[0];
		expect(lastUpdate.data.paidAmount.toNumber()).toBe(1000);
	});

	it("re-stamps PAID_OFF plans to the latest remaining PAYMENT when the card stays cleared", async () => {
		cardBalance = new Decimal(-100);
		prisma.transaction.findFirst.mockResolvedValue(appliedPayment("tx-A", 600));
		const olderDate = new Date("2026-11-05T12:00:00.000Z");
		tx.transaction.findFirst.mockResolvedValue({ id: "tx-older", date: olderDate });

		await service.remove("tx-A", "p1");

		// Only PAYMENTs into the card trigger the automatic payoff: an INCOME (refunds
		// included) is never a candidate
		expect(tx.transaction.findFirst).toHaveBeenCalledWith({
			where: { id: { not: "tx-A" }, type: "PAYMENT", destinationAccountId: "acc-credit" },
			orderBy: [{ date: "desc" }, { createdAt: "desc" }],
			select: { id: true },
		});
		// Only the stamp moves: the existing paidOffAt is kept, not the other payment's date
		expect(tx.installmentPlan.updateMany).toHaveBeenCalledWith({
			where: { paidOffByTransactionId: "tx-A", status: "PAID_OFF" },
			data: { paidOffByTransactionId: "tx-older" },
		});
		expect(tx.installmentPlan.updateMany).not.toHaveBeenCalledWith(
			expect.objectContaining({ data: expect.objectContaining({ paidOffAt: expect.anything() }) }),
		);
		expect(tx.installmentPlan.update).not.toHaveBeenCalled();
	});

	it("reopens PAID_OFF plans when the card stays cleared but no PAYMENT remains", async () => {
		// Cleared only by an INCOME refund: it never pays plans off, so they reopen
		cardBalance = new Decimal(-100);
		prisma.transaction.findFirst.mockResolvedValue(appliedPayment("tx-A", 600));
		const refund = { id: "tx-refund", type: "INCOME", accountId: "acc-credit" };
		tx.transaction.findFirst.mockImplementation(({ where }) =>
			where.type === "PAYMENT" ? null : refund,
		);

		await service.remove("tx-A", "p1");

		expectReopened("tx-A", 0);
		expect(tx.installmentPlan.updateMany).not.toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ paidOffByTransactionId: "tx-refund" }),
			}),
		);
	});

	it("reopens PAID_OFF plans without looking for a stamp when the card owes money again", async () => {
		cardBalance = new Decimal(500);
		prisma.transaction.findFirst.mockResolvedValue(appliedPayment("tx-A", 600));

		await service.remove("tx-A", "p1");

		expect(tx.transaction.findFirst).not.toHaveBeenCalledWith(
			expect.objectContaining({ select: { id: true } }),
		);
		expectReopened("tx-A", 0);
	});

	it("counts the eligible cuts minus the rows billed there as installments to catch up on", async () => {
		cardBalance = new Decimal(500);
		cuts = [
			cut("before-purchase", "2026-09-20T12:00:00.000Z"),
			cut("imported", "2026-10-15T12:00:00.000Z", { isImported: true }),
			cut("inactive", "2026-10-25T12:00:00.000Z", { isActive: false }),
			cut("S1", "2026-10-20T12:00:00.000Z"),
			cut("S2", "2026-11-20T12:00:00.000Z"),
			cut("S3", "2026-12-20T12:00:00.000Z"),
		];
		rows = billedOn("S1");
		prisma.transaction.findFirst.mockResolvedValue(appliedPayment("tx-A", 600));

		await service.remove("tx-A", "p1");

		// Active generated cuts since the purchase, created after the plan existed
		const eligible = {
			creditCard: { accountId: "acc-credit" },
			isActive: true,
			isImported: false,
			periodEnd: { gte: stampedPlan.transaction.date },
			createdAt: { gt: stampedPlan.createdAt },
		};
		expect(tx.cardStatement.count).toHaveBeenCalledWith({ where: eligible });
		expect(tx.transaction.count).toHaveBeenCalledWith({
			where: { installmentPlanId: "plan-1", type: "INSTALLMENT", statement: eligible },
		});
		// S1, S2, S3 eligible − 1 row on S1
		expectReopened("tx-A", 2);
	});

	it("does not count again skipped cuts already caught up across two payoff/reopen cycles", async () => {
		// 12-month MSI: S1 bills 1; payoff; S2, S3 skipped; reopen
		cardBalance = new Decimal(500);
		const plan = { ...stampedPlan, totalMonths: 12, currentMonth: 1 };
		tx.installmentPlan.findMany.mockResolvedValue([plan]);
		cuts = [
			cut("S1", "2026-10-20T12:00:00.000Z"),
			cut("S2", "2026-11-20T12:00:00.000Z"),
			cut("S3", "2026-12-20T12:00:00.000Z"),
		];
		rows = billedOn("S1");
		prisma.transaction.findFirst.mockResolvedValue(appliedPayment("tx-A", 600));

		await service.remove("tx-A", "p1");

		expectReopened("tx-A", 2);

		// S4 bills 2, 3, 4 (catch-up rows live on S4; S2 and S3 stay empty); payoff;
		// S5 skipped; reopen
		Object.assign(plan, { currentMonth: 4 });
		cuts.push(cut("S4", "2027-01-20T12:00:00.000Z"), cut("S5", "2027-02-20T12:00:00.000Z"));
		rows.push(...billedOn("S4", 3));
		prisma.transaction.findFirst.mockResolvedValue(appliedPayment("tx-B", 600));

		await service.remove("tx-B", "p1");

		// 5 eligible − 4 billed = 1 (only S5), not S2 + S3 + S5 = 3
		expectReopened("tx-B", 1);
	});

	it("caps the installments to catch up on so the next cut's own installment still fits", async () => {
		cardBalance = new Decimal(500);
		// 6 months, 1 billed: at most 4 missed + the next cut's own = the 5 left
		cuts = Array.from({ length: 8 }, (_, i) =>
			cut(`S${i + 1}`, new Date(Date.UTC(2026, 9 + i, 20, 12)).toISOString()),
		);
		rows = billedOn("S1");
		prisma.transaction.findFirst.mockResolvedValue(appliedPayment("tx-A", 600));

		await service.remove("tx-A", "p1");

		expectReopened("tx-A", 4);
	});

	it("completes instead of reopening a paid-off plan whose last installment was billed", async () => {
		cardBalance = new Decimal(500);
		tx.installmentPlan.findMany.mockResolvedValue([{ ...stampedPlan, currentMonth: 6 }]);
		prisma.transaction.findFirst.mockResolvedValue(appliedPayment("tx-A", 600));

		await service.remove("tx-A", "p1");

		expect(tx.installmentPlan.update).toHaveBeenLastCalledWith({
			where: { id: "plan-1" },
			data: {
				status: "COMPLETED",
				paidOffByTransactionId: null,
				paidOffAt: null,
				missedInstallments: 0,
			},
		});
	});

	describe("card payments dated after today", () => {
		// Nov 9, 23:00 in Mexico City (UTC-6): today ends at 2026-11-10T05:59:59.999Z
		const NOW = new Date("2026-11-10T05:00:00.000Z");
		const LATE_TODAY = "2026-11-10T05:30:00.000Z";
		const TOMORROW = "2026-11-10T06:00:00.000Z";
		const realNow = Date.now;

		beforeEach(() => {
			Date.now = jest.fn(() => NOW.getTime());
			tx.profile = {
				findFirst: jest.fn().mockResolvedValue({ timezone: "America/Mexico_City" }),
			};
		});
		afterEach(() => {
			Date.now = realNow;
		});

		const create = (over: Record<string, unknown>) =>
			service.create("p1", {
				accountId: "acc-debit",
				destinationAccountId: "acc-credit",
				type: "PAYMENT" as TxType,
				amount: 600,
				...over,
			} as unknown as CreateTransactionDto);

		it("accepts a payment dated later today in the profile timezone", async () => {
			await create({ date: LATE_TODAY });

			expect(tx.profile.findFirst).toHaveBeenCalledWith({
				where: { id: "p1" },
				select: { timezone: true },
			});
			expect(tx.transaction.create).toHaveBeenCalled();
		});

		const payment = {
			accountId: "acc-debit",
			destinationAccountId: "acc-credit",
			type: "PAYMENT" as TxType,
			amount: 600,
		} as unknown as CreateTransactionDto;

		it("dates a payment sent without date on the local calendar day", async () => {
			await service.create("p1", payment, "America/Mexico_City", NOW);

			// Nov 9 23:00 in Mexico City is Nov 10 in UTC: stored on Nov 9
			expect(tx.transaction.create.mock.calls[0][0].data.date).toEqual(
				new Date("2026-11-09T00:00:00.000Z"),
			);
		});

		it("accepts a payment without date early in the day in Tokyo", async () => {
			// Nov 10 07:00 in Tokyo: the stored day start (Nov 10 00:00Z) is after now
			const tokyoNow = new Date("2026-11-09T22:00:00.000Z");
			Date.now = jest.fn(() => tokyoNow.getTime());
			tx.profile.findFirst.mockResolvedValue({ timezone: "Asia/Tokyo" });

			await service.create("p1", payment, "Asia/Tokyo", tokyoNow);

			expect(tx.transaction.create.mock.calls[0][0].data.date).toEqual(
				new Date("2026-11-10T00:00:00.000Z"),
			);
		});

		it("rejects a payment dated tomorrow with 400, before anything is written", async () => {
			await expect(create({ date: TOMORROW })).rejects.toThrow(
				new BadRequestException(
					"A credit card payment cannot be dated after today. Record it on the day it is made",
				),
			);
			expect(generation.generateForAccount).not.toHaveBeenCalled();
			expect(tx.transaction.create).not.toHaveBeenCalled();
			expect(tx.account.update).not.toHaveBeenCalled();
		});

		it("rejects an edit that moves a card payment to tomorrow", async () => {
			prisma.transaction.findFirst.mockResolvedValue({
				...appliedPayment("tx-pay", 600),
				date: new Date("2026-11-01T12:00:00.000Z"),
			});

			await expect(service.update("tx-pay", "p1", { date: TOMORROW })).rejects.toThrow(
				BadRequestException,
			);
			// Rejected before any balance or statement effect is reversed
			expect(generation.generateForAccount).not.toHaveBeenCalled();
			expect(tx.account.update).not.toHaveBeenCalled();
			expect(tx.transaction.update).not.toHaveBeenCalled();
		});

		it("does not check edits that keep the date and the card", async () => {
			prisma.transaction.findFirst.mockResolvedValue({
				...appliedPayment("tx-pay", 600),
				date: new Date("2026-11-01T12:00:00.000Z"),
			});

			await service.update("tx-pay", "p1", { amount: 700 });

			expect(tx.profile.findFirst).not.toHaveBeenCalled();
		});

		it("does not restrict a payment into a LOAN", async () => {
			const loan = { id: "acc-loan", type: "LOAN", balance: new Decimal(5000), profileId: "p1" };
			tx.account.findFirst.mockImplementation(({ where }) =>
				where.id === "acc-debit" ? source : loan,
			);

			await create({ destinationAccountId: "acc-loan", date: TOMORROW });

			expect(tx.transaction.create).toHaveBeenCalled();
			expect(tx.profile.findFirst).not.toHaveBeenCalled();
		});

		it.each(["INCOME", "EXPENSE"])("does not restrict a future-dated %s", async (type) => {
			await create({ type, destinationAccountId: undefined, date: TOMORROW });

			expect(tx.transaction.create).toHaveBeenCalled();
			expect(tx.profile.findFirst).not.toHaveBeenCalled();
		});
	});
});

// ─── Sign Convention: CREDIT balance = positive debt (bug fix) ──────────
//
// CREDIT accounts store balance as POSITIVE = debt used.
// EXPENSE increases debt (increment), PAYMENT (as destination) decreases debt (decrement).
// INCOME (rare on credit, e.g. refund) decreases debt (decrement).
// DEBIT/CASH/LOAN accounts keep the original sign convention unchanged.

describe("TransactionsService — applyBalance direction by account type (sign convention fix)", () => {
	let service: TransactionsService;
	let prisma: {
		account: Record<string, jest.Mock>;
		transaction: Record<string, jest.Mock>;
		category: Record<string, jest.Mock>;
		creditCard: Record<string, jest.Mock>;
		installmentPlan: Record<string, jest.Mock>;
		cardStatement: Record<string, jest.Mock>;
		$transaction: jest.Mock;
	};

	beforeEach(async () => {
		prisma = {
			account: {},
			transaction: {},
			category: {},
			creditCard: {},
			installmentPlan: {},
			cardStatement: {},
			$transaction: jest.fn(),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TransactionsService,
				{ provide: StatementGenerationService, useValue: generation },
				{ provide: PrismaService, useValue: prisma },
				{ provide: CreditCalculationService, useValue: {} },
			],
		}).compile();
		service = module.get(TransactionsService);
	});

	function setupBalanceMocks(account: {
		id: string;
		type: string;
		balance: Prisma.Decimal;
		profileId: string;
	}) {
		const tx: Record<string, Record<string, jest.Mock>> = {};
		tx.account = {
			findFirst: jest.fn().mockResolvedValue(account),
			update: jest.fn().mockResolvedValue(account),
		};
		tx.transaction = {
			create: jest.fn().mockResolvedValue({
				id: "tx-1",
				accountId: account.id,
				type: "EXPENSE",
				amount: new Decimal(0),
			}),
		};
		tx.category = { findFirst: jest.fn().mockResolvedValue(null) };
		tx.creditCard = { findFirst: jest.fn().mockResolvedValue(null) };
		tx.installmentPlan = { create: jest.fn().mockResolvedValue({}) };
		tx.cardStatement = {
			findFirst: jest.fn().mockResolvedValue(null),
			update: jest.fn().mockResolvedValue({}),
		};
		prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx));
		return tx;
	}

	function buildDto(
		accountId: string,
		type: TxType,
		amount: number,
		destinationAccountId: string | null = null,
	): CreateTransactionDto {
		return {
			accountId,
			destinationAccountId,
			categoryId: undefined,
			type,
			amount,
			description: "test",
			note: undefined,
			date: undefined,
		} as unknown as CreateTransactionDto;
	}

	// ── CREDIT: EXPENSE increments (more debt) ──

	it("(1) EXPENSE on CREDIT increments balance (more debt)", async () => {
		const tx = setupBalanceMocks({
			id: "acc-credit",
			type: "CREDIT",
			balance: new Decimal(3000),
			profileId: "p1",
		});

		await service.create("p1", buildDto("acc-credit", "EXPENSE", 500));

		const updateCall = tx.account.update.mock.calls.find((c) => c[0].where.id === "acc-credit");
		expect(updateCall).toBeDefined();
		expect(updateCall![0].data.balance).toEqual({ increment: 500 });
	});

	// ── CREDIT: PAYMENT (as destination) decrements (less debt) ──

	it("(2) PAYMENT destination CREDIT decrements balance (less debt)", async () => {
		const sourceAccount = {
			id: "acc-debit",
			type: "DEBIT",
			balance: new Decimal(10000),
			profileId: "p1",
		};
		const creditAccount = {
			id: "acc-credit",
			type: "CREDIT",
			balance: new Decimal(5000),
			profileId: "p1",
		};

		const tx: Record<string, Record<string, jest.Mock>> = {};
		tx.account = {
			findFirst: jest
				.fn()
				.mockResolvedValueOnce(sourceAccount)
				.mockResolvedValueOnce(creditAccount),
			update: jest.fn().mockResolvedValue(sourceAccount),
		};
		tx.transaction = { create: jest.fn().mockResolvedValue({ id: "tx-pay", type: "PAYMENT" }) };
		tx.category = { findFirst: jest.fn().mockResolvedValue(null) };
		tx.creditCard = { findFirst: jest.fn().mockResolvedValue(null) };
		tx.installmentPlan = { create: jest.fn(), findMany: jest.fn().mockResolvedValue([]) };
		tx.cardStatement = { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() };
		prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx));

		await service.create("p1", buildDto("acc-debit", "PAYMENT", 2000, "acc-credit"));

		// Find the update for the credit destination account
		const creditUpdate = tx.account.update.mock.calls.find((c) => c[0].where.id === "acc-credit");
		expect(creditUpdate).toBeDefined();
		expect(creditUpdate![0].data.balance).toEqual({ decrement: 2000 });
	});

	// ── CREDIT: INCOME decrements (paying down / refund) ──

	it("(3) INCOME on CREDIT decrements balance (refund / paying down)", async () => {
		const tx = setupBalanceMocks({
			id: "acc-credit",
			type: "CREDIT",
			balance: new Decimal(3000),
			profileId: "p1",
		});

		await service.create("p1", buildDto("acc-credit", "INCOME", 500));

		const updateCall = tx.account.update.mock.calls.find((c) => c[0].where.id === "acc-credit");
		expect(updateCall).toBeDefined();
		expect(updateCall![0].data.balance).toEqual({ decrement: 500 });
	});

	// ── DEBIT: unchanged — EXPENSE decrements ──

	it("(4) EXPENSE on DEBIT decrements balance (unchanged)", async () => {
		const tx = setupBalanceMocks({
			id: "acc-debit",
			type: "DEBIT",
			balance: new Decimal(10000),
			profileId: "p1",
		});

		await service.create("p1", buildDto("acc-debit", "EXPENSE", 500));

		const updateCall = tx.account.update.mock.calls.find((c) => c[0].where.id === "acc-debit");
		expect(updateCall).toBeDefined();
		expect(updateCall![0].data.balance).toEqual({ decrement: 500 });
	});

	// ── DEBIT: unchanged — INCOME increments ──

	it("(5) INCOME on DEBIT increments balance (unchanged)", async () => {
		const tx = setupBalanceMocks({
			id: "acc-debit",
			type: "DEBIT",
			balance: new Decimal(10000),
			profileId: "p1",
		});

		await service.create("p1", buildDto("acc-debit", "INCOME", 500));

		const updateCall = tx.account.update.mock.calls.find((c) => c[0].where.id === "acc-debit");
		expect(updateCall).toBeDefined();
		expect(updateCall![0].data.balance).toEqual({ increment: 500 });
	});

	// ── PAYMENT source DEBIT: decrements (unchanged) ──

	it("(6) PAYMENT source DEBIT decrements balance (unchanged)", async () => {
		const sourceAccount = {
			id: "acc-debit",
			type: "DEBIT",
			balance: new Decimal(10000),
			profileId: "p1",
		};
		const creditAccount = {
			id: "acc-credit",
			type: "CREDIT",
			balance: new Decimal(5000),
			profileId: "p1",
		};

		const tx: Record<string, Record<string, jest.Mock>> = {};
		tx.account = {
			findFirst: jest
				.fn()
				.mockResolvedValueOnce(sourceAccount)
				.mockResolvedValueOnce(creditAccount),
			update: jest.fn().mockResolvedValue(sourceAccount),
		};
		tx.transaction = { create: jest.fn().mockResolvedValue({ id: "tx-pay", type: "PAYMENT" }) };
		tx.category = { findFirst: jest.fn().mockResolvedValue(null) };
		tx.creditCard = { findFirst: jest.fn().mockResolvedValue(null) };
		tx.installmentPlan = { create: jest.fn(), findMany: jest.fn().mockResolvedValue([]) };
		tx.cardStatement = { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() };
		prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx));

		await service.create("p1", buildDto("acc-debit", "PAYMENT", 2000, "acc-credit"));

		const debitUpdate = tx.account.update.mock.calls.find((c) => c[0].where.id === "acc-debit");
		expect(debitUpdate).toBeDefined();
		expect(debitUpdate![0].data.balance).toEqual({ decrement: 2000 });
	});

	// ── TRANSFER source CREDIT: increments (more debt on credit) ──

	it("(7) TRANSFER source CREDIT increments balance (more debt)", async () => {
		const creditAccount = {
			id: "acc-credit",
			type: "CREDIT",
			balance: new Decimal(5000),
			profileId: "p1",
		};
		const debitAccount = {
			id: "acc-debit",
			type: "DEBIT",
			balance: new Decimal(1000),
			profileId: "p1",
		};

		const tx: Record<string, Record<string, jest.Mock>> = {};
		tx.account = {
			findFirst: jest.fn().mockResolvedValueOnce(creditAccount).mockResolvedValueOnce(debitAccount),
			update: jest.fn().mockResolvedValue(creditAccount),
		};
		tx.transaction = { create: jest.fn().mockResolvedValue({ id: "tx-tx", type: "TRANSFER" }) };
		tx.category = { findFirst: jest.fn().mockResolvedValue(null) };
		tx.creditCard = { findFirst: jest.fn().mockResolvedValue(null) };
		tx.installmentPlan = { create: jest.fn(), findMany: jest.fn().mockResolvedValue([]) };
		tx.cardStatement = { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() };
		prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx));

		await service.create("p1", buildDto("acc-credit", "TRANSFER", 2000, "acc-debit"));

		const creditUpdate = tx.account.update.mock.calls.find((c) => c[0].where.id === "acc-credit");
		expect(creditUpdate).toBeDefined();
		expect(creditUpdate![0].data.balance).toEqual({ increment: 2000 });
	});
});

describe("QueryTransactionsDto validation", () => {
	it("rejects an invalid sortBy value", async () => {
		const instance = plainToInstance(QueryTransactionsDto, { sortBy: "invalid" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		const fieldErrors = errors.filter((e) => e.property === "sortBy");
		expect(fieldErrors.length).toBeGreaterThan(0);
	});

	it("rejects an invalid order value", async () => {
		const instance = plainToInstance(QueryTransactionsDto, { order: "sideways" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		const fieldErrors = errors.filter((e) => e.property === "order");
		expect(fieldErrors.length).toBeGreaterThan(0);
	});
});

// ─── Early payoff → PAID_OFF (T-069) ────────────────────────────────────
//
// A PAYMENT that leaves the CREDIT card balance at <= 0 settles every ACTIVE
// installment plan of that card early.

describe("TransactionsService — early payoff marks installment plans PAID_OFF (create)", () => {
	let service: TransactionsService;
	let prisma: { $transaction: jest.Mock };

	beforeEach(async () => {
		prisma = { $transaction: jest.fn() };
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TransactionsService,
				{ provide: StatementGenerationService, useValue: generation },
				{ provide: PrismaService, useValue: prisma },
				{ provide: CreditCalculationService, useValue: {} },
			],
		}).compile();
		service = module.get(TransactionsService);
	});

	/** PAYMENT from DEBIT to `destType`; `balanceAfter` is the destination balance read back. */
	function setup(
		destType: "CREDIT" | "LOAN",
		balanceAfter: Prisma.Decimal,
		autoPayOffPlans = true,
	) {
		const source = { id: "acc-debit", type: "DEBIT", balance: new Decimal(10000), profileId: "p1" };
		const dest = { id: "acc-dest", type: destType, balance: new Decimal(3000), profileId: "p1" };
		const tx: Record<string, Record<string, jest.Mock>> = {
			account: {
				findFirst: jest
					.fn()
					.mockResolvedValueOnce(source)
					.mockResolvedValueOnce(dest)
					.mockResolvedValueOnce({ balance: balanceAfter }),
				update: jest.fn().mockResolvedValue({}),
			},
			transaction: { create: jest.fn().mockResolvedValue({ id: "tx-payment" }) },
			category: { findFirst: jest.fn() },
			cardStatement: { findFirst: jest.fn().mockResolvedValue(null) },
			creditCard: {
				findFirst: jest.fn().mockResolvedValue({ autoPayOffPlans }),
			},
			installmentPlan: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
		};
		prisma.$transaction.mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));
		return tx;
	}

	function paymentDto(amount: number): CreateTransactionDto {
		return {
			accountId: "acc-debit",
			destinationAccountId: "acc-dest",
			type: "PAYMENT" as TxType,
			amount,
			date: "2026-11-10T12:00:00.000Z",
		} as unknown as CreateTransactionDto;
	}

	it("(1) PAYMENT that clears the card marks its ACTIVE plans PAID_OFF", async () => {
		const tx = setup("CREDIT", new Decimal(0));

		await service.create("p1", paymentDto(3000));

		expect(tx.account.findFirst).toHaveBeenLastCalledWith({
			where: { id: "acc-dest" },
			select: { balance: true },
		});
		expect(tx.installmentPlan.updateMany).toHaveBeenCalledWith({
			where: { status: "ACTIVE", transaction: { accountId: "acc-dest" } },
			data: {
				status: "PAID_OFF",
				paidOffByTransactionId: "tx-payment",
				paidOffAt: new Date("2026-11-10T12:00:00.000Z"),
			},
		});
	});

	it("(6) paying plans off keeps a pending catch-up (missedInstallments untouched)", async () => {
		const tx = setup("CREDIT", new Decimal(0));

		await service.create("p1", paymentDto(3000));

		// A cut not generated yet still bills the catch-up when the payoff is dated after it
		const { data } = tx.installmentPlan.updateMany.mock.calls[0][0];
		expect(data).toMatchObject({ status: "PAID_OFF" });
		expect(data).not.toHaveProperty("missedInstallments");
	});

	it("(2) overpayment leaving a saldo a favor also pays plans off", async () => {
		const tx = setup("CREDIT", new Decimal(-250));

		await service.create("p1", paymentDto(3250));

		expect(tx.installmentPlan.updateMany).toHaveBeenCalledTimes(1);
	});

	it("(3) partial PAYMENT leaving debt > 0 keeps plans ACTIVE", async () => {
		const tx = setup("CREDIT", new Decimal("0.01"));

		await service.create("p1", paymentDto(2999.99));

		expect(tx.installmentPlan.updateMany).not.toHaveBeenCalled();
	});

	it("(5) a card with autoPayOffPlans = false keeps its plans ACTIVE when cleared", async () => {
		const tx = setup("CREDIT", new Decimal(-250), false);

		await service.create("p1", paymentDto(3250));

		expect(tx.creditCard.findFirst).toHaveBeenCalledWith({
			where: { accountId: "acc-dest" },
			select: { autoPayOffPlans: true },
		});
		expect(tx.installmentPlan.updateMany).not.toHaveBeenCalled();
	});

	it("(4) PAYMENT to a LOAN never touches installment plans", async () => {
		const tx = setup("LOAN", new Decimal(0));

		await service.create("p1", paymentDto(3000));

		expect(tx.installmentPlan.updateMany).not.toHaveBeenCalled();
	});
});

// ─── INSTALLMENT is system-only (T-070) ─────────────────────────────────

describe("TransactionsService — INSTALLMENT rows are read-only", () => {
	let service: TransactionsService;
	let prisma: { transaction: { findFirst: jest.Mock }; $transaction: jest.Mock };
	let tx: Record<string, Record<string, jest.Mock>>;

	beforeEach(async () => {
		tx = {
			account: {
				findFirst: jest
					.fn()
					.mockResolvedValue({ id: "acc-credit", type: "CREDIT", profileId: "p1" }),
				update: jest.fn().mockResolvedValue({}),
			},
			transaction: {
				delete: jest.fn().mockResolvedValue({}),
				update: jest.fn(),
				count: jest.fn().mockResolvedValue(0),
			},
		};
		prisma = {
			transaction: { findFirst: jest.fn() },
			$transaction: jest.fn(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TransactionsService,
				{ provide: StatementGenerationService, useValue: generation },
				{ provide: PrismaService, useValue: prisma },
				{ provide: CreditCalculationService, useValue: {} },
			],
		}).compile();
		service = module.get(TransactionsService);
	});

	function row(type: string, statementId: string | null = null) {
		return {
			id: "tx-1",
			accountId: "acc-credit",
			destinationAccountId: null,
			categoryId: null,
			type,
			amount: new Decimal(1000),
			description: "Laptop (1/3)",
			note: null,
			date: new Date(2026, 9, 15),
			statementId,
		};
	}

	it("rejects updating an INSTALLMENT transaction with 400", async () => {
		prisma.transaction.findFirst.mockResolvedValue(row("INSTALLMENT"));

		await expect(service.update("tx-1", "p1", { amount: 1 })).rejects.toThrow(BadRequestException);
		expect(tx.account.update).not.toHaveBeenCalled();
		expect(tx.transaction.update).not.toHaveBeenCalled();
	});

	it("rejects deleting an INSTALLMENT transaction with 400", async () => {
		prisma.transaction.findFirst.mockResolvedValue(row("INSTALLMENT"));

		await expect(service.remove("tx-1", "p1")).rejects.toThrow(BadRequestException);
		expect(tx.transaction.delete).not.toHaveBeenCalled();
	});

	it("rejects updating a transaction linked to a generated statement with 400", async () => {
		prisma.transaction.findFirst.mockResolvedValue(row("EXPENSE", "stmt-1"));

		await expect(service.update("tx-1", "p1", { amount: 1 })).rejects.toThrow(BadRequestException);
		expect(tx.account.update).not.toHaveBeenCalled();
		expect(tx.transaction.update).not.toHaveBeenCalled();
	});

	it("rejects deleting a transaction linked to a generated statement with 400", async () => {
		prisma.transaction.findFirst.mockResolvedValue(row("EXPENSE", "stmt-1"));

		await expect(service.remove("tx-1", "p1")).rejects.toThrow(BadRequestException);
		expect(tx.transaction.delete).not.toHaveBeenCalled();
	});

	it("still deletes a regular EXPENSE and reverses its balance", async () => {
		prisma.transaction.findFirst.mockResolvedValue(row("EXPENSE"));

		await service.remove("tx-1", "p1");

		expect(tx.account.update).toHaveBeenCalledWith({
			where: { id: "acc-credit" },
			data: { balance: { increment: -1000 } },
		});
		expect(tx.transaction.delete).toHaveBeenCalledWith({ where: { id: "tx-1" } });
	});
});

describe("TransactionsService — refunds of installment purchases", () => {
	let service: TransactionsService;
	let prisma: { transaction: { findFirst: jest.Mock }; $transaction: jest.Mock };
	let tx: Record<string, Record<string, jest.Mock>>;
	let queryRaw: jest.Mock;
	let gen: { generateForAccount: jest.Mock };
	const calls: string[] = [];
	const refundDate = new Date(2026, 10, 3, 12);

	function plan(over: Record<string, unknown> = {}) {
		return {
			id: "plan-1",
			status: "CANCELLED",
			cancelledAt: refundDate,
			totalMonths: 6,
			currentMonth: 1,
			transaction: { id: "tx-purchase", amount: new Decimal(12000) },
			refunds: [],
			...over,
		};
	}

	beforeEach(async () => {
		calls.length = 0;
		tx = {
			account: {
				findFirst: jest
					.fn()
					.mockResolvedValue({ id: "acc-credit", type: "CREDIT", profileId: "p1" }),
				update: jest.fn().mockImplementation(async () => {
					calls.push("balance");
				}),
			},
			transaction: {
				delete: jest.fn().mockResolvedValue({}),
				update: jest.fn(),
				count: jest.fn().mockResolvedValue(0),
			},
			cardStatement: {
				findFirst: jest.fn().mockResolvedValue({ periodEnd: new Date(2026, 9, 15, 23, 59) }),
			},
			installmentPlan: {
				findFirst: jest.fn().mockImplementation(async () => {
					calls.push("read-plan");
					return plan();
				}),
				findUnique: jest.fn().mockResolvedValue(null),
				update: jest.fn(),
			},
		};
		queryRaw = jest.fn().mockImplementation(async () => {
			calls.push("lock");
			return [];
		});
		Object.assign(tx, { $queryRaw: queryRaw });
		gen = {
			generateForAccount: jest.fn().mockImplementation(async () => {
				calls.push("generate");
			}),
		};
		prisma = {
			transaction: {
				findFirst: jest.fn().mockResolvedValue({
					id: "refund-1",
					accountId: "acc-credit",
					destinationAccountId: null,
					categoryId: null,
					type: "INCOME",
					amount: new Decimal(12000),
					description: "Laptop (refund)",
					note: null,
					date: refundDate,
					statementId: null,
					parentTransactionId: null,
					refundedPlanId: "plan-1",
				}),
			},
			$transaction: jest.fn(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TransactionsService,
				{ provide: StatementGenerationService, useValue: gen },
				{ provide: PrismaService, useValue: prisma },
				CreditCalculationService,
			],
		}).compile();
		service = module.get(TransactionsService);
	});

	it("rejects editing a refund row with 400", async () => {
		await expect(service.update("refund-1", "p1", { description: "x" })).rejects.toThrow(
			"installment plan refund flow",
		);
		expect(tx.account.update).not.toHaveBeenCalled();
		expect(tx.transaction.update).not.toHaveBeenCalled();
	});

	it("deletes a refund before the next cut, reverses the credit and reopens the plan", async () => {
		await service.remove("refund-1", "p1");

		// Pending cuts first, then the plan row lock, before any balance effect is reversed;
		// the plan is re-read for the reopen check only under that lock
		expect(calls).toEqual(["generate", "lock", "balance", "read-plan"]);
		const [sql, planId] = queryRaw.mock.calls[0];
		expect(sql.join("?")).toBe("SELECT id FROM installment_plans WHERE id = ? FOR UPDATE");
		expect(planId).toBe("plan-1");
		expect(gen.generateForAccount).toHaveBeenCalledWith(tx, "acc-credit");
		// INCOME into a card reversed: the debt grows back by the refund
		expect(tx.account.update).toHaveBeenCalledWith({
			where: { id: "acc-credit" },
			data: { balance: { decrement: -12000 } },
		});
		expect(tx.transaction.delete).toHaveBeenCalledWith({ where: { id: "refund-1" } });
		expect(tx.installmentPlan.update).toHaveBeenCalledWith({
			where: { id: "plan-1" },
			data: { status: "ACTIVE", cancelledAt: null },
		});
	});

	it("completes instead of reopening a cancelled plan whose last installment was billed", async () => {
		tx.installmentPlan.findFirst.mockResolvedValue(plan({ currentMonth: 6 }));

		await service.remove("refund-1", "p1");

		expect(tx.installmentPlan.update).toHaveBeenCalledWith({
			where: { id: "plan-1" },
			data: { status: "COMPLETED", cancelledAt: null },
		});
	});

	it("keeps the plan cancelled when the remaining refunds still cover the purchase", async () => {
		tx.installmentPlan.findFirst.mockResolvedValue(
			plan({ refunds: [{ amount: new Decimal(12000) }] }),
		);

		await service.remove("refund-1", "p1");

		expect(tx.transaction.delete).toHaveBeenCalled();
		expect(tx.installmentPlan.update).not.toHaveBeenCalled();
	});

	it("does not touch an ACTIVE plan when a partial refund is deleted", async () => {
		tx.installmentPlan.findFirst.mockResolvedValue(plan({ status: "ACTIVE", cancelledAt: null }));

		await service.remove("refund-1", "p1");

		expect(tx.transaction.delete).toHaveBeenCalled();
		expect(tx.installmentPlan.update).not.toHaveBeenCalled();
	});

	it("rejects deleting a refund once a cut was generated on or after its date", async () => {
		tx.cardStatement.findFirst.mockResolvedValue({ periodEnd: new Date(2026, 10, 15, 23, 59) });

		await expect(service.remove("refund-1", "p1")).rejects.toThrow(
			"already included in a statement cut",
		);
		expect(gen.generateForAccount).toHaveBeenCalled();
		expect(queryRaw).not.toHaveBeenCalled();
		expect(tx.account.update).not.toHaveBeenCalled();
		expect(tx.transaction.delete).not.toHaveBeenCalled();
		expect(tx.installmentPlan.update).not.toHaveBeenCalled();
	});

	it("rejects deleting the purchase of a plan with refunds", async () => {
		prisma.transaction.findFirst.mockResolvedValue({
			id: "tx-purchase",
			accountId: "acc-credit",
			destinationAccountId: null,
			type: "EXPENSE",
			amount: new Decimal(12000),
			date: new Date(2026, 10, 1),
			statementId: null,
			parentTransactionId: null,
			refundedPlanId: null,
		});
		tx.transaction.count.mockResolvedValue(1);

		await expect(service.remove("tx-purchase", "p1")).rejects.toThrow("Delete the refunds first");
		expect(tx.transaction.count).toHaveBeenCalledWith({
			where: { refundedPlan: { transactionId: "tx-purchase" } },
		});
		expect(tx.account.update).not.toHaveBeenCalled();
		expect(tx.transaction.delete).not.toHaveBeenCalled();
	});

	describe("editing the purchase of an installment plan", () => {
		beforeEach(() => {
			prisma.transaction.findFirst.mockResolvedValue({
				id: "tx-purchase",
				accountId: "acc-credit",
				destinationAccountId: null,
				categoryId: null,
				type: "EXPENSE",
				amount: new Decimal(12000),
				description: "Laptop",
				note: null,
				date: new Date(2026, 10, 1),
				statementId: null,
				commissionType: null,
				parentTransactionId: null,
				refundedPlanId: null,
			});
			tx.creditCard = { findFirst: jest.fn().mockResolvedValue(null) };
			tx.transaction.update.mockImplementation(async ({ data }) => ({
				id: "tx-purchase",
				...data,
			}));
		});

		it("rejects editing a purchase whose plan has refunds", async () => {
			tx.installmentPlan.findUnique.mockResolvedValue({ status: "ACTIVE" });
			tx.transaction.count.mockResolvedValue(1);

			await expect(service.update("tx-purchase", "p1", { amount: 9000 })).rejects.toThrow(
				new BadRequestException(
					"This purchase has refunds recorded against its installment plan. Delete the refunds first",
				),
			);
			expect(tx.installmentPlan.findUnique).toHaveBeenCalledWith({
				where: { transactionId: "tx-purchase" },
				select: { status: true },
			});
			expect(tx.transaction.count).toHaveBeenCalledWith({
				where: { refundedPlan: { transactionId: "tx-purchase" } },
			});
			expect(tx.account.update).not.toHaveBeenCalled();
			expect(tx.transaction.update).not.toHaveBeenCalled();
		});

		it("rejects editing a purchase whose plan was CANCELLED", async () => {
			tx.installmentPlan.findUnique.mockResolvedValue({ status: "CANCELLED" });

			await expect(service.update("tx-purchase", "p1", { description: "x" })).rejects.toThrow(
				"was cancelled by its refunds",
			);
			expect(tx.account.update).not.toHaveBeenCalled();
			expect(tx.transaction.update).not.toHaveBeenCalled();
		});

		it("keeps editing a plan purchase without refunds", async () => {
			tx.installmentPlan.findUnique.mockResolvedValue({ status: "ACTIVE" });

			await service.update("tx-purchase", "p1", { description: "Work laptop" });

			expect(tx.transaction.count).toHaveBeenCalledTimes(1);
			expect(tx.transaction.update).toHaveBeenCalledTimes(1);
			expect(tx.transaction.update.mock.calls[0][0].data.description).toBe("Work laptop");
		});

		/** Plan as read by the edit checks: status first, then the full row with its rows count. */
		function planOnRead(over: Record<string, unknown> = {}) {
			const full = {
				id: "plan-1",
				transactionId: "tx-purchase",
				type: "MSI",
				totalMonths: 12,
				currentMonth: 0,
				importedMonths: 0,
				monthlyAmount: new Decimal(1000),
				interestRate: null,
				amortization: "FRENCH",
				status: "ACTIVE",
				payoffRequestedAt: null,
				_count: { installments: 0 },
				...over,
			};
			tx.installmentPlan.findUnique.mockImplementation(async ({ select }) =>
				select ? { status: full.status } : full,
			);
		}

		describe("once the plan billed an installment, has a payoff request or is not ACTIVE", () => {
			it.each([
				["an INSTALLMENT row exists", { _count: { installments: 1 } }, { amount: 9000 }],
				["currentMonth is past the imported months", { currentMonth: 1 }, { date: "2026-11-02" }],
				["a payoff is requested", { payoffRequestedAt: new Date(2026, 10, 5) }, { amount: 100 }],
				["the plan is PAID_OFF", { status: "PAID_OFF" }, { accountId: "acc-other" }],
			])("rejects a financial edit with 400 when %s", async (_label, over, dto) => {
				planOnRead(over);

				await expect(service.update("tx-purchase", "p1", dto)).rejects.toThrow(
					"its amount, date, account and type can no longer change",
				);
				// Pending cuts are generated first, so "billed" is up to date
				expect(gen.generateForAccount).toHaveBeenCalledWith(tx, "acc-credit");
				expect(tx.account.update).not.toHaveBeenCalled();
				expect(tx.transaction.update).not.toHaveBeenCalled();
				expect(tx.installmentPlan.update).not.toHaveBeenCalled();
			});

			it("still edits description, category and note", async () => {
				planOnRead({ _count: { installments: 3 }, currentMonth: 3 });

				await service.update("tx-purchase", "p1", {
					description: "Work laptop",
					note: "for the office",
					amount: 12000, // unchanged value: not a financial edit
				});

				expect(gen.generateForAccount).not.toHaveBeenCalled();
				expect(tx.transaction.update.mock.calls[0][0].data).toMatchObject({
					description: "Work laptop",
					note: "for the office",
				});
				expect(tx.installmentPlan.update).not.toHaveBeenCalled();
			});
		});

		describe("while the plan has billed nothing and is ACTIVE", () => {
			it("rejects changing the purchase type (it must stay an EXPENSE)", async () => {
				planOnRead();

				await expect(
					service.update("tx-purchase", "p1", {
						type: "INCOME",
					} as unknown as UpdateTransactionDto),
				).rejects.toThrow("must stay an EXPENSE");
				expect(tx.transaction.update).not.toHaveBeenCalled();
			});

			it("MSI: recomputes monthlyAmount = amount / months with the new amount", async () => {
				planOnRead();

				await service.update("tx-purchase", "p1", { amount: 9000 });

				expect(tx.transaction.update.mock.calls[0][0].data.amount).toBe(9000);
				const update = tx.installmentPlan.update.mock.calls[0][0];
				expect(update.where).toEqual({ id: "plan-1" });
				expect(update.data.monthlyAmount.toFixed(2)).toBe("750.00");
				expect(update.data.interestRate).toBeNull();
				expect(update.data.amortization).toBe("FRENCH");
			});

			it("MSCI: recomputes the French payment at the plan's rate", async () => {
				planOnRead({
					type: "MSCI",
					totalMonths: 6,
					monthlyAmount: new Decimal(214231),
					interestRate: new Decimal("0.24"),
				});

				await service.update("tx-purchase", "p1", { amount: 600000 });

				const { data } = tx.installmentPlan.update.mock.calls[0][0];
				// 600,000 cents at 24% annual over 6, French: 107,115.49 → 107,115 whole cents
				expect(data.monthlyAmount.toNumber()).toBe(107115);
				expect(data.interestRate.toFixed(4)).toBe("0.2400");
				expect(data.amortization).toBe("FRENCH");
			});

			it("rejects an amount edit on a LEGACY_FLAT plan (it must not become FRENCH)", async () => {
				planOnRead({
					type: "MSCI",
					totalMonths: 6,
					monthlyAmount: new Decimal("2480"),
					interestRate: new Decimal("0.24"),
					amortization: "LEGACY_FLAT",
				});

				await expect(service.update("tx-purchase", "p1", { amount: 6000 })).rejects.toThrow(
					new BadRequestException(
						"Legacy installment plans cannot change their amount; delete and recreate the purchase",
					),
				);
				expect(tx.account.update).not.toHaveBeenCalled();
				expect(tx.transaction.update).not.toHaveBeenCalled();
				expect(tx.installmentPlan.update).not.toHaveBeenCalled();
			});

			it("still moves the date of a LEGACY_FLAT plan purchase", async () => {
				planOnRead({
					type: "MSCI",
					interestRate: new Decimal("0.24"),
					amortization: "LEGACY_FLAT",
				});

				await service.update("tx-purchase", "p1", { date: "2026-11-02T12:00:00.000Z" });

				expect(tx.transaction.update).toHaveBeenCalledTimes(1);
				expect(tx.installmentPlan.update).not.toHaveBeenCalled();
			});

			it.each([
				["on the last cut's day", { date: "2026-10-15T12:00:00.000Z" }, "acc-credit"],
				["before the last cut", { date: "2026-10-01T12:00:00.000Z" }, "acc-credit"],
				["on another card whose last cut covers the date", { accountId: "acc-other" }, "acc-other"],
			])("rejects moving the purchase into a cut period (%s)", async (_label, dto, cardAccount) => {
				planOnRead();
				// acc-credit's last cut ends Oct 15; acc-other's already covers Nov 1
				tx.cardStatement.findFirst.mockImplementation(async ({ where }) => ({
					periodEnd:
						where.creditCard.accountId === "acc-other"
							? new Date(2026, 10, 15, 23, 59)
							: new Date(2026, 9, 15, 23, 59),
				}));

				await expect(service.update("tx-purchase", "p1", dto)).rejects.toThrow(
					"already generated on that card",
				);
				expect(tx.cardStatement.findFirst).toHaveBeenCalledWith({
					where: { creditCard: { accountId: cardAccount }, isActive: true },
					orderBy: { periodEnd: "desc" },
					select: { periodEnd: true },
				});
				expect(tx.account.update).not.toHaveBeenCalled();
				expect(tx.transaction.update).not.toHaveBeenCalled();
			});

			it("moves the purchase to another card when the date is after its last cut", async () => {
				planOnRead();

				await service.update("tx-purchase", "p1", { accountId: "acc-other" });

				expect(gen.generateForAccount).toHaveBeenCalledWith(tx, "acc-other");
				expect(tx.transaction.update.mock.calls[0][0].data.accountId).toBe("acc-other");
			});

			it("does not check the cuts when only the amount changes", async () => {
				planOnRead();

				await service.update("tx-purchase", "p1", { amount: 9000 });

				expect(tx.cardStatement.findFirst).not.toHaveBeenCalled();
			});

			it("moves the date without touching the plan terms", async () => {
				planOnRead();

				await service.update("tx-purchase", "p1", { date: "2026-11-02T12:00:00.000Z" });

				expect(tx.transaction.update.mock.calls[0][0].data.date).toEqual(
					new Date("2026-11-02T12:00:00.000Z"),
				);
				expect(tx.installmentPlan.update).not.toHaveBeenCalled();
			});
		});
	});
});

describe("Create/UpdateTransactionDto — INSTALLMENT is not user-creatable", () => {
	const base = { accountId: "acc-1", amount: 100 };

	it("CreateTransactionDto rejects type INSTALLMENT", async () => {
		const dto = plainToInstance(CreateTransactionDto, { ...base, type: "INSTALLMENT" });
		const errors = await validate(dto);
		expect(errors.map((e) => e.property)).toEqual(["type"]);
	});

	it("CreateTransactionDto accepts type EXPENSE", async () => {
		const dto = plainToInstance(CreateTransactionDto, { ...base, type: "EXPENSE" });
		expect(await validate(dto)).toHaveLength(0);
	});

	it("UpdateTransactionDto rejects type INSTALLMENT", async () => {
		const dto = plainToInstance(UpdateTransactionDto, { type: "INSTALLMENT" });
		const errors = await validate(dto);
		expect(errors.map((e) => e.property)).toEqual(["type"]);
	});

	it("QueryTransactionsDto allows filtering by INSTALLMENT", async () => {
		const dto = plainToInstance(QueryTransactionsDto, { type: "INSTALLMENT" });
		expect(await validate(dto)).toHaveLength(0);
	});
});

describe("CreateTransactionDto — msiRate bounds apply only to MSCI", () => {
	const purchase = { accountId: "acc-1", amount: 6000, type: "EXPENSE", msiMonths: 12 };
	const errorsOf = async (body: Record<string, unknown>) =>
		(await validate(plainToInstance(CreateTransactionDto, body), { whitelist: true })).map(
			(e) => e.property,
		);

	it.each([
		["above the maximum", 12],
		["negative", -1],
		["with more than 4 decimals", 0.123456],
	])("accepts an MSI purchase with an msiRate %s (it is ignored)", async (_label, msiRate) => {
		expect(await errorsOf({ ...purchase, msiType: "MSI", msiRate })).toEqual([]);
	});

	it.each([
		["above the maximum", 12],
		["negative", -1],
		["with more than 4 decimals", 0.123456],
	])("rejects an MSCI purchase with an msiRate %s", async (_label, msiRate) => {
		expect(await errorsOf({ ...purchase, msiType: "MSCI", msiRate })).toEqual(["msiRate"]);
	});

	it("accepts a valid MSCI rate", async () => {
		expect(await errorsOf({ ...purchase, msiType: "MSCI", msiRate: 0.24 })).toEqual([]);
	});

	it("leaves a missing MSCI rate to the service (clearer 400)", async () => {
		expect(await errorsOf({ ...purchase, msiType: "MSCI" })).toEqual([]);
	});

	it("ignores an msiRate sent without msiType (no plan is created)", async () => {
		expect(
			await errorsOf({ accountId: "acc-1", amount: 10, type: "EXPENSE", msiRate: 50 }),
		).toEqual([]);
	});
});

// ─── Cash advances (disposición de efectivo) ────────────────────────────

// Amounts in integer cents
describe("TransactionsService — cash advance fee and over-limit", () => {
	interface Row {
		id: string;
		accountId: string;
		destinationAccountId: string | null;
		type: string;
		amount: Prisma.Decimal;
		date: Date;
		statementId: string | null;
		commissionType: string | null;
		parentTransactionId: string | null;
		description?: string | null;
	}

	let service: TransactionsService;
	let rows: Row[];
	let balances: Record<string, Prisma.Decimal>;
	let card: {
		creditLimit: Prisma.Decimal;
		overLimitTolerance: Prisma.Decimal;
		cashAdvanceFeeRate: Prisma.Decimal;
	};
	const types: Record<string, string> = {
		"acc-credit": "CREDIT",
		"acc-debit": "DEBIT",
		"acc-loan": "LOAN",
	};

	beforeEach(async () => {
		rows = [];
		balances = {
			"acc-credit": new Decimal(0),
			"acc-debit": new Decimal(0),
			"acc-loan": new Decimal(500000),
		};
		card = {
			creditLimit: new Decimal(1000000),
			overLimitTolerance: new Decimal(0),
			cashAdvanceFeeRate: new Decimal("0.065"),
		};
		let seq = 0;
		const byId = (id: string) => rows.find((r) => r.id === id) ?? null;
		const tx = {
			account: {
				findFirst: jest.fn(async ({ where }: { where: { id: string } }) => ({
					id: where.id,
					type: types[where.id],
					balance: balances[where.id],
					profileId: "p1",
				})),
				update: jest.fn(
					async ({
						where,
						data,
					}: {
						where: { id: string };
						data: { balance: { increment?: number; decrement?: number } };
					}) => {
						const { increment = 0, decrement = 0 } = data.balance;
						balances[where.id] = balances[where.id].add(increment).sub(decrement);
						return {};
					},
				),
			},
			creditCard: {
				findFirst: jest.fn(async ({ where }: { where: { accountId: string } }) =>
					where.accountId === "acc-credit" ? card : null,
				),
			},
			category: { findFirst: jest.fn().mockResolvedValue(null) },
			transaction: {
				create: jest.fn(async ({ data }: { data: Partial<Row> }) => {
					seq += 1;
					const row = {
						id: `tx-${seq}`,
						destinationAccountId: null,
						statementId: null,
						commissionType: null,
						parentTransactionId: null,
						...data,
						amount: new Decimal(data.amount ?? 0),
					} as Row;
					rows.push(row);
					return row;
				}),
				update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
					const row = byId(where.id) as Row;
					Object.assign(row, data, { amount: new Decimal(data.amount ?? row.amount) });
					return row;
				}),
				findMany: jest.fn(async ({ where }: { where: { parentTransactionId: string } }) =>
					rows.filter((r) => r.parentTransactionId === where.parentTransactionId),
				),
				deleteMany: jest.fn(async ({ where }: { where: { parentTransactionId: string } }) => {
					rows = rows.filter((r) => r.parentTransactionId !== where.parentTransactionId);
					return {};
				}),
				delete: jest.fn(async ({ where }: { where: { id: string } }) => {
					rows = rows.filter((r) => r.id !== where.id);
					return {};
				}),
			},
			// No purchase here is financed by an installment plan
			installmentPlan: { findUnique: jest.fn().mockResolvedValue(null) },
		};
		const prisma = {
			transaction: {
				findFirst: jest.fn(async ({ where }: { where: { id: string } }) => byId(where.id)),
			},
			$transaction: jest.fn(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TransactionsService,
				CreditCalculationService,
				{ provide: StatementGenerationService, useValue: generation },
				{ provide: PrismaService, useValue: prisma },
			],
		}).compile();
		service = module.get(TransactionsService);
	});

	function advance(amount: number, type: TxType = "TRANSFER", destination = "acc-debit") {
		return service.create("p1", {
			accountId: "acc-credit",
			destinationAccountId: destination,
			type,
			amount,
			date: "2026-10-05T12:00:00.000Z",
		} as unknown as CreateTransactionDto);
	}

	const fees = () => rows.filter((r) => r.parentTransactionId !== null);

	it("posts a CASH_ADVANCE fee of amount × rate + IVA linked to the advance", async () => {
		const created = await advance(100000);

		expect(fees()).toHaveLength(1);
		const [fee] = fees();
		expect(fee).toMatchObject({
			accountId: "acc-credit",
			type: "EXPENSE",
			commissionType: "CASH_ADVANCE",
			parentTransactionId: created.id,
			date: created.date,
			description: "Cash advance fee (6.5% + IVA)",
		});
		expect(fee.amount.toNumber()).toBe(7540);
		expect(balances["acc-credit"].toNumber()).toBe(107540);
		expect(balances["acc-debit"].toNumber()).toBe(100000);
	});

	it("posts no fee when the card's fee rate is 0", async () => {
		card.cashAdvanceFeeRate = new Decimal(0);

		await advance(100000);

		expect(fees()).toHaveLength(0);
		expect(balances["acc-credit"].toNumber()).toBe(100000);
	});

	it("recalculates the fee when the advance amount changes", async () => {
		const created = await advance(100000);

		await service.update(created.id, "p1", { amount: 200000 });

		expect(fees()).toHaveLength(1);
		expect(fees()[0].amount.toNumber()).toBe(15080);
		expect(balances["acc-credit"].toNumber()).toBe(215080);
		expect(balances["acc-debit"].toNumber()).toBe(200000);
	});

	it("removes the fee and restores both balances when the advance is deleted", async () => {
		const created = await advance(100000);

		await service.remove(created.id, "p1");

		expect(rows).toHaveLength(0);
		expect(balances["acc-credit"].toNumber()).toBe(0);
		expect(balances["acc-debit"].toNumber()).toBe(0);
	});

	it("keeps fee rows read-only", async () => {
		await advance(100000);
		const [fee] = fees();

		await expect(service.update(fee.id, "p1", { amount: 1 })).rejects.toThrow(BadRequestException);
		await expect(service.remove(fee.id, "p1")).rejects.toThrow(BadRequestException);
		expect(fees()).toHaveLength(1);
	});

	it("rejects a TRANSFER or a PAYMENT out of the card over the limit on create", async () => {
		balances["acc-credit"] = new Decimal(950000);

		await expect(advance(60000)).rejects.toThrow(BadRequestException);
		await expect(advance(60000, "PAYMENT", "acc-loan")).rejects.toThrow(BadRequestException);
		expect(rows).toHaveLength(0);
	});

	it("charges the fee on a PAYMENT drawn from the card", async () => {
		await advance(100000, "PAYMENT", "acc-loan");

		expect(fees()[0].amount.toNumber()).toBe(7540);
		expect(balances["acc-loan"].toNumber()).toBe(400000);
	});

	it("does not over-limit check the fee itself", async () => {
		// 1,000,000 reaches the limit exactly; the 75,400 fee goes over it
		await advance(1000000);

		expect(balances["acc-credit"].toNumber()).toBe(1075400);
	});

	it("charges the fee only on the part beyond a saldo a favor", async () => {
		balances["acc-credit"] = new Decimal(-40000);

		await advance(100000);

		// 60,000 × 6.5% × 1.16
		expect(fees()[0].amount.toNumber()).toBe(4524);
		expect(balances["acc-credit"].toNumber()).toBe(64524);
	});

	it("lets a card over its limit edit the description of a purchase and an advance", async () => {
		const created = await advance(100000);
		const purchase = await service.create("p1", {
			accountId: "acc-credit",
			type: "EXPENSE",
			amount: 50000,
		} as unknown as CreateTransactionDto);
		card.creditLimit = new Decimal(10000);

		await service.update(created.id, "p1", { description: "ATM" });
		await service.update(purchase.id, "p1", { description: "Groceries" });

		expect(balances["acc-credit"].toNumber()).toBe(157540);
		await expect(service.update(purchase.id, "p1", { amount: 50001 })).rejects.toThrow(
			BadRequestException,
		);
	});

	it("keeps the existing fee row when only non-monetary fields change", async () => {
		const created = await advance(100000);
		const [fee] = fees();
		card.cashAdvanceFeeRate = new Decimal(0);

		await service.update(created.id, "p1", { note: "rate changed later" });

		expect(fees()).toEqual([fee]);
		expect(fee.amount.toNumber()).toBe(7540);
		expect(balances["acc-credit"].toNumber()).toBe(107540);
	});

	it("checks the limit on update against the balance with the old effect reversed", async () => {
		card.cashAdvanceFeeRate = new Decimal(0);
		const created = await advance(900000);

		// 900,000 reversed: 0 + 1,000,000 fits; without the reversal it would be 1,900,000
		await service.update(created.id, "p1", { amount: 1000000 });
		expect(balances["acc-credit"].toNumber()).toBe(1000000);

		await expect(service.update(created.id, "p1", { amount: 1000001 })).rejects.toThrow(
			BadRequestException,
		);
	});
});
