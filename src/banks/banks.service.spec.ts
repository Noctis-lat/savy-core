import { NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { PrismaService } from "../prisma/prisma.service";
import { BanksService } from "./banks.service";
import { QueryBanksDto } from "./dto/bank.dto";
import { QueryIncomeVsExpensesDto } from "./dto/income-vs-expenses.dto";

// Helper to build a Prisma Decimal-like value.
const D = (n: number): { toString(): string; valueOf(): number } => ({
	toString: () => String(n),
	valueOf: () => n,
});

// ─── findAllByProfile ──────────────────────────────────────────────────

describe("BanksService (findAll filters)", () => {
	let service: BanksService;
	let prisma: {
		bank: { findMany: jest.Mock; count: jest.Mock };
		account: { findMany: jest.Mock };
	};

	beforeEach(async () => {
		prisma = {
			bank: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
			account: { findMany: jest.fn().mockResolvedValue([]) },
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [BanksService, { provide: PrismaService, useValue: prisma }],
		}).compile();
		service = module.get(BanksService);
	});

	it("applies sortBy and order to orderBy", async () => {
		await service.findAllByProfile("p1", { sortBy: "name", order: "desc" });
		const call = prisma.bank.findMany.mock.calls[0][0];
		expect(call.orderBy).toEqual({ name: "desc" });
	});

	it("defaults to name asc and isActive true", async () => {
		await service.findAllByProfile("p1", {});
		const call = prisma.bank.findMany.mock.calls[0][0];
		expect(call.orderBy).toEqual({ name: "asc" });
		expect(call.where.isActive).toBe(true);
	});

	it("honors isActive=false", async () => {
		await service.findAllByProfile("p1", { isActive: false });
		const call = prisma.bank.findMany.mock.calls[0][0];
		expect(call.where.isActive).toBe(false);
	});

	it("does NOT include accounts when withInfo=false", async () => {
		await service.findAllByProfile("p1", { withInfo: false });
		const call = prisma.bank.findMany.mock.calls[0][0];
		expect(call.include).toBeUndefined();
	});

	it("returns global info when withInfo=true", async () => {
		prisma.bank.findMany.mockResolvedValue([{ id: "b1", name: "BBVA" }]);
		prisma.bank.count.mockResolvedValue(1);
		prisma.account.findMany.mockResolvedValue([
			makeAccount({ type: "DEBIT", balance: D(1000) }),
			makeAccount({ id: "a2", type: "CREDIT", balance: D(500) }),
		]);
		const result = await service.findAllByProfile("p1", { withInfo: true });
		expect(result.info).toBeDefined();
		expect(result.info!.liquidity).toBe(1000);
		expect(result.info!.debt).toBe(500);
		expect(result.info!.netWorth).toBe(1000 - 500);
		// banks should NOT have per-bank info
		expect((result.banks[0] as Record<string, unknown>).info).toBeUndefined();
	});

	it("global info uses bank-linked active accounts, LOAN balance and saldo a favor", async () => {
		prisma.bank.findMany.mockResolvedValue([{ id: "b1", name: "BBVA" }]);
		prisma.bank.count.mockResolvedValue(1);
		prisma.account.findMany.mockResolvedValue([
			makeAccount({ type: "DEBIT", balance: D(1000) }),
			makeAccount({ id: "a2", type: "CREDIT", balance: D(-300) }),
			makeAccount({
				id: "a3",
				type: "LOAN",
				balance: D(4000),
				loan: makeLoan({ remaining: D(9999) }),
			}),
		]);
		const result = await service.findAllByProfile("p1", { withInfo: true });
		const call = prisma.account.findMany.mock.calls[0][0];
		expect(call.where).toEqual({ profileId: "p1", isActive: true, bankId: { not: null } });
		expect(call.select).toEqual({ type: true, balance: true });
		expect(result.info).toEqual({ liquidity: 1000, debt: 4000, netWorth: 1000 + 300 - 4000 });
	});

	it("returns pagination metadata", async () => {
		prisma.bank.findMany.mockResolvedValue([makeBank()]);
		prisma.bank.count.mockResolvedValue(15);
		const result = await service.findAllByProfile("p1", { page: 2, perPage: 5 });
		expect(result.page).toBe(2);
		expect(result.perPage).toBe(5);
		expect(result.total).toBe(15);
		expect(result.totalPages).toBe(3);
	});

	it("applies search filter on bank name", async () => {
		await service.findAllByProfile("p1", { search: "BBV" });
		const call = prisma.bank.findMany.mock.calls[0][0];
		expect(call.where.name).toEqual({ contains: "BBV", mode: "insensitive" });
	});
});

