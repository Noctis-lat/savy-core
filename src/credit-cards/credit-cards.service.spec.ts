import { BadRequestException, NotFoundException, ValidationPipe } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { zonedInstant } from "../common/utils/timezone.util";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { CreditCalculationService } from "./calculations/credit-calculation.service";
import { CreditCardsService } from "./credit-cards.service";
import {
	CreateCreditCardDto,
	QueryCreditCardsDto,
	UpdateCreditCardDto,
} from "./dto/credit-card.dto";

const Decimal = Prisma.Decimal;

/** Fixtures are process-local dates, so the profile timezone is the process one. */
const PROCESS_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

function makeCard(over: Record<string, unknown> = {}) {
	return {
		id: "card-1",
		accountId: "acct-1",
		creditLimit: new Decimal(10000),
		cutDay: 15,
		interestRate: new Decimal("0.36"),
		name: "Visa",
		color: null,
		icon: null,
		paymentDueDays: 20,
		overLimitTolerance: new Decimal(0),
		annualFee: new Decimal(0),
		annualFeeMonth: null,
		lateFee: new Decimal(0),
		autoPayOffPlans: true,
		partialPngiInterestMode: "WHOLE_BALANCE",
		paymentDay: null,
		createdAt: new Date("2026-01-01T00:00:00.000Z"),
		updatedAt: new Date("2026-01-01T00:00:00.000Z"),
		account: { id: "acct-1", balance: new Decimal(3000) },
		statements: [] as unknown[],
		...over,
	} as Record<string, unknown>;
}

describe("CreditCardsService (findAll filters)", () => {
	let service: CreditCardsService;
	let prisma: {
		creditCard: { findMany: jest.Mock };
		cardStatement: { findMany: jest.Mock };
	};

	beforeEach(async () => {
		prisma = {
			creditCard: { findMany: jest.fn().mockResolvedValue([]) },
			cardStatement: { findMany: jest.fn().mockResolvedValue([]) },
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				CreditCardsService,
				CreditCalculationService,
				{ provide: PrismaService, useValue: prisma },
			],
		}).compile();
		service = module.get(CreditCardsService);
	});

	it("applies sortBy and order to orderBy", async () => {
		await service.findAllByProfile("p1", { sortBy: "creditLimit", order: "asc" });
		const call = prisma.creditCard.findMany.mock.calls[0][0];
		expect(call.orderBy).toEqual({ creditLimit: "asc" });
	});

	it("defaults to createdAt desc", async () => {
		await service.findAllByProfile("p1", {});
		const call = prisma.creditCard.findMany.mock.calls[0][0];
		expect(call.orderBy).toEqual({ createdAt: "desc" });
		expect(call.where.account).toEqual({ profileId: "p1" });
	});

	it("applies search filter on credit card name (case-insensitive contains)", async () => {
		await service.findAllByProfile("p1", { search: "visa" });
		const call = prisma.creditCard.findMany.mock.calls[0][0];
		expect(call.where.name).toEqual({ contains: "visa", mode: "insensitive" });
		expect(call.where.account).toEqual({ profileId: "p1" });
	});

	it("omits name filter when search is not provided", async () => {
		await service.findAllByProfile("p1", {});
		const call = prisma.creditCard.findMany.mock.calls[0][0];
		expect(call.where).not.toHaveProperty("name");
		expect(call.where.account).not.toHaveProperty("name");
	});

	it("applies isActive filter on account", async () => {
		await service.findAllByProfile("p1", { isActive: false });
		const call = prisma.creditCard.findMany.mock.calls[0][0];
		expect(call.where.account.isActive).toBe(false);
	});

	it("applies bankId filter on account", async () => {
		await service.findAllByProfile("p1", { bankId: "bank-123" });
		const call = prisma.creditCard.findMany.mock.calls[0][0];
		expect(call.where.account.bankId).toBe("bank-123");
	});

	it("applies hasUnpaidStatement=true with statements some isPaid false", async () => {
		await service.findAllByProfile("p1", { hasUnpaidStatement: true });
		const call = prisma.creditCard.findMany.mock.calls[0][0];
		expect(call.where.statements).toEqual({ some: { isPaid: false } });
	});

	it("applies hasUnpaidStatement=false with statements none isPaid false", async () => {
		await service.findAllByProfile("p1", { hasUnpaidStatement: false });
		const call = prisma.creditCard.findMany.mock.calls[0][0];
		expect(call.where.statements).toEqual({ none: { isPaid: false } });
	});

	it("omits statements filter when hasUnpaidStatement is not provided", async () => {
		await service.findAllByProfile("p1", {});
		const call = prisma.creditCard.findMany.mock.calls[0][0];
		expect(call.where).not.toHaveProperty("statements");
	});

	it("combines multiple filters", async () => {
		await service.findAllByProfile("p1", {
			search: "visa",
			isActive: true,
			bankId: "bank-1",
			hasUnpaidStatement: true,
		});
		const call = prisma.creditCard.findMany.mock.calls[0][0];
		expect(call.where.name).toEqual({ contains: "visa", mode: "insensitive" });
		expect(call.where.account).toEqual({
			profileId: "p1",
			isActive: true,
			bankId: "bank-1",
		});
		expect(call.where.statements).toEqual({ some: { isPaid: false } });
	});
});

