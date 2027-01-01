import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { CardStatementsService } from "./card-statements.service";
import { QueryCardStatementsDto } from "./dto/card-statement.dto";

const Decimal = Prisma.Decimal;

describe("CardStatementsService (findAll filters)", () => {
	let service: CardStatementsService;
	let prisma: { cardStatement: { findMany: jest.Mock } };

	beforeEach(async () => {
		prisma = { cardStatement: { findMany: jest.fn().mockResolvedValue([]) } };
		const module: TestingModule = await Test.createTestingModule({
			providers: [CardStatementsService, { provide: PrismaService, useValue: prisma }],
		}).compile();
		service = module.get(CardStatementsService);
	});

	it("applies sortBy and order to orderBy", async () => {
		await service.findAllByProfile("p1", { sortBy: "periodEnd", order: "asc" });
		const call = prisma.cardStatement.findMany.mock.calls[0][0];
		expect(call.orderBy).toEqual({ periodEnd: "asc" });
	});

	it("passes creditCardId and isPaid filters through", async () => {
		await service.findAllByProfile("p1", { creditCardId: "card-1", isPaid: false });
		const call = prisma.cardStatement.findMany.mock.calls[0][0];
		expect(call.where.creditCardId).toBe("card-1");
		expect(call.where.isPaid).toBe(false);
	});

	it("computes the status with the profile timezone passed by the caller", async () => {
		// Due Sun Nov 1, 2026 in New York (DST ends: a 25h day), stored as local midnight
		const statement = {
			id: "stmt-1",
			balance: new Decimal(5000),
			minPayment: new Decimal(750),
			noInterestPayment: new Decimal(5000),
			paidAmount: new Decimal(0),
			paymentDueDate: new Date("2026-11-01T04:00:00.000Z"),
		};
		prisma.cardStatement.findMany.mockResolvedValue([statement]);
		Object.assign(prisma, { transaction: { groupBy: jest.fn().mockResolvedValue([]) } });
		jest.useFakeTimers().setSystemTime(new Date("2026-11-02T04:30:00.000Z")); // Nov 1 23:30 EST

		const [inNewYork] = await service.findAllByProfile("p1", {}, "America/New_York");
		const [inDefault] = await service.findAllByProfile("p1", {});
		jest.useRealTimers();

		expect(inNewYork.status).toBe("pending");
		expect(inDefault.status).toBe("overdue");
	});

	it("adds minPaymentWithInstallments = minPayment + billed mensualidades, as a number", async () => {
		const statement = {
			id: "stmt-1",
			balance: new Decimal(5000),
			minPayment: new Decimal(750),
			noInterestPayment: new Decimal(5000),
			paidAmount: new Decimal(0),
			paymentDueDate: null,
		};
		prisma.cardStatement.findMany.mockResolvedValue([statement, { ...statement, id: "stmt-2" }]);
		const groupBy = jest
			.fn()
			.mockResolvedValue([{ statementId: "stmt-1", _sum: { amount: new Decimal(500.5) } }]);
		Object.assign(prisma, { transaction: { groupBy } });

		const [withPlans, withoutPlans] = await service.findAllByProfile("p1");

		expect(withPlans.minPaymentWithInstallments).toBe(1250.5);
		expect(withoutPlans.minPaymentWithInstallments).toBe(750);
		expect(groupBy.mock.calls[0][0].where).toEqual({
			statementId: { in: ["stmt-1", "stmt-2"] },
			type: "INSTALLMENT",
		});
		expect(groupBy.mock.calls[0][0]._sum).toEqual({ amount: true, installmentIva: true });
	});

	it("adds creditBalance = max(-balance, 0) as a number", async () => {
		const statement = {
			id: "stmt-1",
			balance: new Decimal(-420.35),
			minPayment: new Decimal(0),
			noInterestPayment: new Decimal(0),
			paidAmount: new Decimal(0),
			paymentDueDate: null,
		};
		prisma.cardStatement.findMany.mockResolvedValue([
			statement,
			{ ...statement, id: "stmt-2", balance: new Decimal(1500) },
			{ ...statement, id: "stmt-3", balance: new Decimal(0) },
		]);
		Object.assign(prisma, { transaction: { groupBy: jest.fn().mockResolvedValue([]) } });

		const [inFavor, owed, zero] = await service.findAllByProfile("p1");

		expect(inFavor.creditBalance).toBe(420.35);
		expect(owed.creditBalance).toBe(0);
		expect(zero.creditBalance).toBe(0);
	});

	it("adds the IVA billed on top of FRENCH MSCI mensualidades", async () => {
		const statement = {
			id: "stmt-1",
			balance: new Decimal(5000),
			minPayment: new Decimal(750),
			noInterestPayment: new Decimal(5000),
			paidAmount: new Decimal(0),
			paymentDueDate: null,
		};
		prisma.cardStatement.findMany.mockResolvedValue([statement]);
		const groupBy = jest.fn().mockResolvedValue([
			{
				statementId: "stmt-1",
				_sum: { amount: new Decimal("2142.31"), installmentIva: new Decimal("38.40") },
			},
		]);
		Object.assign(prisma, { transaction: { groupBy } });

		const [result] = await service.findAllByProfile("p1");

		// 750 + 2,142.31 mensualidad + 38.40 IVA
		expect(result.minPaymentWithInstallments).toBe(2930.71);
	});

	it("summarizes the recorded bank figures and omits the raw reconciliation row", async () => {
		const statement = {
			id: "stmt-1",
			balance: new Decimal(5000),
			minPayment: new Decimal(750),
			noInterestPayment: new Decimal(5000),
			paidAmount: new Decimal(0),
			paymentDueDate: null,
		};
		prisma.cardStatement.findMany.mockResolvedValue([
			{
				...statement,
				reconciliation: {
					bankBalance: new Decimal("5230.50"),
					computedBalance: new Decimal(5000),
					adoptedAt: new Date("2026-11-20T18:00:00.000Z"),
				},
			},
			{ ...statement, id: "stmt-2", reconciliation: null },
		]);
		Object.assign(prisma, { transaction: { groupBy: jest.fn().mockResolvedValue([]) } });

		const [reconciled, plain] = await service.findAllByProfile("p1");

		expect(prisma.cardStatement.findMany.mock.calls[0][0].include).toEqual({
			reconciliation: { select: { bankBalance: true, computedBalance: true, adoptedAt: true } },
		});
		expect(reconciled.isReconciled).toBe(true);
		expect(reconciled.reconciliation).toEqual({ isAdopted: true, balanceDifference: 230.5 });
		expect(plain.isReconciled).toBe(false);
		expect(plain.reconciliation).toBeNull();
	});
});