// ─── QueryBanksDto validation ──────────────────────────────────────────

describe("QueryBanksDto validation", () => {
	it("rejects an invalid sortBy value", async () => {
		const instance = plainToInstance(QueryBanksDto, { sortBy: "bogus" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "sortBy")).toBe(true);
	});
});

// ─── Helpers ───────────────────────────────────────────────────────────

function makeAccount(overrides: Record<string, unknown> = {}) {
	return {
		id: "acc-1",
		profileId: "profile-1",
		bankId: "bank-1",
		name: "Checking",
		type: "DEBIT",
		currency: "MXN",
		balance: D(1000),
		color: null,
		icon: null,
		isActive: true,
		createdAt: new Date("2026-01-01T00:00:00.000Z"),
		updatedAt: new Date("2026-01-01T00:00:00.000Z"),
		creditCard: null,
		loan: null,
		...overrides,
	};
}

function makeLoan(overrides: Record<string, unknown> = {}) {
	return {
		id: "loan-1",
		accountId: "acc-3",
		principal: D(200000),
		interestRate: D(0.165),
		termMonths: 36,
		startDate: new Date("2024-01-15T00:00:00.000Z"),
		monthlyPayment: D(6800),
		remaining: D(150000),
		createdAt: new Date("2024-01-15T00:00:00.000Z"),
		updatedAt: new Date("2026-07-01T00:00:00.000Z"),
		...overrides,
	};
}

function makeBank(overrides: Record<string, unknown> = {}) {
	return {
		id: "bank-1",
		profileId: "profile-1",
		name: "BBVA",
		color: "#0d9488",
		logo: "bbva",
		isActive: true,
		createdAt: new Date("2026-01-01T00:00:00.000Z"),
		updatedAt: new Date("2026-01-01T00:00:00.000Z"),
		accounts: [],
		...overrides,
	};
}

// ─── findOne ───────────────────────────────────────────────────────────