describe("QueryCreditCardsDto validation", () => {
	it("rejects an invalid sortBy value", async () => {
		const instance = plainToInstance(QueryCreditCardsDto, { sortBy: "bogus" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "sortBy")).toBe(true);
	});

	it("accepts page and perPage as valid numeric query params", async () => {
		const instance = plainToInstance(QueryCreditCardsDto, { page: "2", perPage: "5" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors).toHaveLength(0);
		expect(instance.page).toBe(2);
		expect(instance.perPage).toBe(5);
	});

	it("rejects page below 1", async () => {
		const instance = plainToInstance(QueryCreditCardsDto, { page: "0" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "page")).toBe(true);
	});

	it("rejects perPage above 100", async () => {
		const instance = plainToInstance(QueryCreditCardsDto, { perPage: "101" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "perPage")).toBe(true);
	});
});

// ─── availableCredit computed field ──────────────────────────────────────

describe("CreditCardsService — availableCredit computed field", () => {
	let service: CreditCardsService;
	let prisma: {
		creditCard: { findMany: jest.Mock; findFirst: jest.Mock };
		cardStatement: { findFirst: jest.Mock; findMany: jest.Mock };
	};

	beforeEach(async () => {
		prisma = {
			creditCard: { findMany: jest.fn(), findFirst: jest.fn() },
			cardStatement: {
				findFirst: jest.fn().mockResolvedValue(null),
				findMany: jest.fn().mockResolvedValue([]),
			},
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				CreditCardsService,
				CreditCalculationService,
				{ provide: PrismaService, useValue: prisma },
			],
		}).compile();
		service = module.get(CreditCardsService);
	});

	it("computes positive availableCredit (10000 - 3000 = 7000)", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({ account: { id: "acct-1", balance: new Decimal(3000) } }),
		]);
		const result = await service.findAllByProfile("p1");
		expect(result.data[0].availableCredit).toBe(7000);
		expect(result.data[0].currentBalance).toBe(3000);
	});

	it("computes currentCycleCutDate and currentCyclePaymentDueDate from cutDay and paymentDueDays", async () => {
		// makeCard has cutDay 15, paymentDueDays 20; faked time is Jan 1 2026 in create/update block
		// but this block uses real timers — so we mock the time
		jest.useFakeTimers().setSystemTime(new Date(2026, 0, 1, 12));
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({
				account: {
					id: "acct-1",
					balance: new Decimal(3000),
					profile: { timezone: PROCESS_TZ },
				},
			}),
		]);
		const result = await service.findAllByProfile("p1");
		// cutDay 15, from Jan 1 → Jan 15
		expect(result.data[0].currentCycleCutDate).toEqual(new Date(2026, 0, 15));
		// Jan 15 + 20 days = Feb 4 (no weekend/holiday adjustment needed)
		expect(result.data[0].currentCyclePaymentDueDate).toEqual(new Date(2026, 1, 4));
		jest.useRealTimers();
	});

	it("keeps the joined profile out of the response account", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({
				account: { id: "acct-1", balance: new Decimal(3000), profile: { timezone: PROCESS_TZ } },
			}),
		]);
		const result = await service.findAllByProfile("p1");
		expect(result.data[0].account).toEqual({ id: "acct-1", balance: new Decimal(3000) });
		expect(result.data[0].account).not.toHaveProperty("profile");
	});

	it("does not include paymentDay in the response (legacy field stripped)", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({ account: { id: "acct-1", balance: new Decimal(3000) } }),
		]);
		const result = await service.findAllByProfile("p1");
		expect(result.data[0]).not.toHaveProperty("paymentDay");
	});

	it("computes fully utilized credit (10000 - 10000 = 0)", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({ account: { id: "acct-1", balance: new Decimal(10000) } }),
		]);
		const result = await service.findAllByProfile("p1");
		expect(result.data[0].availableCredit).toBe(0);
	});

	it("computes over-limit availableCredit (10000 - 12000 = -2000)", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({ account: { id: "acct-1", balance: new Decimal(12000) } }),
		]);
		const result = await service.findAllByProfile("p1");
		expect(result.data[0].availableCredit).toBe(-2000);
	});

	it("computes saldo a favor availableCredit (10000 - (-1000) = 11000)", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({ account: { id: "acct-1", balance: new Decimal(-1000) } }),
		]);
		const result = await service.findAllByProfile("p1");
		expect(result.data[0].availableCredit).toBe(11000);
	});

	it("rounds availableCredit to whole cents (10000 - 3333.4 = 6666.6 → 6667)", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({ account: { id: "acct-1", balance: new Decimal("3333.4") } }),
		]);
		const result = await service.findAllByProfile("p1");
		expect(result.data[0].availableCredit).toBe(6667);
	});

	it("findOne returns availableCredit, currentBalance, and nextPaymentDueDate", async () => {
		const paymentDueDate = new Date("2026-11-04T00:00:00.000Z");
		prisma.creditCard.findFirst.mockResolvedValue(
			makeCard({ account: { id: "acct-1", balance: new Decimal(4000) } }),
		);
		prisma.cardStatement.findFirst.mockResolvedValue({
			paymentDueDate,
			noInterestPayment: new Decimal(3000),
			minPayment: new Decimal(1500),
		});

		const result = await service.findOne("card-1", "p1");
		expect(result.availableCredit).toBe(6000);
		expect(result.currentBalance).toBe(4000);
		expect(result.nextPaymentDueDate).toBe(paymentDueDate);
	});

	it("findOne returns nextPaymentDueDate null when no unpaid statement exists", async () => {
		prisma.creditCard.findFirst.mockResolvedValue(
			makeCard({ account: { id: "acct-1", balance: new Decimal(2000) } }),
		);
		prisma.cardStatement.findFirst.mockResolvedValue(null);

		const result = await service.findOne("card-1", "p1");
		expect(result.availableCredit).toBe(8000);
		expect(result.nextPaymentDueDate).toBeNull();
	});

	it.each([
		{ balance: "3000", debt: 3000, creditBalance: 0, currentBalance: 3000, available: 7000 },
		{ balance: "0", debt: 0, creditBalance: 0, currentBalance: 0, available: 10000 },
		{
			balance: "-1250",
			debt: 0,
			creditBalance: 1250,
			currentBalance: -1250,
			available: 11250,
		},
	])(
		"splits balance $balance into debt $debt and creditBalance $creditBalance",
		async ({ balance, debt, creditBalance, currentBalance, available }) => {
			prisma.creditCard.findFirst.mockResolvedValue(
				makeCard({ account: { id: "acct-1", balance: new Decimal(balance) } }),
			);
			const result = await service.findOne("card-1", "p1");
			expect(result.debt).toBe(debt);
			expect(result.creditBalance).toBe(creditBalance);
			// currentBalance stays signed; availableCredit includes the credit balance
			expect(result.currentBalance).toBe(currentBalance);
			expect(result.availableCredit).toBe(available);
		},
	);

	it("findAll returns availableCredit for each card in the list", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({
				id: "card-a",
				creditLimit: new Decimal(10000),
				account: { id: "acct-a", balance: new Decimal(2000) },
			}),
			makeCard({
				id: "card-b",
				creditLimit: new Decimal(5000),
				account: { id: "acct-b", balance: new Decimal(5000) },
			}),
		]);
		const result = await service.findAllByProfile("p1");
		expect(result.data[0].availableCredit).toBe(8000);
		expect(result.data[1].availableCredit).toBe(0);
	});
});