describe("CardStatementsService.findTransactions", () => {
	let service: CardStatementsService;
	let prisma: {
		cardStatement: { findFirst: jest.Mock };
		transaction: { findMany: jest.Mock };
		installmentPlan: { findMany: jest.Mock };
	};

	beforeEach(async () => {
		prisma = {
			cardStatement: { findFirst: jest.fn() },
			transaction: { findMany: jest.fn() },
			installmentPlan: { findMany: jest.fn() },
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [CardStatementsService, { provide: PrismaService, useValue: prisma }],
		}).compile();
		service = module.get(CardStatementsService);
	});

	it("returns the transactions linked to the statement, oldest first, with installment null", async () => {
		const rows = [
			{ id: "tx-1", type: "EXPENSE" },
			{ id: "tx-2", type: "PAYMENT" },
		];
		prisma.cardStatement.findFirst.mockResolvedValue({ id: "stmt-1" });
		prisma.transaction.findMany.mockResolvedValue(rows);

		const result = await service.findTransactions("stmt-1", "profile-1");

		expect(result).toEqual([
			{ id: "tx-1", type: "EXPENSE", installment: null },
			{ id: "tx-2", type: "PAYMENT", installment: null },
		]);
		const call = prisma.transaction.findMany.mock.calls[0][0];
		expect(call.where).toEqual({ statementId: "stmt-1" });
		expect(call.orderBy).toEqual([{ date: "asc" }, { createdAt: "asc" }]);
		// No installment rows → no plan lookup
		expect(prisma.installmentPlan.findMany).not.toHaveBeenCalled();
	});

	it("lists INSTALLMENT rows first with their plan summary, loading plans in one batch", async () => {
		const cut = new Date(2026, 9, 15, 23, 59, 59, 999);
		prisma.cardStatement.findFirst.mockResolvedValue({ id: "stmt-2" });
		prisma.transaction.findMany.mockResolvedValue([
			{ id: "tx-buy", type: "EXPENSE", date: new Date(2026, 9, 1) },
			{ id: "tx-pay", type: "PAYMENT", date: new Date(2026, 9, 10) },
			{
				id: "tx-i-tv",
				type: "INSTALLMENT",
				date: cut,
				installmentPlanId: "plan-tv",
				installmentNumber: 5,
			},
			{
				id: "tx-i-laptop",
				type: "INSTALLMENT",
				date: cut,
				installmentPlanId: "plan-laptop",
				installmentNumber: 2,
			},
		]);
		prisma.installmentPlan.findMany.mockResolvedValue([
			{
				id: "plan-laptop",
				type: "MSI",
				status: "ACTIVE",
				totalMonths: 3,
				monthlyAmount: new Decimal(1000),
				transaction: {
					id: "tx-laptop",
					description: "Laptop",
					amount: new Decimal(3000),
					date: new Date(2026, 8, 5),
				},
				installments: [{ statement: { isPaid: true } }, { statement: { isPaid: false } }],
			},
			{
				id: "plan-tv",
				type: "MSCI",
				status: "PAID_OFF",
				totalMonths: 12,
				monthlyAmount: new Decimal(560),
				transaction: {
					id: "tx-tv",
					description: "TV",
					amount: new Decimal(6000),
					date: new Date(2026, 4, 5),
				},
				installments: Array.from({ length: 5 }, () => ({ statement: { isPaid: false } })),
			},
		]);

		const result = await service.findTransactions("stmt-2", "profile-1");

		expect(result.map((r) => r.id)).toEqual(["tx-i-laptop", "tx-i-tv", "tx-buy", "tx-pay"]);
		expect(prisma.installmentPlan.findMany).toHaveBeenCalledTimes(1);
		const planQuery = prisma.installmentPlan.findMany.mock.calls[0][0];
		expect(planQuery.where).toEqual({ id: { in: ["plan-tv", "plan-laptop"] } });

		expect(result[0].installment).toMatchObject({
			number: 2,
			totalInstallments: 3,
			billedInstallments: 2,
			paidInstallments: 1,
			remainingInstallments: 2,
			remainingAmount: 2000,
			purchase: { id: "tx-laptop", description: "Laptop", amount: 3000 },
		});
		expect(result[1].installment).toMatchObject({
			number: 5,
			type: "MSCI",
			status: "PAID_OFF",
			paidInstallments: 12,
			remainingInstallments: 0,
			principalAmount: 500,
			interestAmount: 60,
		});
		expect(result[2].installment).toBeNull();
		expect(result[3].installment).toBeNull();
	});

	it("exposes the interest and IVA stored on FRENCH MSCI rows", async () => {
		// Cents: 1,200,000 at 24% over 6, French payment 214,231
		prisma.cardStatement.findFirst.mockResolvedValue({ id: "stmt-3" });
		prisma.transaction.findMany.mockResolvedValue([
			{
				id: "tx-i-fridge",
				type: "INSTALLMENT",
				date: new Date(2026, 9, 15),
				amount: new Decimal(214231),
				installmentInterest: new Decimal(24000),
				installmentIva: new Decimal(3840),
				installmentPlanId: "plan-fridge",
				installmentNumber: 1,
			},
		]);
		prisma.installmentPlan.findMany.mockResolvedValue([
			{
				id: "plan-fridge",
				type: "MSCI",
				amortization: "FRENCH",
				interestRate: new Decimal("0.24"),
				status: "ACTIVE",
				totalMonths: 6,
				monthlyAmount: new Decimal(214231),
				transaction: {
					id: "tx-fridge",
					description: "Fridge",
					amount: new Decimal(1200000),
					date: new Date(2026, 9, 1),
				},
				installments: [{ statement: { isPaid: false } }],
			},
		]);

		const [row] = await service.findTransactions("stmt-3", "profile-1");

		expect(row.installment).toMatchObject({
			monthlyAmount: 214231,
			principalAmount: 190231,
			interestAmount: 24000,
			ivaAmount: 3840,
			remainingAmount: 1200000,
		});
	});

	it("scopes the statement lookup to the profile", async () => {
		prisma.cardStatement.findFirst.mockResolvedValue({ id: "stmt-1" });
		prisma.transaction.findMany.mockResolvedValue([]);

		await service.findTransactions("stmt-1", "profile-1");

		const call = prisma.cardStatement.findFirst.mock.calls[0][0];
		expect(call.where).toEqual({
			id: "stmt-1",
			creditCard: { account: { profileId: "profile-1" } },
		});
	});

	it("throws NotFound when the statement does not belong to the user", async () => {
		prisma.cardStatement.findFirst.mockResolvedValue(null);

		await expect(service.findTransactions("stmt-x", "profile-1")).rejects.toThrow(
			NotFoundException,
		);
		expect(prisma.transaction.findMany).not.toHaveBeenCalled();
	});
});

