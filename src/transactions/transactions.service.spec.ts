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
		transaction: { findMany: jest.Mock; count: jest.Mock };
	};

	beforeEach(async () => {
		prisma = {
			account: { findMany: jest.fn().mockResolvedValue([{ id: "a-1" }]) },
			transaction: {
				findMany: jest.fn().mockResolvedValue([]),
				count: jest.fn().mockResolvedValue(0),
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

	it("(8) TRANSFER from CREDIT bypasses over-limit validation", async () => {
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

		await service.create("p1", dto);

		expect(tx.transaction.create).toHaveBeenCalledTimes(1);
		expect(tx.creditCard.findFirst).not.toHaveBeenCalled();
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
// MSCI: monthlyAmount via calculateMsciMonthlyAmount, interestRate = rate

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
		expect(planData.interestRate).toBeDefined(); // not null for MSCI
		expect(planData.status).toBe("ACTIVE");
	});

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

	beforeEach(async () => {
		unapplied = [];
		cardBalance = card.balance;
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
			},
			category: { findFirst: jest.fn() },
			creditCard: {
				findFirst: jest.fn().mockResolvedValue({ id: "card-1", accountId: "acc-credit" }),
			},
			cardStatement: {
				findFirst: statements(statement),
				update: jest.fn().mockResolvedValue({}),
			},
			installmentPlan: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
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
		expect(tx.installmentPlan.updateMany).toHaveBeenCalledWith({
			where: { paidOffByTransactionId: "tx-pay", status: "PAID_OFF" },
			data: { status: "ACTIVE", paidOffByTransactionId: null },
		});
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

	it("re-stamps PAID_OFF plans to the latest remaining credit when the card stays cleared", async () => {
		cardBalance = new Decimal(-100);
		prisma.transaction.findFirst.mockResolvedValue(appliedPayment("tx-A", 600));
		tx.transaction.findFirst.mockResolvedValue({ id: "tx-older" });

		await service.remove("tx-A", "p1");

		expect(tx.transaction.findFirst).toHaveBeenCalledWith(
			expect.objectContaining({ where: expect.objectContaining({ id: { not: "tx-A" } }) }),
		);
		expect(tx.installmentPlan.updateMany).toHaveBeenCalledWith({
			where: { paidOffByTransactionId: "tx-A", status: "PAID_OFF" },
			data: { paidOffByTransactionId: "tx-older" },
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
	function setup(destType: "CREDIT" | "LOAN", balanceAfter: Prisma.Decimal) {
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
			data: { status: "PAID_OFF", paidOffByTransactionId: "tx-payment" },
		});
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
			transaction: { delete: jest.fn().mockResolvedValue({}), update: jest.fn() },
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