// ─── pagination + info ───────────────────────────────────────────────────

describe("CreditCardsService — pagination and info", () => {
	let service: CreditCardsService;
	let prisma: {
		creditCard: { findMany: jest.Mock; findFirst: jest.Mock };
		cardStatement: { findFirst: jest.Mock; findMany: jest.Mock };
	};

	beforeEach(async () => {
		prisma = {
			creditCard: { findMany: jest.fn(), findFirst: jest.fn() },
			cardStatement: {
				findFirst: jest.fn().mockResolvedValue(null),
				findMany: jest.fn().mockResolvedValue([]),
			},
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				CreditCardsService,
				CreditCalculationService,
				{ provide: PrismaService, useValue: prisma },
			],
		}).compile();
		service = module.get(CreditCardsService);
	});

	it("returns empty result with zeroed info when no cards exist", async () => {
		prisma.creditCard.findMany.mockResolvedValue([]);
		const result = await service.findAllByProfile("p1");
		expect(result.data).toHaveLength(0);
		expect(result.info).toEqual({
			totalAvailableCredit: 0,
			totalNoInterestPayment: 0,
			totalMinPayment: 0,
			totalDebt: 0,
			totalCreditBalance: 0,
			total: 0,
		});
		expect(result.total).toBe(0);
		expect(result.totalPages).toBe(1);
	});

	it("computes info totals across all cards", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({
				id: "card-a",
				creditLimit: new Decimal(10000),
				account: { id: "acct-a", balance: new Decimal(3000) },
			}),
			makeCard({
				id: "card-b",
				creditLimit: new Decimal(5000),
				account: { id: "acct-b", balance: new Decimal(5000) },
			}),
		]);
		prisma.cardStatement.findMany.mockResolvedValue([
			{
				creditCardId: "card-a",
				paymentDueDate: new Date("2026-11-04T00:00:00.000Z"),
				noInterestPayment: new Decimal(2500),
				minPayment: new Decimal(1250),
			},
			{
				creditCardId: "card-b",
				paymentDueDate: new Date("2026-11-10T00:00:00.000Z"),
				noInterestPayment: new Decimal(4000),
				minPayment: new Decimal(2000),
			},
		]);

		const result = await service.findAllByProfile("p1");
		expect(result.info).toEqual({
			totalAvailableCredit: 7000, // (10000-3000) + (5000-5000)
			totalNoInterestPayment: 6500, // 2500 + 4000
			totalMinPayment: 3250, // 1250 + 2000
			totalDebt: 8000, // 3000 + 5000
			totalCreditBalance: 0,
			total: 2,
		});
	});

	it("info totals ignore cards without unpaid statements", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({
				id: "card-a",
				creditLimit: new Decimal(10000),
				account: { id: "acct-a", balance: new Decimal(3000) },
			}),
		]);
		// No unpaid statements
		prisma.cardStatement.findMany.mockResolvedValue([]);

		const result = await service.findAllByProfile("p1");
		expect(result.info.totalNoInterestPayment).toBe(0);
		expect(result.info.totalMinPayment).toBe(0);
		expect(result.info.totalAvailableCredit).toBe(7000);
		expect(result.info.totalDebt).toBe(3000);
		expect(result.info.total).toBe(1);
	});

	it("sums debt and credit balance per card without netting them", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({
				id: "card-debt",
				creditLimit: new Decimal(10000),
				account: { id: "acct-debt", balance: new Decimal(3000) },
			}),
			makeCard({
				id: "card-credit",
				creditLimit: new Decimal(5000),
				account: { id: "acct-credit", balance: new Decimal(-800) },
			}),
		]);
		prisma.cardStatement.findMany.mockResolvedValue([]);

		const result = await service.findAllByProfile("p1");
		expect(result.info.totalDebt).toBe(3000);
		expect(result.info.totalCreditBalance).toBe(800);
		expect(result.info.totalAvailableCredit).toBe(12800); // 7000 + 5800
		expect(result.data.map((c) => [c.debt, c.creditBalance])).toEqual([
			[3000, 0],
			[0, 800],
		]);
	});

	it("sums totals as decimals and rounds them to whole cents", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({
				id: "card-a",
				creditLimit: new Decimal(100000),
				account: { id: "acct-a", balance: new Decimal("30000.2") },
			}),
			makeCard({
				id: "card-b",
				creditLimit: new Decimal(50000),
				account: { id: "acct-b", balance: new Decimal("20000.3") },
			}),
		]);
		prisma.cardStatement.findMany.mockResolvedValue([
			{
				creditCardId: "card-a",
				paymentDueDate: null,
				noInterestPayment: new Decimal("100.2"),
				minPayment: new Decimal("0.1"),
			},
			{
				creditCardId: "card-b",
				paymentDueDate: null,
				noInterestPayment: new Decimal("200.3"),
				minPayment: new Decimal("0.2"),
			},
		]);
		const result = await service.findAllByProfile("p1");
		// Legacy fractional cents are summed exactly, then rounded once
		expect(result.info.totalAvailableCredit).toBe(100000); // 69999.8 + 29999.7 = 99999.5
		expect(result.info.totalNoInterestPayment).toBe(301); // 100.2 + 200.3 = 300.5
		expect(result.info.totalMinPayment).toBe(0); // 0.1 + 0.2 = 0.3
		expect(result.info.totalDebt).toBe(50001); // 30000.2 + 20000.3 = 50000.5
	});

	it("paginates data correctly with page and perPage", async () => {
		const cards = Array.from({ length: 5 }, (_, i) =>
			makeCard({
				id: `card-${i + 1}`,
				creditLimit: new Decimal(10000),
				account: { id: `acct-${i + 1}`, balance: new Decimal(1000) },
			}),
		);
		prisma.creditCard.findMany.mockResolvedValue(cards);
		prisma.cardStatement.findMany.mockResolvedValue([]);

		const result = await service.findAllByProfile("p1", { page: 2, perPage: 2 });
		expect(result.data).toHaveLength(2);
		expect(result.data[0].id).toBe("card-3");
		expect(result.data[1].id).toBe("card-4");
		expect(result.page).toBe(2);
		expect(result.perPage).toBe(2);
		expect(result.total).toBe(5);
		expect(result.totalPages).toBe(3); // ceil(5/2)
	});

	it("defaults to page 1, perPage 10", async () => {
		prisma.creditCard.findMany.mockResolvedValue([
			makeCard({ id: "card-1", account: { id: "acct-1", balance: new Decimal(3000) } }),
		]);
		prisma.cardStatement.findMany.mockResolvedValue([]);

		const result = await service.findAllByProfile("p1");
		expect(result.page).toBe(1);
		expect(result.perPage).toBe(10);
	});

	it("totalPages is at least 1 even when total is 0", async () => {
		prisma.creditCard.findMany.mockResolvedValue([]);
		const result = await service.findAllByProfile("p1");
		expect(result.totalPages).toBe(1);
	});
});