describe("BanksService.findOne", () => {
	let service: BanksService;
	let prisma: { bank: { findFirst: jest.Mock } };

	beforeEach(async () => {
		prisma = { bank: { findFirst: jest.fn() } };
		const module: TestingModule = await Test.createTestingModule({
			providers: [BanksService, { provide: PrismaService, useValue: prisma }],
		}).compile();
		service = module.get(BanksService);
	});

	it("throws NotFoundException when bank doesn't exist", async () => {
		prisma.bank.findFirst.mockResolvedValue(null);
		await expect(service.findOne("nope", "p1")).rejects.toThrow(NotFoundException);
	});

	it("returns plain bank when withInfo=false", async () => {
		const bank = makeBank();
		const { accounts, ...bankData } = bank;
		prisma.bank.findFirst.mockResolvedValue(bankData);
		const result = await service.findOne("bank-1", "p1", false);
		expect(result).toEqual(bankData);
		expect((result as Record<string, unknown>).info).toBeUndefined();
	});

	it("returns bank with info when withInfo=true", async () => {
		prisma.bank.findFirst.mockResolvedValue(
			makeBank({
				accounts: [
					makeAccount({ id: "a1", type: "DEBIT", balance: D(1500) }),
					makeAccount({ id: "a2", type: "CREDIT", balance: D(500) }),
				],
			}),
		);
		const result = (await service.findOne("bank-1", "p1", true)) as Record<string, unknown>;
		expect(result.info).toBeDefined();
		const info = result.info as Record<string, unknown>;
		expect(info.liquidity).toBe(1500);
		expect(info.debt).toBe(500);
		expect(info.netWorth).toBe(1500 - 500);
		// balanceBreakdown: assets = DEBIT 1500; liabilities = CREDIT 500
		expect(info.balanceBreakdown).toEqual({ assets: 1500, liabilities: 500 });
	});

	it("computes KPIs correctly with mixed account types (LOAN from account balance)", async () => {
		prisma.bank.findFirst.mockResolvedValue(
			makeBank({
				accounts: [
					makeAccount({ id: "a1", type: "DEBIT", balance: D(1500) }),
					makeAccount({ id: "a2", type: "CREDIT", balance: D(500) }),
					// loan.remaining drifts; the account balance is the source of truth
					makeAccount({
						id: "a3",
						type: "LOAN",
						balance: D(90000),
						loan: makeLoan({ remaining: D(100000) }),
					}),
					makeAccount({ id: "a4", type: "CASH", balance: D(300) }),
				],
			}),
		);
		const result = (await service.findOne("bank-1", "p1", true)) as Record<string, unknown>;
		const info = result.info as Record<string, unknown>;
		expect(info.netWorth).toBe(1500 - 500 - 90000 + 300);
		expect(info.liquidity).toBe(1500 + 300);
		expect(info.debt).toBe(500 + 90000);
		expect(info.balanceBreakdown).toEqual({ assets: 1800, liabilities: 500 + 90000 });
	});

	it("treats saldo a favor as an asset and keeps assets - liabilities === netWorth", async () => {
		prisma.bank.findFirst.mockResolvedValue(
			makeBank({
				accounts: [
					makeAccount({ id: "a1", type: "DEBIT", balance: D(-200) }),
					makeAccount({ id: "a2", type: "CREDIT", balance: D(5000) }),
					makeAccount({ id: "a3", type: "CREDIT", balance: D(-1000) }),
					makeAccount({ id: "a4", type: "CASH", balance: D(700) }),
				],
			}),
		);
		const result = (await service.findOne("bank-1", "p1", true)) as Record<string, unknown>;
		const info = result.info as {
			netWorth: number;
			liquidity: number;
			debt: number;
			balanceBreakdown: { assets: number; liabilities: number };
		};
		expect(info.liquidity).toBe(500);
		expect(info.debt).toBe(5000);
		expect(info.netWorth).toBe(500 + 1000 - 5000);
		expect(info.balanceBreakdown).toEqual({ assets: 1500, liabilities: 5000 });
		expect(info.balanceBreakdown.assets - info.balanceBreakdown.liabilities).toBe(info.netWorth);
	});

	it("handles empty accounts gracefully with info=true", async () => {
		prisma.bank.findFirst.mockResolvedValue(makeBank({ accounts: [] }));
		const result = (await service.findOne("bank-1", "p1", true)) as Record<string, unknown>;
		const info = result.info as Record<string, unknown>;
		expect(info.netWorth).toBe(0);
		expect(info.liquidity).toBe(0);
		expect(info.debt).toBe(0);
		expect(info.balanceBreakdown).toEqual({ assets: 0, liabilities: 0 });
	});
});

// ─── getIncomeVsExpenses ───────────────────────────────────────────────

describe("BanksService.getIncomeVsExpenses", () => {
	const MX = "America/Mexico_City";
	let service: BanksService;
	let prisma: {
		bank: { findFirst: jest.Mock };
		transaction: { findMany: jest.Mock };
	};

	beforeEach(async () => {
		prisma = {
			bank: { findFirst: jest.fn() },
			transaction: { findMany: jest.fn().mockResolvedValue([]) },
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [BanksService, { provide: PrismaService, useValue: prisma }],
		}).compile();
		service = module.get(BanksService);
	});

	it("throws NotFoundException when bank doesn't exist", async () => {
		prisma.bank.findFirst.mockResolvedValue(null);
		await expect(service.getIncomeVsExpenses("nope", "p1", "month", MX)).rejects.toThrow(
			NotFoundException,
		);
	});

	it("throws UnprocessableEntityException for invalid period", async () => {
		await expect(service.getIncomeVsExpenses("bank-1", "p1", "invalid_period", MX)).rejects.toThrow(
			UnprocessableEntityException,
		);
	});

	it("computes income vs expenses from transactions", async () => {
		prisma.bank.findFirst.mockResolvedValue(makeBank({ accounts: [{ id: "a1" }] }));
		prisma.transaction.findMany.mockResolvedValue([
			{ type: "INCOME", amount: D(2500) },
			{ type: "EXPENSE", amount: D(800) },
			{ type: "EXPENSE", amount: D(1200) },
		]);
		const result = await service.getIncomeVsExpenses("bank-1", "p1", "month", MX);
		expect(result.income).toBe(2500);
		expect(result.expenses).toBe(2000);
		expect(result.period).toMatch(/^\d{4}-\d{2}$/);
		expect(typeof result.periodLabel).toBe("string");
	});

	it("counts only INCOME and EXPENSE, never INSTALLMENT rows", async () => {
		prisma.bank.findFirst.mockResolvedValue(makeBank({ accounts: [{ id: "a1" }] }));
		prisma.transaction.findMany.mockResolvedValue([
			{ type: "EXPENSE", amount: D(3000) },
			{ type: "INSTALLMENT", amount: D(1000) },
		]);

		const result = await service.getIncomeVsExpenses("bank-1", "p1", "month", MX);

		const call = prisma.transaction.findMany.mock.calls[0][0];
		expect(call.where.type).toEqual({ in: ["INCOME", "EXPENSE"] });
		expect(result.expenses).toBe(3000);
	});

	it("filters by the local calendar month of the profile timezone", async () => {
		prisma.bank.findFirst.mockResolvedValue(makeBank({ accounts: [{ id: "a1" }] }));
		// Dec 31 19:00 in Mexico City is already Jan 1 in UTC.
		const now = new Date("2027-01-01T01:00:00.000Z");

		const result = await service.getIncomeVsExpenses("bank-1", "p1", "month", MX, now);

		const call = prisma.transaction.findMany.mock.calls[0][0];
		expect(call.where.date).toEqual({
			gte: new Date("2026-12-01T00:00:00.000Z"),
			lte: new Date("2026-12-31T23:59:59.999Z"),
		});
		expect(result.period).toBe("2026-12");
	});

	it("returns zeros when bank has no accounts", async () => {
		prisma.bank.findFirst.mockResolvedValue(makeBank({ accounts: [] }));
		const result = await service.getIncomeVsExpenses("bank-1", "p1", "month", MX);
		expect(result.income).toBe(0);
		expect(result.expenses).toBe(0);
	});
});

