import { ConfigService } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { CreditCalculationService } from "../credit-cards/calculations/credit-calculation.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
	CARD_FOR_GENERATION_INCLUDE,
	type CreditCardForGeneration,
	type PeriodPlan,
	periodCharges,
	StatementGenerationService,
} from "./statement-generation.service";

const Decimal = Prisma.Decimal;

/** Fixtures are process-local dates, so the profile timezone is the process one. */
const PROCESS_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Builds a mock tx object with chainable Prisma delegates.
 * Each delegate records calls and returns configurable resolved values.
 */
function createMockTx() {
	const models = ["cardStatement", "transaction", "installmentPlan", "account"];
	const tx: Record<string, Record<string, jest.Mock>> = {};
	for (const model of models) {
		tx[model] = {};
	}
	return tx;
}

describe("StatementGenerationService", () => {
	let service: StatementGenerationService;
	let prisma: {
		creditCard: { findMany: jest.Mock };
		$transaction: jest.Mock;
	};
	let calcService: {
		calculateAverageDailyBalance: jest.Mock;
		calculateInterest: jest.Mock;
		calculatePngi: jest.Mock;
		calculateRevolvingPrincipal: jest.Mock;
		calculateMinimumPayment: jest.Mock;
		calculatePaymentDueDate: jest.Mock;
	};
	let configService: { get: jest.Mock };

	beforeEach(async () => {
		calcService = {
			calculateAverageDailyBalance: jest.fn().mockReturnValue(new Decimal(1000)),
			calculateInterest: jest.fn().mockReturnValue({
				preIva: new Decimal(100),
				iva: new Decimal(16),
				total: new Decimal(116),
			}),
			calculatePngi: jest.fn().mockReturnValue(new Decimal(1000)),
			calculateRevolvingPrincipal: jest.fn().mockReturnValue(new Decimal(1000)),
			calculateMinimumPayment: jest.fn().mockReturnValue(new Decimal(250)),
			calculatePaymentDueDate: jest.fn().mockReturnValue(new Date(2026, 10, 4)),
		};
		configService = { get: jest.fn() };
		prisma = {
			creditCard: { findMany: jest.fn().mockResolvedValue([]) },
			$transaction: jest.fn(),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				StatementGenerationService,
				{ provide: PrismaService, useValue: prisma },
				{ provide: CreditCalculationService, useValue: calcService },
				{ provide: ConfigService, useValue: configService },
			],
		}).compile();
		service = module.get(StatementGenerationService);
	});

	describe("generateForAccount", () => {
		/** Runs generation for one Oct 15 2026 cut inside a caller-provided tx. */
		async function generateOneCut(card: object | null) {
			const tx = createMockTx();
			tx.creditCard = { findFirst: jest.fn().mockResolvedValue(card) };
			tx.cardStatement = {
				findFirst: jest.fn().mockResolvedValue(null),
				findUnique: jest.fn().mockResolvedValue(null),
				create: jest.fn().mockResolvedValue({ id: "stmt-1" }),
			};
			tx.transaction = {
				findMany: jest.fn().mockResolvedValue([]),
				updateMany: jest.fn().mockResolvedValue({ count: 0 }),
			};
			tx.installmentPlan = { findMany: jest.fn().mockResolvedValue([]) };
			tx.account = { findFirst: jest.fn().mockResolvedValue({ balance: new Decimal(0) }) };
			const realDateNow = Date.now;
			Date.now = jest.fn(() => new Date(2026, 9, 16).getTime());
			try {
				await service.generateForAccount(tx as unknown as Prisma.TransactionClient, "acc-1");
			} finally {
				Date.now = realDateNow;
			}
			return tx;
		}

		const card = {
			id: "card-1",
			accountId: "acc-1",
			cutDay: 15,
			interestRate: new Decimal(0.36),
			creditLimit: new Decimal(20000),
			paymentDueDays: 20,
			createdAt: new Date(2026, 8, 20),
			account: { profile: { timezone: PROCESS_TZ } },
		};

		it("uses the caller's transaction and marks a statement with PNGI 0 as paid", async () => {
			calcService.calculatePngi.mockReturnValue(new Decimal(0));

			const tx = await generateOneCut(card);

			expect(prisma.$transaction).not.toHaveBeenCalled();
			expect(tx.creditCard.findFirst).toHaveBeenCalledWith({
				where: { accountId: "acc-1", isActive: true },
				include: CARD_FOR_GENERATION_INCLUDE,
			});
			// The credit limit history is loaded with the card, oldest first
			expect(CARD_FOR_GENERATION_INCLUDE.creditLimitChanges).toEqual({
				orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }],
				select: { creditLimit: true, effectiveAt: true },
			});
			const data = tx.cardStatement.create.mock.calls[0][0].data;
			expect(data.isPaid).toBe(true);
			expect(data.remainingBalance.toNumber()).toBe(0);
		});

		it("leaves a statement that owes money unpaid, with remainingBalance = PNGI", async () => {
			const tx = await generateOneCut(card);

			const data = tx.cardStatement.create.mock.calls[0][0].data;
			expect(data.isPaid).toBe(false);
			expect(data.remainingBalance.toNumber()).toBe(1000);
		});

		it("uses the credit limit in force at the cut, not a later one, for the minimum payment", async () => {
			// Oct 15 cut generated on Oct 16, after the limit dropped on Oct 16 (local)
			await generateOneCut({
				...card,
				creditLimit: new Decimal(5000),
				creditLimitChanges: [
					{ creditLimit: new Decimal(20000), effectiveAt: new Date(2026, 8, 20) },
					{ creditLimit: new Decimal(5000), effectiveAt: new Date(2026, 9, 16) },
				],
			});
			const input = calcService.calculateMinimumPayment.mock.calls[0][0];
			expect(input.creditLimit.toNumber()).toBe(20000);
		});

		it("requires the credit limit history on the generation card type", () => {
			// A card loaded without CARD_FOR_GENERATION_INCLUDE lacks the history: compile error
			const loaded = {} as Omit<CreditCardForGeneration, "creditLimitChanges">;
			// @ts-expect-error creditLimitChanges is required
			const card: CreditCardForGeneration = loaded;
			expect(card).toBe(loaded);
		});

		it("falls back to the card's limit when it has no history", async () => {
			await generateOneCut({ ...card, creditLimit: new Decimal(7000), creditLimitChanges: [] });
			expect(calcService.calculateMinimumPayment.mock.calls[0][0].creditLimit.toNumber()).toBe(
				7000,
			);
		});

		it("does nothing for an account without an active credit card", async () => {
			const tx = await generateOneCut(null);

			expect(tx.cardStatement.findFirst).not.toHaveBeenCalled();
		});
	});

	describe("generatePending", () => {
		it("generates a single statement when one cut date has passed with no prior statement", async () => {
			configService.get.mockImplementation((key: string) => {
				if (key === "CREDIT_CARD_MAX_CATCH_UP_PERIODS") return "12";
				return undefined;
			});

			const card = {
				id: "card-1",
				accountId: "acc-1",
				cutDay: 15,
				interestRate: new Decimal(0.36),
				creditLimit: new Decimal(20000),
				paymentDueDays: 20,
				createdAt: new Date(2026, 0, 1), // card created Jan 1 2026
				account: { profile: { timezone: PROCESS_TZ } },
			};
			prisma.creditCard.findMany.mockResolvedValue([card]);

			const tx = createMockTx();
			tx.cardStatement = {
				findFirst: jest.fn().mockResolvedValue(null), // no prior statement
				findUnique: jest.fn().mockResolvedValue(null), // idempotency check: none
				create: jest.fn().mockResolvedValue({ id: "stmt-1" }),
			};
			tx.transaction = {
				findMany: jest.fn().mockResolvedValue([]), // no transactions in period
				updateMany: jest.fn().mockResolvedValue({ count: 0 }),
			};
			tx.installmentPlan = {
				findMany: jest.fn().mockResolvedValue([]),
				update: jest.fn().mockResolvedValue({}),
			};
			tx.account = {
				findFirst: jest.fn().mockResolvedValue({ id: "acc-1", balance: new Decimal(5000) }),
			};

			// $transaction receives a callback; invoke it with our tx mock
			prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
				return cb(tx);
			});

			// Current date is after Oct 15 2026 cut
			const realDateNow = Date.now;
			Date.now = jest.fn(() => new Date(2026, 9, 16).getTime());
			try {
				await service.generatePending("profile-1");
			} finally {
				Date.now = realDateNow;
			}

			expect(tx.cardStatement.create).toHaveBeenCalledTimes(1);
			const createCall = tx.cardStatement.create.mock.calls[0][0];
			expect(createCall.data.isGenerated).toBe(true);
			expect(createCall.data.creditCardId).toBe("card-1");
		});

		it("generates 3 statements when 3 cut dates have been missed", async () => {
			configService.get.mockImplementation((key: string) => {
				if (key === "CREDIT_CARD_MAX_CATCH_UP_PERIODS") return "12";
				return undefined;
			});

			const card = {
				id: "card-1",
				accountId: "acc-1",
				cutDay: 15,
				interestRate: new Decimal(0.36),
				creditLimit: new Decimal(20000),
				paymentDueDays: 20,
				createdAt: new Date(2026, 0, 1),
				account: { profile: { timezone: PROCESS_TZ } },
			};
			prisma.creditCard.findMany.mockResolvedValue([card]);

			const tx = createMockTx();
			// Last statement ended July 15 2026; now is Oct 20 2026 → 3 missed: Aug 15, Sep 15, Oct 15
			tx.cardStatement = {
				findFirst: jest.fn().mockResolvedValue({
					periodEnd: new Date(2026, 6, 15), // July 15
					paidAmount: new Decimal(0),
					noInterestPayment: new Decimal(1000),
				}),
				findUnique: jest.fn().mockResolvedValue(null),
				create: jest.fn(async ({ data }) => ({ id: "stmt-new", isActive: true, ...data })),
			};
			tx.transaction = {
				findMany: jest.fn().mockResolvedValue([]),
				updateMany: jest.fn().mockResolvedValue({ count: 0 }),
				create: jest.fn().mockResolvedValue({ id: "tx-interest" }),
			};
			tx.installmentPlan = {
				findMany: jest.fn().mockResolvedValue([]),
				update: jest.fn().mockResolvedValue({}),
			};
			tx.account = {
				findFirst: jest.fn().mockResolvedValue({ id: "acc-1", balance: new Decimal(5000) }),
				update: jest.fn().mockResolvedValue({}),
			};

			prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
				return cb(tx);
			});

			const realDateNow = Date.now;
			Date.now = jest.fn(() => new Date(2026, 9, 20).getTime());
			try {
				await service.generatePending("profile-1");
			} finally {
				Date.now = realDateNow;
			}

			expect(tx.cardStatement.create).toHaveBeenCalledTimes(3);
			// Only active cards and active statements drive generation
			expect(prisma.creditCard.findMany.mock.calls[0][0].where).toEqual({
				isActive: true,
				account: { profileId: "profile-1" },
			});
			expect(tx.cardStatement.findFirst.mock.calls[0][0].where).toEqual({
				creditCardId: "card-1",
				isActive: true,
			});
		});

		it("skips a period that already has a statement (idempotency)", async () => {
			configService.get.mockImplementation((key: string) => {
				if (key === "CREDIT_CARD_MAX_CATCH_UP_PERIODS") return "12";
				return undefined;
			});

			const card = {
				id: "card-1",
				accountId: "acc-1",
				cutDay: 15,
				interestRate: new Decimal(0.36),
				creditLimit: new Decimal(20000),
				paymentDueDays: 20,
				createdAt: new Date(2026, 0, 1),
				account: { profile: { timezone: PROCESS_TZ } },
			};
			prisma.creditCard.findMany.mockResolvedValue([card]);

			const existingStatement = { id: "stmt-existing", periodStart: new Date(2026, 8, 16) };
			const tx = createMockTx();
			tx.cardStatement = {
				findFirst: jest.fn().mockResolvedValue(null), // no prior latest
				// Idempotency: findUnique returns an existing statement for that period
				findUnique: jest.fn().mockResolvedValue(existingStatement),
				create: jest.fn().mockResolvedValue({ id: "stmt-new" }),
			};
			tx.transaction = {
				findMany: jest.fn().mockResolvedValue([]),
				updateMany: jest.fn().mockResolvedValue({ count: 0 }),
			};
			tx.installmentPlan = {
				findMany: jest.fn().mockResolvedValue([]),
				update: jest.fn().mockResolvedValue({}),
			};
			tx.account = {
				findFirst: jest.fn().mockResolvedValue({ id: "acc-1", balance: new Decimal(5000) }),
			};

			prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
				return cb(tx);
			});

			const realDateNow = Date.now;
			Date.now = jest.fn(() => new Date(2026, 9, 16).getTime());
			try {
				await service.generatePending("profile-1");
			} finally {
				Date.now = realDateNow;
			}

			// No new statement should be created because the only period already exists
			expect(tx.cardStatement.create).not.toHaveBeenCalled();
		});

		it("uses last day of month when cutDay exceeds month length (cutDay 31 in February)", async () => {
			configService.get.mockImplementation((key: string) => {
				if (key === "CREDIT_CARD_MAX_CATCH_UP_PERIODS") return "12";
				return undefined;
			});

			const card = {
				id: "card-1",
				accountId: "acc-1",
				cutDay: 31,
				interestRate: new Decimal(0.36),
				creditLimit: new Decimal(20000),
				paymentDueDays: 20,
				createdAt: new Date(2026, 0, 1),
				account: { profile: { timezone: PROCESS_TZ } },
			};
			prisma.creditCard.findMany.mockResolvedValue([card]);

			const tx = createMockTx();
			tx.cardStatement = {
				findFirst: jest.fn().mockResolvedValue(null),
				findUnique: jest.fn().mockResolvedValue(null),
				create: jest.fn().mockResolvedValue({ id: "stmt-1" }),
			};
			tx.transaction = {
				findMany: jest.fn().mockResolvedValue([]),
				updateMany: jest.fn().mockResolvedValue({ count: 0 }),
			};
			tx.installmentPlan = {
				findMany: jest.fn().mockResolvedValue([]),
				update: jest.fn().mockResolvedValue({}),
			};
			tx.account = {
				findFirst: jest.fn().mockResolvedValue({ id: "acc-1", balance: new Decimal(5000) }),
			};

			prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
				return cb(tx);
			});

			// Now is Mar 1 2026 → Feb period (cut day 31 → Feb 28) should be generated
			const realDateNow = Date.now;
			Date.now = jest.fn(() => new Date(2026, 2, 1).getTime());
			try {
				await service.generatePending("profile-1");
			} finally {
				Date.now = realDateNow;
			}

			expect(tx.cardStatement.create).toHaveBeenCalled();
			const createCall = tx.cardStatement.create.mock.calls[0][0];
			// periodEnd should be Feb 28 (not Mar 3)
			const periodEnd = new Date(createCall.data.periodEnd);
			expect(periodEnd.getDate()).toBe(28);
			expect(periodEnd.getMonth()).toBe(1); // February (0-indexed)
		});

		it("generates a statement even when there are no transactions in the period", async () => {
			configService.get.mockImplementation((key: string) => {
				if (key === "CREDIT_CARD_MAX_CATCH_UP_PERIODS") return "12";
				return undefined;
			});

			const card = {
				id: "card-1",
				accountId: "acc-1",
				cutDay: 15,
				interestRate: new Decimal(0.36),
				creditLimit: new Decimal(20000),
				paymentDueDays: 20,
				createdAt: new Date(2026, 0, 1),
				account: { profile: { timezone: PROCESS_TZ } },
			};
			prisma.creditCard.findMany.mockResolvedValue([card]);

			const tx = createMockTx();
			tx.cardStatement = {
				findFirst: jest.fn().mockResolvedValue(null),
				findUnique: jest.fn().mockResolvedValue(null),
				create: jest.fn().mockResolvedValue({ id: "stmt-1" }),
			};
			tx.transaction = {
				findMany: jest.fn().mockResolvedValue([]), // empty period
				updateMany: jest.fn().mockResolvedValue({ count: 0 }),
			};
			tx.installmentPlan = {
				findMany: jest.fn().mockResolvedValue([]),
				update: jest.fn().mockResolvedValue({}),
			};
			tx.account = {
				findFirst: jest.fn().mockResolvedValue({ id: "acc-1", balance: new Decimal(5000) }),
			};

			prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
				return cb(tx);
			});

			const realDateNow = Date.now;
			Date.now = jest.fn(() => new Date(2026, 9, 16).getTime());
			try {
				await service.generatePending("profile-1");
			} finally {
				Date.now = realDateNow;
			}

			// Statement still created with carried-forward balance
			expect(tx.cardStatement.create).toHaveBeenCalledTimes(1);
			// No transactions to link, so updateMany is skipped
			expect(tx.transaction.updateMany).not.toHaveBeenCalled();
			// Calculation service called for the empty period
			expect(calcService.calculateAverageDailyBalance).toHaveBeenCalled();
		});

		it("does not generate statements for periods before the card was created", async () => {
			configService.get.mockImplementation((key: string) => {
				if (key === "CREDIT_CARD_MAX_CATCH_UP_PERIODS") return "12";
				return undefined;
			});

			// Card created Nov 2 2026, cutDay 7
			// The period Sep 8 - Oct 7 ended BEFORE the card existed → must be skipped
			// The period Oct 8 - Nov 7 hasn't ended yet (Nov 7 is in the future) → no statement
			// Expected: zero statements generated
			const card = {
				id: "card-1",
				accountId: "acc-1",
				cutDay: 7,
				interestRate: new Decimal(0.36),
				creditLimit: new Decimal(1000000),
				paymentDueDays: 21,
				createdAt: new Date(2026, 10, 2), // Nov 2 2026
				account: { profile: { timezone: PROCESS_TZ } },
			};
			prisma.creditCard.findMany.mockResolvedValue([card]);

			const tx = createMockTx();
			tx.cardStatement = {
				findFirst: jest.fn().mockResolvedValue(null),
				findUnique: jest.fn().mockResolvedValue(null),
				create: jest.fn().mockResolvedValue({ id: "stmt-1" }),
			};
			tx.transaction = {
				findMany: jest.fn().mockResolvedValue([]),
				updateMany: jest.fn().mockResolvedValue({ count: 0 }),
			};
			tx.installmentPlan = {
				findMany: jest.fn().mockResolvedValue([]),
				update: jest.fn().mockResolvedValue({}),
			};
			tx.account = {
				findFirst: jest.fn().mockResolvedValue({ id: "acc-1", balance: new Decimal(200000) }),
			};

			prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
				return cb(tx);
			});

			// Current date is Nov 3 2026 (after card creation, before Nov 7 cut)
			const realDateNow = Date.now;
			Date.now = jest.fn(() => new Date(2026, 10, 3).getTime());
			try {
				await service.generatePending("profile-1");
			} finally {
				Date.now = realDateNow;
			}

			// No statements should be generated — the only passed period (Oct 7) was before createdAt
			expect(tx.cardStatement.create).not.toHaveBeenCalled();
		});
	});

	describe("installment transactions at the cut", () => {
		const card = {
			id: "card-1",
			accountId: "acc-1",
			cutDay: 15,
			interestRate: new Decimal(0.36),
			creditLimit: new Decimal(20000),
			paymentDueDays: 20,
			createdAt: new Date(2026, 0, 1),
			account: { profile: { timezone: PROCESS_TZ } },
		};

		function planFixture(overrides: Record<string, unknown>) {
			return {
				id: "plan-1",
				transactionId: "tx-purchase",
				type: "MSI",
				totalMonths: 3,
				currentMonth: 1,
				monthlyAmount: new Decimal(1000),
				interestRate: null,
				status: "ACTIVE",
				transaction: {
					id: "tx-purchase",
					amount: new Decimal(3000),
					description: "Laptop",
					date: new Date(2026, 8, 20),
				},
				...overrides,
			};
		}

		async function runWithPlans(plans: unknown[], balance = 3000) {
			prisma.creditCard.findMany.mockResolvedValue([card]);
			const tx = createMockTx();
			tx.cardStatement = {
				findFirst: jest.fn().mockResolvedValue(null),
				findUnique: jest.fn().mockResolvedValue(null),
				create: jest.fn().mockResolvedValue({ id: "stmt-1" }),
			};
			tx.transaction = {
				findMany: jest.fn().mockResolvedValue([]),
				updateMany: jest.fn().mockResolvedValue({ count: 0 }),
				create: jest.fn().mockResolvedValue({ id: "tx-installment" }),
			};
			tx.installmentPlan = {
				findMany: jest.fn().mockResolvedValue(plans),
				update: jest.fn().mockResolvedValue({}),
			};
			tx.account = {
				findFirst: jest.fn().mockResolvedValue({ id: "acc-1", balance: new Decimal(balance) }),
				update: jest.fn().mockResolvedValue({}),
			};
			prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
				cb(tx),
			);
			const realDateNow = Date.now;
			Date.now = jest.fn(() => new Date(2026, 9, 16).getTime());
			try {
				await service.generatePending("profile-1");
			} finally {
				Date.now = realDateNow;
			}
			return tx;
		}

		it("creates one INSTALLMENT transaction per active plan, linked to the new statement", async () => {
			const tx = await runWithPlans([planFixture({})]);

			expect(tx.transaction.create).toHaveBeenCalledTimes(1);
			const { data } = tx.transaction.create.mock.calls[0][0];
			const periodEnd = tx.cardStatement.create.mock.calls[0][0].data.periodEnd;
			expect(data).toEqual({
				accountId: "acc-1",
				type: "INSTALLMENT",
				amount: new Decimal(1000),
				description: "Laptop (2/3)",
				date: periodEnd,
				statementId: "stmt-1",
				categoryId: null,
				installmentPlanId: "plan-1",
				installmentNumber: 2,
				installmentInterest: null,
				installmentIva: null,
			});
			// MSI installments are informational: no balance movement
			expect(tx.account.update).not.toHaveBeenCalled();
		});

		it("LEGACY_FLAT MSCI: increments the balance by the flat interest component only", async () => {
			const tx = await runWithPlans([
				planFixture({
					type: "MSCI",
					amortization: "LEGACY_FLAT",
					totalMonths: 12,
					currentMonth: 0,
					monthlyAmount: new Decimal(560),
					interestRate: new Decimal(0.12),
					transaction: {
						id: "tx-purchase",
						amount: new Decimal(6000),
						description: null,
						date: new Date(2026, 8, 20),
					},
				}),
			]);

			const { data } = tx.transaction.create.mock.calls[0][0];
			expect(data.description).toBe("Installment purchase (1/12)");
			// Legacy rows keep the stored mensualidad and no separate IVA
			expect(data.amount.toFixed(2)).toBe("560.00");
			expect(data.installmentInterest).toBeNull();
			expect(data.installmentIva).toBeNull();
			expect(tx.account.update).toHaveBeenCalledWith({
				where: { id: "acc-1" },
				data: { balance: { increment: 60 } },
			});
		});

		// 1,200,000 cents at 24% annual over 6 months: fixed payment 214,231 cents
		function frenchPlan(overrides: Record<string, unknown> = {}) {
			return planFixture({
				type: "MSCI",
				amortization: "FRENCH",
				totalMonths: 6,
				currentMonth: 0,
				monthlyAmount: new Decimal(214231),
				interestRate: new Decimal("0.24"),
				transaction: {
					id: "tx-purchase",
					amount: new Decimal(1200000),
					description: "TV",
					date: new Date(2026, 8, 20),
				},
				...overrides,
			});
		}

		it("FRENCH MSCI: bills interest on the balance with IVA on top and stores both", async () => {
			const tx = await runWithPlans([frenchPlan()], 1200000);

			const { data } = tx.transaction.create.mock.calls[0][0];
			expect(data.description).toBe("TV (1/6)");
			expect(data.amount.toNumber()).toBe(214231);
			expect(data.installmentInterest.toNumber()).toBe(24000);
			expect(data.installmentIva.toNumber()).toBe(3840);
			// interest + IVA are new debt
			expect(tx.account.update).toHaveBeenCalledWith({
				where: { id: "acc-1" },
				data: { balance: { increment: 27840 } },
			});
			const statement = tx.cardStatement.create.mock.calls[0][0].data;
			// 1,200,000 principal + 24,000 interest + 3,840 IVA
			expect(statement.balance.toNumber()).toBe(1227840);
			// PNGI bills the mensualidad 214,231 + IVA 3,840; the whole 1,200,000 is financed
			const [plan] = calcService.calculatePngi.mock.calls[0][0].installmentPlans;
			expect(plan.currentMensualidad.toNumber()).toBe(218071);
			expect(plan.remainingBalance.toNumber()).toBe(1200000);
		});

		it("FRENCH MSCI: the last installment closes the plan (6/6 due 214,903)", async () => {
			const tx = await runWithPlans([frenchPlan({ currentMonth: 5 })], 210030);

			const { data } = tx.transaction.create.mock.calls[0][0];
			expect(data.installmentNumber).toBe(6);
			// Opening balance 210,030: interest 4,200.6 → 4,201, IVA 672.16 → 672
			expect(data.amount.toNumber()).toBe(214231);
			expect(data.installmentInterest.toNumber()).toBe(4201);
			expect(data.installmentIva.toNumber()).toBe(672);
			const [plan] = calcService.calculatePngi.mock.calls[0][0].installmentPlans;
			expect(plan.currentMensualidad.toNumber()).toBe(214903);
			expect(plan.remainingBalance.toNumber()).toBe(210030);
			expect(tx.installmentPlan.update).toHaveBeenCalledWith({
				where: { id: "plan-1" },
				data: { currentMonth: 6, status: "COMPLETED" },
			});
		});

		it("FRENCH MSCI imported plan: continues the schedule after the imported installments", async () => {
			const tx = await runWithPlans([frenchPlan({ currentMonth: 2, importedMonths: 2 })], 815733);

			const { data } = tx.transaction.create.mock.calls[0][0];
			expect(data.installmentNumber).toBe(3);
			// Opening balance of 3/6 is 815,733 → interest 16,314.66 → 16,315, IVA 2,610.4 → 2,610
			expect(data.installmentInterest.toNumber()).toBe(16315);
			expect(data.installmentIva.toNumber()).toBe(2610);
			const [plan] = calcService.calculatePngi.mock.calls[0][0].installmentPlans;
			expect(plan.currentMensualidad.toNumber()).toBe(216841);
			expect(plan.remainingBalance.toNumber()).toBe(815733);
		});

		it("excludes INSTALLMENT rows from every period query", async () => {
			const tx = await runWithPlans([]);

			expect(tx.transaction.findMany).toHaveBeenCalledTimes(2);
			for (const [args] of tx.transaction.findMany.mock.calls) {
				expect(args.where.type).toEqual({ not: "INSTALLMENT" });
			}
			expect(tx.transaction.create).not.toHaveBeenCalled();
		});
	});
});

describe("periodCharges", () => {
	const periodEnd = new Date(2026, 9, 15, 23, 59, 59, 999);
	const plan = (over: Partial<PeriodPlan> = {}): PeriodPlan => ({
		status: "ACTIVE",
		type: "MSI",
		totalMonths: 6,
		currentMonth: 1,
		monthlyAmount: new Decimal(1000),
		updatedAt: new Date(2026, 9, 1),
		transaction: { amount: new Decimal(6000), date: new Date(2026, 9, 5) },
		...over,
	});

	it("bills the next installment plus the missed ones", () => {
		expect(
			periodCharges(plan({ missedInstallments: 2 }), periodEnd).map((r) => r.installmentNumber),
		).toEqual([2, 3, 4]);
	});

	it.each([
		["at totalMonths", {}],
		["past totalMonths", { currentMonth: 7 }],
		["with missed installments", { missedInstallments: 3 }],
		["with a due payoff request", { payoffRequestedAt: new Date(2026, 9, 10) }],
	])("bills nothing once the last installment was billed (%s)", (_label, over) => {
		expect(periodCharges(plan({ currentMonth: 6, ...over }), periodEnd)).toEqual([]);
	});
});