// ─── create / update (entity-superior identity + paymentDueDays) ─────────

describe("CreditCardsService — create and update", () => {
	let service: CreditCardsService;
	let prisma: {
		account: { findFirst: jest.Mock; update: jest.Mock };
		creditCard: {
			findUnique: jest.Mock;
			findFirst: jest.Mock;
			findUniqueOrThrow: jest.Mock;
			create: jest.Mock;
			update: jest.Mock;
		};
		cardStatement: { findFirst: jest.Mock };
		creditLimitChange: { create: jest.Mock; findFirst: jest.Mock; findMany: jest.Mock };
		$queryRaw: jest.Mock;
		$transaction: jest.Mock;
	};

	beforeEach(async () => {
		jest.useFakeTimers().setSystemTime(new Date(2026, 0, 1, 12));
		prisma = {
			account: {
				findFirst: jest.fn().mockResolvedValue({
					id: "acct-1",
					type: "CREDIT",
					name: "Visa Oro",
					color: "#1E40AF",
					icon: "credit-card",
				}),
				update: jest.fn().mockResolvedValue({}),
			},
			creditCard: {
				findUnique: jest.fn().mockResolvedValue(null),
				findFirst: jest.fn().mockResolvedValue(makeCard()),
				// Locked read of the stored limit inside the update transaction
				findUniqueOrThrow: jest.fn().mockResolvedValue({
					creditLimit: new Decimal(10000),
					createdAt: new Date("2025-06-01T00:00:00.000Z"),
				}),
				create: jest.fn((args: { data: Record<string, unknown> }) =>
					Promise.resolve({ ...makeCard(), ...args.data, paymentAccount: null }),
				),
				update: jest.fn((args: { data: Record<string, unknown> }) =>
					Promise.resolve({ ...makeCard(), ...args.data, paymentAccount: null }),
				),
			},
			cardStatement: { findFirst: jest.fn().mockResolvedValue(null) },
			creditLimitChange: {
				create: jest.fn().mockResolvedValue({}),
				findFirst: jest.fn().mockResolvedValue(null),
				findMany: jest.fn().mockResolvedValue([]),
			},
			$queryRaw: jest.fn().mockResolvedValue([]),
			$transaction: jest.fn((fn: (tx: unknown) => unknown) => fn(prisma)),
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				CreditCardsService,
				CreditCalculationService,
				{ provide: PrismaService, useValue: prisma },
			],
		}).compile();
		service = module.get(CreditCardsService);
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it("create inherits name/color/icon from the account and computes paymentDueDays", async () => {
		await service.create("p1", {
			accountId: "acct-1",
			creditLimit: 50000,
			cutDay: 5,
			paymentDay: 25,
			interestRate: 0.36,
		});
		expect(prisma.account.findFirst.mock.calls[0][0].select).toEqual(
			expect.objectContaining({ name: true, color: true, icon: true }),
		);
		const data = prisma.creditCard.create.mock.calls[0][0].data;
		expect(data).toEqual({
			accountId: "acct-1",
			name: "Visa Oro",
			color: "#1E40AF",
			icon: "credit-card",
			creditLimit: 50000,
			cutDay: 5,
			paymentDueDays: 20,
			interestRate: 0.36,
			// The credit limit history starts with the initial limit, effective at creation
			creditLimitChanges: { create: { creditLimit: 50000, effectiveAt: new Date(2026, 0, 1, 12) } },
		});
		expect(data).not.toHaveProperty("paymentDay");
	});

	it("create DTO rejects removed fields and requires paymentDay", async () => {
		const dto = plainToInstance(CreateCreditCardDto, {
			accountId: "acct-1",
			creditLimit: 1000,
			cutDay: 5,
			interestRate: 0.36,
			paymentDueDays: 20,
			overLimitTolerance: 0,
			noInterestMonths: 3,
		});
		const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
		const props = errors.map((e) => e.property);
		expect(props).toEqual(
			expect.arrayContaining([
				"paymentDay",
				"paymentDueDays",
				"overLimitTolerance",
				"noInterestMonths",
			]),
		);
	});

	it("stores cashAdvanceFeeRate and validates it between 0 and 0.2 with 4 decimals", async () => {
		await service.create("p1", {
			accountId: "acct-1",
			creditLimit: 50000,
			cutDay: 5,
			paymentDay: 25,
			interestRate: 0.36,
			cashAdvanceFeeRate: 0.065,
		});
		expect(prisma.creditCard.create.mock.calls[0][0].data.cashAdvanceFeeRate).toBe(0.065);

		for (const [value, valid] of [
			[0.065, true],
			[0.25, false],
			[-0.01, false],
			[0.06505, false],
		] as const) {
			const errors = await validate(
				plainToInstance(UpdateCreditCardDto, { cashAdvanceFeeRate: value }),
			);
			expect(errors.length === 0).toBe(valid);
		}
	});

	it("stores annual and late fees and requires annualFeeMonth when annualFee > 0", async () => {
		const base = { accountId: "acct-1", creditLimit: 50000, cutDay: 5, paymentDay: 25 };
		await service.create("p1", {
			...base,
			interestRate: 0.36,
			annualFee: 650,
			annualFeeMonth: 3,
			lateFee: 400,
		});
		expect(prisma.creditCard.create.mock.calls[0][0].data).toEqual(
			expect.objectContaining({ annualFee: 650, annualFeeMonth: 3, lateFee: 400 }),
		);

		await expect(
			service.create("p1", { ...base, interestRate: 0.36, annualFee: 650 }),
		).rejects.toThrow(BadRequestException);
		await expect(service.update("card-1", "p1", { annualFee: 650 })).rejects.toThrow(
			BadRequestException,
		);
		// The stored month satisfies the rule on update
		prisma.creditCard.findFirst.mockResolvedValueOnce(makeCard({ annualFeeMonth: 3 }));
		await expect(service.update("card-1", "p1", { annualFee: 650 })).resolves.toBeDefined();

		// null month: rejected while a fee is charged, accepted once it is 0
		prisma.creditCard.findFirst.mockResolvedValueOnce(
			makeCard({ annualFee: new Decimal(650), annualFeeMonth: 3 }),
		);
		await expect(service.update("card-1", "p1", { annualFeeMonth: null })).rejects.toThrow(
			BadRequestException,
		);
		await expect(
			service.update("card-1", "p1", { annualFee: 0, annualFeeMonth: null }),
		).resolves.toBeDefined();

		for (const [dto, valid] of [
			// Fees are integer cents
			[{ annualFee: 65050, lateFee: 0 }, true],
			[{ annualFee: null }, false],
			[{ lateFee: null }, false],
			[{ annualFeeMonth: null }, true],
			[{ annualFee: 650.5 }, false],
			[{ lateFee: 400.5 }, false],
			[{ lateFee: -1 }, false],
			[{ annualFeeMonth: 13 }, false],
			[{ annualFeeMonth: 0 }, false],
		] as const) {
			const errors = await validate(plainToInstance(UpdateCreditCardDto, dto));
			expect(errors.length === 0).toBe(valid);
		}
	});

	it("stores autoPayOffPlans on create and update and returns it", async () => {
		const base = { accountId: "acct-1", creditLimit: 50000, cutDay: 5, paymentDay: 25 };
		const created = await service.create("p1", {
			...base,
			interestRate: 0.36,
			autoPayOffPlans: false,
		});
		expect(prisma.creditCard.create.mock.calls[0][0].data.autoPayOffPlans).toBe(false);
		expect(created.autoPayOffPlans).toBe(false);

		// Omitted on create: the column default (true) applies
		await service.create("p1", { ...base, interestRate: 0.36 });
		expect(prisma.creditCard.create.mock.calls[1][0].data).not.toHaveProperty("autoPayOffPlans");

		const updated = await service.update("card-1", "p1", { autoPayOffPlans: true });
		expect(prisma.creditCard.update.mock.calls[0][0].data).toEqual({ autoPayOffPlans: true });
		expect(updated.autoPayOffPlans).toBe(true);

		for (const [dto, valid] of [
			[{ autoPayOffPlans: false }, true],
			[{ autoPayOffPlans: true }, true],
			[{ autoPayOffPlans: null }, false],
			[{ autoPayOffPlans: "false" }, false],
		] as const) {
			const update = await validate(plainToInstance(UpdateCreditCardDto, dto));
			expect(update.length === 0).toBe(valid);
			const create = await validate(
				plainToInstance(CreateCreditCardDto, { ...base, interestRate: 0.36, ...dto }),
			);
			expect(create.length === 0).toBe(valid);
		}
	});

	it("stores partialPngiInterestMode on create and update and returns it", async () => {
		const base = { accountId: "acct-1", creditLimit: 50000, cutDay: 5, paymentDay: 25 };
		const created = await service.create("p1", {
			...base,
			interestRate: 0.36,
			partialPngiInterestMode: "UNPAID_PORTION" as CreateCreditCardDto["partialPngiInterestMode"],
		});
		expect(prisma.creditCard.create.mock.calls[0][0].data.partialPngiInterestMode).toBe(
			"UNPAID_PORTION",
		);
		expect(created.partialPngiInterestMode).toBe("UNPAID_PORTION");

		// Omitted on create: the column default (WHOLE_BALANCE) applies
		await service.create("p1", { ...base, interestRate: 0.36 });
		expect(prisma.creditCard.create.mock.calls[1][0].data).not.toHaveProperty(
			"partialPngiInterestMode",
		);

		const updated = await service.update("card-1", "p1", {
			partialPngiInterestMode: "WHOLE_BALANCE" as UpdateCreditCardDto["partialPngiInterestMode"],
		});
		expect(prisma.creditCard.update.mock.calls[0][0].data).toEqual({
			partialPngiInterestMode: "WHOLE_BALANCE",
		});
		expect(updated.partialPngiInterestMode).toBe("WHOLE_BALANCE");

		for (const [dto, valid] of [
			[{ partialPngiInterestMode: "WHOLE_BALANCE" }, true],
			[{ partialPngiInterestMode: "UNPAID_PORTION" }, true],
			[{ partialPngiInterestMode: null }, false],
			[{ partialPngiInterestMode: "unpaid_portion" }, false],
			[{ partialPngiInterestMode: "ADB" }, false],
		] as const) {
			const update = await validate(plainToInstance(UpdateCreditCardDto, dto));
			expect(update.length === 0).toBe(valid);
			const create = await validate(
				plainToInstance(CreateCreditCardDto, { ...base, interestRate: 0.36, ...dto }),
			);
			expect(create.length === 0).toBe(valid);
		}
	});

	it("update DTO rejects removed fields", async () => {
		const dto = plainToInstance(UpdateCreditCardDto, {
			paymentDueDays: 20,
			overLimitTolerance: 0,
			noInterestMonths: 3,
		});
		const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.map((e) => e.property).sort()).toEqual([
			"noInterestMonths",
			"overLimitTolerance",
			"paymentDueDays",
		]);
	});

	it("update recomputes paymentDueDays from the existing cutDay when paymentDay is sent", async () => {
		// existing cutDay 15 → Jan 15 → Feb 5 = 21 days
		await service.update("card-1", "p1", { paymentDay: 5 });
		const data = prisma.creditCard.update.mock.calls[0][0].data;
		expect(data).toEqual({ paymentDueDays: 21 });
		expect(prisma.$transaction).not.toHaveBeenCalled();
	});

	it("update recomputes paymentDueDays from the new cutDay when both are sent", async () => {
		await service.update("card-1", "p1", { cutDay: 5, paymentDay: 25 });
		const data = prisma.creditCard.update.mock.calls[0][0].data;
		expect(data).toEqual({ cutDay: 5, paymentDueDays: 20 });
	});

	it("update keeps paymentDueDays when only cutDay changes", async () => {
		await service.update("card-1", "p1", { cutDay: 10 });
		const data = prisma.creditCard.update.mock.calls[0][0].data;
		expect(data).toEqual({ cutDay: 10 });
	});

	it("update syncs name/color/icon to the account inside a transaction", async () => {
		await service.update("card-1", "p1", { name: "Visa Platino", color: "#000000" });
		expect(prisma.$transaction).toHaveBeenCalledTimes(1);
		expect(prisma.creditCard.update.mock.calls[0][0].data).toEqual({
			name: "Visa Platino",
			color: "#000000",
		});
		expect(prisma.account.update).toHaveBeenCalledWith({
			where: { id: "acct-1" },
			data: { name: "Visa Platino", color: "#000000" },
		});
	});

	it("update does not touch the account when identity fields are absent", async () => {
		await service.update("card-1", "p1", { interestRate: 0.4 });
		expect(prisma.$transaction).not.toHaveBeenCalled();
		expect(prisma.account.update).not.toHaveBeenCalled();
	});

	describe("credit limit history", () => {
		const TZ = "America/Mexico_City";
		const lastCut = zonedInstant({ year: 2025, month: 12, day: 15 }, TZ, 23, 59, 59, 999);

		beforeEach(() => {
			prisma.account.findFirst.mockResolvedValue({ profile: { timezone: TZ } });
			// Latest generated statement (the latest unpaid lookup after the update is unpaid too)
			prisma.cardStatement.findFirst.mockResolvedValue({ periodEnd: lastCut });
		});

		it("records a changed limit effective now, in the same transaction as the update", async () => {
			const updated = await service.update("card-1", "p1", { creditLimit: 5000 });
			expect(prisma.$transaction).toHaveBeenCalledTimes(1);
			expect(prisma.creditCard.update.mock.calls[0][0].data).toEqual({ creditLimit: 5000 });
			expect(prisma.creditLimitChange.create).toHaveBeenCalledWith({
				data: { creditCardId: "card-1", creditLimit: 5000, effectiveAt: new Date(2026, 0, 1, 12) },
			});
			// "Now" figures keep using the current limit: 5000 - balance 3000
			expect(updated.availableCredit).toBe(2000);
		});

		it("does not record an unchanged limit", async () => {
			await service.update("card-1", "p1", { creditLimit: 10000 });
			expect(prisma.creditLimitChange.create).not.toHaveBeenCalled();
		});

		it("locks the card account row before reading the stored limit", async () => {
			const calls: string[] = [];
			prisma.$queryRaw.mockImplementation(async (sql: TemplateStringsArray, ...values) => {
				calls.push(`lock:${sql.join("?")}:${values.join(",")}`);
				return [];
			});
			prisma.creditCard.findUniqueOrThrow.mockImplementation(async () => {
				calls.push("read-limit");
				return { creditLimit: new Decimal(10000), createdAt: new Date("2025-06-01") };
			});
			prisma.creditLimitChange.create.mockImplementation(async () => {
				calls.push("record-change");
				return {};
			});
			await service.update("card-1", "p1", { creditLimit: 5000 });
			expect(calls).toEqual([
				"lock:SELECT id FROM accounts WHERE id = ? FOR UPDATE:acct-1",
				"read-limit",
				"record-change",
			]);
			expect(prisma.creditCard.findUniqueOrThrow).toHaveBeenCalledWith({
				where: { id: "card-1" },
				select: { creditLimit: true, createdAt: true },
			});
		});

		it("writes at most one row for concurrent identical PATCHes", async () => {
			// Both requests read 10000 before locking; the second one locks after the first
			// committed, so its locked read already sees 5000.
			prisma.creditCard.findUniqueOrThrow
				.mockResolvedValueOnce({ creditLimit: new Decimal(10000), createdAt: new Date(0) })
				.mockResolvedValueOnce({ creditLimit: new Decimal(5000), createdAt: new Date(0) });
			await service.update("card-1", "p1", { creditLimit: 5000 });
			await service.update("card-1", "p1", { creditLimit: 5000 });
			expect(prisma.creditLimitChange.create).toHaveBeenCalledTimes(1);
		});

		it("rejects an effective date when the locked read shows the limit already applied", async () => {
			prisma.creditCard.findUniqueOrThrow.mockResolvedValue({
				creditLimit: new Decimal(5000),
				createdAt: new Date(0),
			});
			await expect(
				service.update("card-1", "p1", {
					creditLimit: 5000,
					creditLimitEffectiveDate: "2025-12-20",
				}),
			).rejects.toThrow(BadRequestException);
			expect(prisma.creditCard.update).not.toHaveBeenCalled();
			expect(prisma.creditLimitChange.create).not.toHaveBeenCalled();
		});

		it("without history rows, requires a backdate after the card's creation", async () => {
			// Created Dec 18 at 09:00 local: its local midnight is before the creation
			prisma.creditCard.findUniqueOrThrow.mockResolvedValue({
				creditLimit: new Decimal(10000),
				createdAt: zonedInstant({ year: 2025, month: 12, day: 18 }, TZ, 9),
			});
			for (const date of ["2025-12-17", "2025-12-18"]) {
				await expect(
					service.update("card-1", "p1", { creditLimit: 5000, creditLimitEffectiveDate: date }),
				).rejects.toThrow("creditLimitEffectiveDate must be after the card's creation");
			}
			expect(prisma.creditLimitChange.create).not.toHaveBeenCalled();

			await service.update("card-1", "p1", {
				creditLimit: 5000,
				creditLimitEffectiveDate: "2025-12-19",
			});
			expect(prisma.creditLimitChange.create).toHaveBeenCalledWith({
				data: {
					creditCardId: "card-1",
					creditLimit: 5000,
					effectiveAt: zonedInstant({ year: 2025, month: 12, day: 19 }, TZ),
				},
			});
		});

		it("answers 400 for a credit limit that is not integer cents on create and update", async () => {
			// Same options as the global pipe in main.ts
			const pipe = new ValidationPipe({
				whitelist: true,
				forbidNonWhitelisted: true,
				transform: true,
				transformOptions: { enableImplicitConversion: true },
			});
			const create = {
				accountId: "acct-1",
				cutDay: 5,
				paymentDay: 25,
				interestRate: 0.36,
			};
			for (const [metatype, body] of [
				[UpdateCreditCardDto, {}],
				[CreateCreditCardDto, create],
			] as const) {
				await expect(
					pipe.transform({ ...body, creditLimit: 5000.123 }, { type: "body", metatype }),
				).rejects.toThrow(BadRequestException);
				await expect(
					pipe.transform({ ...body, creditLimit: 5000.12 }, { type: "body", metatype }),
				).rejects.toThrow(BadRequestException);
				await expect(
					pipe.transform({ ...body, creditLimit: 500012 }, { type: "body", metatype }),
				).resolves.toMatchObject({ creditLimit: 500012 });
			}
		});

		it("backdates a change to the local midnight of creditLimitEffectiveDate", async () => {
			await service.update("card-1", "p1", {
				creditLimit: 15000,
				creditLimitEffectiveDate: "2025-12-20",
			});
			expect(prisma.creditCard.update.mock.calls[0][0].data).toEqual({ creditLimit: 15000 });
			expect(prisma.creditLimitChange.create).toHaveBeenCalledWith({
				data: {
					creditCardId: "card-1",
					creditLimit: 15000,
					effectiveAt: zonedInstant({ year: 2025, month: 12, day: 20 }, TZ),
				},
			});
			expect(prisma.cardStatement.findFirst).toHaveBeenCalledWith({
				where: { creditCardId: "card-1", isActive: true },
				orderBy: { periodEnd: "desc" },
				select: { periodEnd: true },
			});
		});

		it.each([
			["on the latest generated cut", "2025-12-15", {}],
			["before the latest generated cut", "2025-11-30", {}],
			["in the future", "2026-01-02", {}],
			[
				"on or before the latest recorded change",
				"2025-12-20",
				{ latestChange: zonedInstant({ year: 2025, month: 12, day: 20 }, TZ) },
			],
		])("rejects a backdate %s", async (_, date, { latestChange }: { latestChange?: Date }) => {
			if (latestChange) {
				prisma.creditLimitChange.findFirst.mockResolvedValue({ effectiveAt: latestChange });
			}
			await expect(
				service.update("card-1", "p1", { creditLimit: 5000, creditLimitEffectiveDate: date }),
			).rejects.toThrow(BadRequestException);
			expect(prisma.creditCard.update).not.toHaveBeenCalled();
			expect(prisma.creditLimitChange.create).not.toHaveBeenCalled();
		});

		it("rejects creditLimitEffectiveDate without a changed limit", async () => {
			for (const dto of [
				{ creditLimitEffectiveDate: "2025-12-20" },
				{ creditLimit: 10000, creditLimitEffectiveDate: "2025-12-20" },
			]) {
				await expect(service.update("card-1", "p1", dto)).rejects.toThrow(BadRequestException);
			}
			expect(prisma.creditCard.update).not.toHaveBeenCalled();
		});

		it("validates creditLimitEffectiveDate as YYYY-MM-DD", async () => {
			for (const [value, valid] of [
				["2025-12-20", true],
				["2025-12-20T00:00:00Z", false],
				["20/12/2025", false],
			] as const) {
				const errors = await validate(
					plainToInstance(UpdateCreditCardDto, { creditLimitEffectiveDate: value }),
				);
				expect(errors.length === 0).toBe(valid);
			}
		});

		it("lists the history of an owned card oldest first, with numeric limits", async () => {
			const first = new Date("2026-01-01T06:00:00.000Z");
			const second = new Date("2026-03-01T06:00:00.000Z");
			prisma.creditLimitChange.findMany.mockResolvedValue([
				{ id: "c1", creditLimit: new Decimal(10000), effectiveAt: first },
				{ id: "c2", creditLimit: new Decimal("7500.50"), effectiveAt: second },
			]);
			await expect(service.findCreditLimitHistory("card-1", "p1")).resolves.toEqual([
				{ creditLimit: 10000, effectiveAt: first },
				{ creditLimit: 7500.5, effectiveAt: second },
			]);
			expect(prisma.creditCard.findFirst.mock.calls[0][0].where).toEqual({
				id: "card-1",
				account: { profileId: "p1" },
			});
			expect(prisma.creditLimitChange.findMany).toHaveBeenCalledWith({
				where: { creditCardId: "card-1" },
				orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }],
				select: { creditLimit: true, effectiveAt: true },
			});
		});

		it("returns 404 for the history of a card the user does not own", async () => {
			prisma.creditCard.findFirst.mockResolvedValue(null);
			await expect(service.findCreditLimitHistory("card-x", "p1")).rejects.toThrow(
				NotFoundException,
			);
			expect(prisma.creditLimitChange.findMany).not.toHaveBeenCalled();
		});
	});
});