describe("QueryCardStatementsDto validation", () => {
	it("rejects an invalid sortBy value", async () => {
		const instance = plainToInstance(QueryCardStatementsDto, { sortBy: "bogus" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "sortBy")).toBe(true);
	});
});

describe("CardStatementsService.removePermanent", () => {
	const manual = { id: "stmt-1", isGenerated: false, isImported: false };

	async function build(statement: object, systemRows: number) {
		const prisma = {
			cardStatement: {
				findFirst: jest.fn().mockResolvedValue(statement),
				delete: jest.fn().mockResolvedValue(statement),
			},
			transaction: { count: jest.fn().mockResolvedValue(systemRows) },
		};
		const module: TestingModule = await Test.createTestingModule({
			providers: [CardStatementsService, { provide: PrismaService, useValue: prisma }],
		}).compile();
		return { service: module.get(CardStatementsService), prisma };
	}

	it.each([
		["generated", { ...manual, isGenerated: true }, 0],
		["imported", { ...manual, isImported: true }, 0],
		["with linked system rows", manual, 1],
	])("refuses a %s statement with 400 and deletes nothing", async (_label, statement, rows) => {
		const { service, prisma } = await build(statement, rows);
		await expect(service.removePermanent("stmt-1", "p1")).rejects.toThrow(BadRequestException);
		expect(prisma.cardStatement.delete).not.toHaveBeenCalled();
	});

	it("deletes a manual statement without system rows", async () => {
		const { service, prisma } = await build(manual, 0);
		await service.removePermanent("stmt-1", "p1");
		expect(prisma.cardStatement.delete).toHaveBeenCalledWith({ where: { id: "stmt-1" } });
	});
});