// ─── QueryIncomeVsExpensesDto validation ───────────────────────────────

describe("QueryIncomeVsExpensesDto validation", () => {
	it("allows missing period (defaults applied in controller)", async () => {
		const instance = plainToInstance(QueryIncomeVsExpensesDto, {});
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors).toHaveLength(0);
	});

	it("accepts any string (validation is deferred to the service layer as 422)", async () => {
		const instance = plainToInstance(QueryIncomeVsExpensesDto, { period: "invalid_period" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors).toHaveLength(0);
	});
});

// ─── findCreditCardsByBank ─────────────────────────────────────────────

describe("BanksService.findCreditCardsByBank", () => {
	let service: BanksService;
	let prisma: { bank: { findFirst: jest.Mock }; account: { findMany: jest.Mock } };

	const makeCreditAccount = (
		id: string,
		balance: number,
		creditLimit: number,
		paymentDueDays: number | null,
	) => ({
		id,
		name: `Card ${id}`,
		balance: D(balance),
		creditCard: {
			id: `cc-${id}`,
			accountId: id,
			creditLimit: D(creditLimit),
			cutDay: 15,
			paymentDay: null,
			paymentDueDays,
			interestRate: D(0.36),
			name: "Card",
			color: null,
			icon: null,
		},
	});

	beforeEach(async () => {
		prisma = {
			bank: { findFirst: jest.fn().mockResolvedValue(makeBank()) },
			account: { findMany: jest.fn() },
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [BanksService, { provide: PrismaService, useValue: prisma }],
		}).compile();
		service = module.get(BanksService);
	});

	it("includes availableCredit (creditLimit - balance) and paymentDueDays for each card", async () => {
		prisma.account.findMany.mockResolvedValue([
			makeCreditAccount("a1", 2000, 10000, 20),
			makeCreditAccount("a2", 5000, 5000, 15),
		]);

		const cards = await service.findCreditCardsByBank("bank-1", "p1");

		expect(cards).toHaveLength(2);
		expect(cards[0].availableCredit).toBe(8000);
		expect(cards[0].paymentDueDays).toBe(20);
		expect(cards[1].availableCredit).toBe(0);
		expect(cards[1].paymentDueDays).toBe(15);
	});

	it("handles over-limit, saldo a favor and decimal rounding", async () => {
		prisma.account.findMany.mockResolvedValue([
			makeCreditAccount("over", 12000, 10000, 20),
			makeCreditAccount("favor", -1000, 10000, 20),
			makeCreditAccount("dec", 3333.33, 10000, null),
		]);

		const cards = await service.findCreditCardsByBank("bank-1", "p1");

		expect(cards.map((c) => c.availableCredit)).toEqual([-2000, 11000, 6666.67]);
		// Null paymentDueDays falls back to the default offset of 20 days
		expect(cards[2].paymentDueDays).toBe(20);
	});
});