// ─── cancellation guard (credit balance) ─────────────────────────────────

describe("CreditCardsService — remove with a credit balance", () => {
	let service: CreditCardsService;
	let calls: string[];
	let prisma: {
		creditCard: { findFirst: jest.Mock; update: jest.Mock };
		account: { findUniqueOrThrow: jest.Mock; update: jest.Mock; delete: jest.Mock };
		$queryRaw: jest.Mock;
		$transaction: jest.Mock;
	};

	beforeEach(async () => {
		calls = [];
		const track = (name: string) => async () => {
			calls.push(name);
		};
		prisma = {
			creditCard: { findFirst: jest.fn(track("find-card")), update: jest.fn(track("update-card")) },
			account: {
				findUniqueOrThrow: jest.fn(track("read-balance")),
				update: jest.fn(track("update-account")),
				delete: jest.fn(track("delete-account")),
			},
			$queryRaw: jest.fn(async (sql: TemplateStringsArray, ...values: unknown[]) => {
				calls.push(`lock:${sql.join("?")}:${values.join(",")}`);
				return [];
			}),
			$transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
				calls.push("begin");
				const result = await fn(prisma);
				calls.push("commit");
				return result;
			}),
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				CreditCardsService,
				CreditCalculationService,
				{ provide: PrismaService, useValue: prisma },
			],
		}).compile();
		service = module.get(CreditCardsService);
	});

	const withBalance = (balance: string) => {
		prisma.creditCard.findFirst.mockImplementation(async () => {
			calls.push("find-card");
			return { id: "card-1", accountId: "acct-1" };
		});
		prisma.account.findUniqueOrThrow.mockImplementation(async () => {
			calls.push("read-balance");
			return { balance: new Decimal(balance) };
		});
	};

	const LOCK = "lock:SELECT id FROM accounts WHERE id = ? FOR UPDATE:acct-1";

	it.each(["remove", "removePermanent"] as const)(
		"%s rejects a card that holds a credit balance",
		async (method) => {
			withBalance("-25050");
			const call = service[method]("card-1", "p1");
			await expect(call).rejects.toThrow(BadRequestException);
			await expect(service[method]("card-1", "p1")).rejects.toThrow(
				"holds a credit balance of $250.50",
			);
			await expect(service[method]("card-1", "p1")).rejects.toThrow(
				"POST /credit-cards/:id/credit-balance/refund",
			);
			expect(prisma.creditCard.update).not.toHaveBeenCalled();
			expect(prisma.account.update).not.toHaveBeenCalled();
			expect(prisma.account.delete).not.toHaveBeenCalled();
		},
	);

	it("remove locks the card account before the check and deactivates in the same transaction", async () => {
		withBalance("0");
		await service.remove("card-1", "p1");
		expect(calls).toEqual([
			"begin",
			"find-card",
			LOCK,
			"read-balance",
			"update-card",
			"update-account",
			"commit",
		]);
		expect(prisma.account.findUniqueOrThrow).toHaveBeenCalledWith({
			where: { id: "acct-1" },
			select: { balance: true },
		});
	});

	it("removePermanent locks the card account before the check and deletes in the same transaction", async () => {
		withBalance("1200");
		await service.removePermanent("card-1", "p1");
		expect(calls).toEqual(["begin", "find-card", LOCK, "read-balance", "delete-account", "commit"]);
	});

	it.each(["0", "1200"])("remove deactivates a card with balance %s", async (balance) => {
		withBalance(balance);
		await service.remove("card-1", "p1");
		expect(prisma.creditCard.update).toHaveBeenCalledWith({
			where: { id: "card-1" },
			data: { isActive: false },
		});
		expect(prisma.account.update).toHaveBeenCalledWith({
			where: { id: "acct-1" },
			data: { isActive: false },
		});
	});

	it.each(["0", "1200"])("removePermanent deletes a card with balance %s", async (balance) => {
		withBalance(balance);
		await service.removePermanent("card-1", "p1");
		expect(prisma.account.delete).toHaveBeenCalledWith({ where: { id: "acct-1" } });
	});

	it("scopes the lookup to the profile and returns 404 when missing, without locking", async () => {
		prisma.creditCard.findFirst.mockResolvedValue(null);
		await expect(service.remove("card-1", "p1")).rejects.toThrow("Credit card not found");
		expect(prisma.creditCard.findFirst.mock.calls[0][0].where).toEqual({
			id: "card-1",
			account: { profileId: "p1" },
		});
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});
});

// ─── DTO money validation (integer cents) ───────────────────────────────

describe("Credit card DTOs: money is integer cents", () => {
	const propertiesOf = (errors: Awaited<ReturnType<typeof validate>>): string[] =>
		errors.flatMap((e) => (e.children?.length ? propertiesOf(e.children) : [e.property]));
	const errorsOf = async (
		metatype: new () => CreateCreditCardDto | UpdateCreditCardDto,
		body: object,
	) => propertiesOf(await validate(plainToInstance(metatype, body) as object));

	const card = {
		accountId: "acct-1",
		creditLimit: 5000000,
		cutDay: 5,
		paymentDay: 25,
		// Rates keep their decimals
		interestRate: 0.3649,
		cashAdvanceFeeRate: 0.0655,
		annualFee: 65000,
		annualFeeMonth: 3,
		lateFee: 40000,
	};
	const lastStatement = {
		cutDate: "2026-12-05",
		statementBalance: 1200000,
		noInterestPayment: 1150000,
		minPayment: 60000,
		paidAmount: 500000,
		installmentPlans: [
			{
				description: "TV",
				type: "MSCI",
				originalAmount: 1200000,
				totalMonths: 6,
				billedMonths: 1,
				monthlyAmount: 214231,
				interestRate: 0.2449,
			},
		],
	};

	it("accepts integer cents and rates with 4 decimals", async () => {
		expect(await errorsOf(CreateCreditCardDto, { ...card, lastStatement })).toEqual([]);
		expect(await errorsOf(UpdateCreditCardDto, { creditLimit: 500012, lateFee: 0 })).toEqual([]);
	});

	it.each(["creditLimit", "annualFee", "lateFee"])(
		"rejects a fractional %s on create and update",
		async (field) => {
			expect(await errorsOf(CreateCreditCardDto, { ...card, [field]: 5000.5 })).toEqual([field]);
			expect(await errorsOf(UpdateCreditCardDto, { [field]: 5000.5 })).toEqual([field]);
		},
	);

	it.each(["statementBalance", "noInterestPayment", "minPayment", "paidAmount"])(
		"rejects a fractional lastStatement.%s",
		async (field) => {
			const body = { ...card, lastStatement: { ...lastStatement, [field]: 1000.5 } };
			expect(await errorsOf(CreateCreditCardDto, body)).toEqual([field]);
		},
	);

	it.each([
		["originalAmount", 1200000.5],
		["monthlyAmount", 214230.97],
		["originalAmount", 0],
		["monthlyAmount", 0],
	])("rejects an imported plan %s of %p", async (field, value) => {
		const [plan] = lastStatement.installmentPlans;
		const body = {
			...card,
			lastStatement: { ...lastStatement, installmentPlans: [{ ...plan, [field]: value }] },
		};
		expect(await errorsOf(CreateCreditCardDto, body)).toEqual([field]);
	});
});
