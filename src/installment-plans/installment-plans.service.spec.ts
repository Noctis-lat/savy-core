import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { CreateInstallmentPlanRefundDto } from "./dto/installment-plan.dto";
import { InstallmentPlansService } from "./installment-plans.service";

const Decimal = Prisma.Decimal;

const NOW = new Date("2026-11-03T12:00:00.000Z");
const MX = "America/Mexico_City";
const TODAY_MX = new Date("2026-11-03T00:00:00.000Z");

const CARD = { id: "card-1", accountId: "acct-1", isActive: true };

function makePlan(over: Record<string, unknown> = {}) {
	return {
		id: "plan-1",
		transactionId: "tx-1",
		type: "MSI",
		totalMonths: 12,
		currentMonth: 3,
		importedMonths: 0,
		monthlyAmount: new Decimal(1000),
		interestRate: null,
		amortization: "FRENCH",
		status: "ACTIVE",
		paidOffByTransactionId: null,
		payoffRequestedAt: null,
		cancelledAt: null,
		refunds: [],
		createdAt: new Date("2026-10-05T00:00:00.000Z"),
		updatedAt: new Date("2026-10-05T00:00:00.000Z"),
		transaction: {
			id: "tx-1",
			description: "Laptop",
			amount: new Decimal(12000),
			date: new Date("2026-10-05T18:00:00.000Z"),
		},
		...over,
	};
}

describe("InstallmentPlansService", () => {
	let service: InstallmentPlansService;
	let tx: {
		creditCard: { findFirst: jest.Mock };
		installmentPlan: { findMany: jest.Mock; findFirst: jest.Mock; update: jest.Mock };
		cardStatement: { findFirst: jest.Mock };
		transaction: { create: jest.Mock };
		account: { update: jest.Mock };
		$queryRaw: jest.Mock;
	};
	let generation: { generateForAccount: jest.Mock };
	const calls: string[] = [];

	beforeEach(async () => {
		calls.length = 0;
		tx = {
			creditCard: { findFirst: jest.fn().mockResolvedValue(CARD) },
			installmentPlan: {
				findMany: jest.fn().mockImplementation(async () => {
					calls.push("read");
					return [makePlan()];
				}),
				findFirst: jest.fn().mockImplementation(async () => {
					calls.push("read");
					return makePlan();
				}),
				update: jest.fn().mockImplementation(async ({ data }) => makePlan(data)),
			},
			cardStatement: {
				findFirst: jest.fn().mockResolvedValue({ periodEnd: new Date("2026-10-15T23:59:59.999Z") }),
			},
			transaction: {
				create: jest.fn().mockImplementation(async ({ data }) => ({
					id: "refund-1",
					statementId: null,
					createdAt: NOW,
					...data,
				})),
			},
			account: { update: jest.fn() },
			$queryRaw: jest.fn().mockImplementation(async () => {
				calls.push("lock");
				return [];
			}),
		};
		generation = {
			generateForAccount: jest.fn().mockImplementation(async () => {
				calls.push("generate");
			}),
		};
		const prisma = {
			$transaction: jest.fn(async (cb: (client: unknown) => Promise<unknown>) => cb(tx)),
		};
		const moduleRef = await Test.createTestingModule({
			providers: [
				InstallmentPlansService,
				{ provide: PrismaService, useValue: prisma },
				{ provide: StatementGenerationService, useValue: generation },
			],
		}).compile();
		service = moduleRef.get(InstallmentPlansService);
	});

	describe("findActive", () => {
		it("lists the card's ACTIVE plans after generating its missing statements", async () => {
			const result = await service.findActive("card-1", "profile-1");

			expect(tx.creditCard.findFirst.mock.calls[0][0].where).toEqual({
				id: "card-1",
				account: { profileId: "profile-1" },
			});
			expect(generation.generateForAccount).toHaveBeenCalledWith(tx, "acct-1");
			expect(calls).toEqual(["generate", "read"]);
			const query = tx.installmentPlan.findMany.mock.calls[0][0];
			expect(query.where).toEqual({ status: "ACTIVE", transaction: { accountId: "acct-1" } });
			expect(query.orderBy).toEqual({ transaction: { date: "asc" } });
			expect(result).toEqual([
				{
					id: "plan-1",
					purchaseTransactionId: "tx-1",
					description: "Laptop",
					purchaseDate: new Date("2026-10-05T18:00:00.000Z"),
					purchaseAmount: 12000,
					type: "MSI",
					amortization: null,
					status: "ACTIVE",
					totalMonths: 12,
					billedInstallments: 3,
					remainingInstallments: 9,
					monthlyAmount: 1000,
					interestRate: null,
					remainingPrincipal: 9000,
					payoffRequestedAt: null,
					refundedAmount: 0,
					cancelledAt: null,
				},
			]);
		});

		it("reports the refunds recorded against each plan", async () => {
			tx.installmentPlan.findMany.mockResolvedValue([
				makePlan({ refunds: [{ amount: new Decimal("250.50"), date: NOW }] }),
			]);

			const [plan] = await service.findActive("card-1", "profile-1");

			expect(tx.installmentPlan.findMany.mock.calls[0][0].include).toEqual({
				transaction: true,
				refunds: { select: { amount: true, date: true } },
			});
			expect(plan.refundedAmount).toBe(250.5);
		});

		it("returns the French schedule balance as the remaining principal of FRENCH MSCI", async () => {
			tx.installmentPlan.findMany.mockResolvedValue([
				makePlan({
					type: "MSCI",
					totalMonths: 6,
					currentMonth: 1,
					monthlyAmount: new Decimal(214231),
					interestRate: new Decimal("0.24"),
					transaction: {
						id: "tx-1",
						description: "TV",
						amount: new Decimal(1200000),
						date: new Date("2026-10-05T18:00:00.000Z"),
					},
				}),
			]);

			const [plan] = await service.findActive("card-1", "profile-1");

			// Cents: 1,200,000 − (214,231 − 24,000 interest of installment 1)
			expect(plan.remainingPrincipal).toBe(1009769);
			expect(plan.interestRate).toBe(0.24);
		});

		it("throws NotFoundException for a card of another profile", async () => {
			tx.creditCard.findFirst.mockResolvedValue(null);

			await expect(service.findActive("card-1", "profile-2")).rejects.toThrow(NotFoundException);
			expect(generation.generateForAccount).not.toHaveBeenCalled();
		});
	});

	describe("requestPayoff", () => {
		it("stamps payoffRequestedAt after generating the missing statements", async () => {
			const now = new Date("2026-11-03T12:00:00.000Z");
			jest.spyOn(Date, "now").mockReturnValue(now.getTime());

			const result = await service.requestPayoff("card-1", "plan-1", "profile-1");

			expect(calls).toEqual(["generate", "read"]);
			expect(tx.installmentPlan.findFirst.mock.calls[0][0].where).toEqual({
				id: "plan-1",
				transaction: { accountId: "acct-1" },
			});
			expect(tx.installmentPlan.update.mock.calls[0][0]).toMatchObject({
				where: { id: "plan-1" },
				data: { payoffRequestedAt: now },
			});
			expect(result.payoffRequestedAt).toEqual(now);
			expect(result.remainingPrincipal).toBe(9000);
			jest.restoreAllMocks();
		});

		it("throws NotFoundException for a plan that is not on the card", async () => {
			tx.installmentPlan.findFirst.mockResolvedValue(null);

			await expect(service.requestPayoff("card-1", "plan-x", "profile-1")).rejects.toThrow(
				NotFoundException,
			);
			expect(tx.installmentPlan.update).not.toHaveBeenCalled();
		});

		it.each(["COMPLETED", "CANCELLED", "PAID_OFF"])("rejects a %s plan", async (status) => {
			tx.installmentPlan.findFirst.mockResolvedValue(makePlan({ status }));

			await expect(service.requestPayoff("card-1", "plan-1", "profile-1")).rejects.toThrow(
				"Only active installment plans can be paid off",
			);
			expect(tx.installmentPlan.update).not.toHaveBeenCalled();
		});

		it("rejects a plan with a pending request", async () => {
			tx.installmentPlan.findFirst.mockResolvedValue(
				makePlan({ payoffRequestedAt: new Date("2026-11-01T00:00:00.000Z") }),
			);

			await expect(service.requestPayoff("card-1", "plan-1", "profile-1")).rejects.toThrow(
				"A payoff is already requested for this installment plan",
			);
		});

		it("rejects a plan without remaining principal", async () => {
			tx.installmentPlan.findFirst.mockResolvedValue(makePlan({ currentMonth: 12 }));

			await expect(service.requestPayoff("card-1", "plan-1", "profile-1")).rejects.toThrow(
				BadRequestException,
			);
		});

		it("rejects plans of an inactive card", async () => {
			tx.creditCard.findFirst.mockResolvedValue({ ...CARD, isActive: false });

			await expect(service.requestPayoff("card-1", "plan-1", "profile-1")).rejects.toThrow(
				BadRequestException,
			);
			expect(tx.installmentPlan.update).not.toHaveBeenCalled();
		});
	});

	describe("cancelPayoff", () => {
		it("clears a pending request", async () => {
			tx.installmentPlan.findFirst.mockResolvedValue(
				makePlan({ payoffRequestedAt: new Date("2026-11-01T00:00:00.000Z") }),
			);

			const result = await service.cancelPayoff("card-1", "plan-1", "profile-1");

			expect(generation.generateForAccount).toHaveBeenCalledWith(tx, "acct-1");
			expect(tx.installmentPlan.update.mock.calls[0][0]).toMatchObject({
				where: { id: "plan-1" },
				data: { payoffRequestedAt: null },
			});
			expect(result.payoffRequestedAt).toBeNull();
		});

		it("rejects a plan without a request", async () => {
			await expect(service.cancelPayoff("card-1", "plan-1", "profile-1")).rejects.toThrow(
				"No payoff is requested for this installment plan",
			);
		});

		it("rejects a payoff already billed (plan PAID_OFF)", async () => {
			tx.installmentPlan.findFirst.mockResolvedValue(
				makePlan({
					status: "PAID_OFF",
					currentMonth: 12,
					payoffRequestedAt: new Date("2026-11-01T00:00:00.000Z"),
				}),
			);

			await expect(service.cancelPayoff("card-1", "plan-1", "profile-1")).rejects.toThrow(
				"The payoff can only be cancelled while the installment plan is active",
			);
			expect(tx.installmentPlan.update).not.toHaveBeenCalled();
		});

		it("throws NotFoundException for a card of another profile", async () => {
			tx.creditCard.findFirst.mockResolvedValue(null);

			await expect(service.cancelPayoff("card-1", "plan-1", "profile-2")).rejects.toThrow(
				NotFoundException,
			);
		});
	});

	describe("recordRefund", () => {
		beforeEach(() => {
			jest.spyOn(Date, "now").mockReturnValue(NOW.getTime());
		});
		afterEach(() => {
			jest.restoreAllMocks();
		});

		it("cancels the plan when the purchase is fully refunded", async () => {
			const result = await service.recordRefund(
				"card-1",
				"plan-1",
				"profile-1",
				{ amount: 12000 },
				MX,
			);

			// Pending cuts, ownership read, plan row lock, then a fresh read of the plan
			expect(calls).toEqual(["generate", "read", "lock", "read"]);
			const [sql, planId] = tx.$queryRaw.mock.calls[0];
			expect(sql.join("?")).toBe("SELECT id FROM installment_plans WHERE id = ? FOR UPDATE");
			expect(planId).toBe("plan-1");
			expect(tx.cardStatement.findFirst.mock.calls[0][0].where).toEqual({
				creditCardId: "card-1",
				isActive: true,
			});
			expect(tx.transaction.create.mock.calls[0][0].data).toEqual({
				accountId: "acct-1",
				type: "INCOME",
				amount: new Decimal(12000),
				description: "Laptop (refund)",
				// Nov 3 06:00 in Mexico City: dated on the local calendar day
				date: TODAY_MX,
				categoryId: null,
				refundedPlanId: "plan-1",
			});
			expect(tx.installmentPlan.update.mock.calls[0][0]).toMatchObject({
				where: { id: "plan-1" },
				data: { status: "CANCELLED", cancelledAt: NOW },
			});
			expect(result.plan).toMatchObject({ status: "CANCELLED", cancelledAt: NOW });
			expect(result.refund).toEqual({
				id: "refund-1",
				accountId: "acct-1",
				type: "INCOME",
				amount: 12000,
				description: "Laptop (refund)",
				date: TODAY_MX,
				refundedPlanId: "plan-1",
				statementId: null,
				createdAt: NOW,
			});
		});

		it("falls back to now in Tokyo early in the day (the day start is still ahead)", async () => {
			// Nov 3 07:00 in Tokyo: Nov 3 00:00Z is after now
			const tokyoNow = new Date("2026-11-02T22:00:00.000Z");
			jest.spyOn(Date, "now").mockReturnValue(tokyoNow.getTime());

			await service.recordRefund("card-1", "plan-1", "profile-1", { amount: 100 }, "Asia/Tokyo");

			expect(tx.transaction.create.mock.calls[0][0].data.date).toEqual(tokyoNow);
		});

		it("falls back to now when the purchase was made earlier today", async () => {
			tx.installmentPlan.findFirst.mockResolvedValue(
				makePlan({
					transaction: { ...makePlan().transaction, date: new Date("2026-11-03T10:00:00.000Z") },
				}),
			);

			await service.recordRefund("card-1", "plan-1", "profile-1", { amount: 100 }, MX);

			expect(tx.transaction.create.mock.calls[0][0].data.date).toEqual(NOW);
		});

		it("applies the credit to the card balance once, like an INCOME into a card", async () => {
			await service.recordRefund("card-1", "plan-1", "profile-1", { amount: 1500.25 });

			expect(tx.account.update).toHaveBeenCalledTimes(1);
			expect(tx.account.update).toHaveBeenCalledWith({
				where: { id: "acct-1" },
				data: { balance: { decrement: 1500.25 } },
			});
		});

		it("keeps the plan ACTIVE on a partial refund and reports the refunded amount", async () => {
			const result = await service.recordRefund("card-1", "plan-1", "profile-1", {
				amount: 4000,
				description: "Returned the charger",
			});

			expect(tx.installmentPlan.update).not.toHaveBeenCalled();
			expect(tx.transaction.create.mock.calls[0][0].data.description).toBe("Returned the charger");
			expect(result.plan).toMatchObject({
				status: "ACTIVE",
				cancelledAt: null,
				refundedAmount: 4000,
				remainingInstallments: 9,
				remainingPrincipal: 9000,
			});
		});

		it("cancels at the second of two partial refunds that sum to the purchase", async () => {
			const first = new Date("2026-10-20T12:00:00.000Z");
			tx.installmentPlan.findFirst.mockResolvedValue(
				makePlan({ refunds: [{ amount: new Decimal(5000), date: first }] }),
			);
			const date = "2026-11-01T12:00:00.000Z";

			await service.recordRefund("card-1", "plan-1", "profile-1", { amount: 7000, date });

			expect(tx.installmentPlan.update.mock.calls[0][0].data).toEqual({
				status: "CANCELLED",
				cancelledAt: new Date(date),
			});
		});

		it("keeps a pending payoff request when a full refund cancels the plan", async () => {
			const requested = new Date("2026-11-01T00:00:00.000Z");
			tx.installmentPlan.findFirst.mockResolvedValue(makePlan({ payoffRequestedAt: requested }));

			const result = await service.recordRefund("card-1", "plan-1", "profile-1", {
				amount: 12000,
			});

			expect(tx.installmentPlan.update.mock.calls[0][0].data).not.toHaveProperty(
				"payoffRequestedAt",
			);
			expect(result.plan.status).toBe("CANCELLED");
		});

		it.each([
			["is empty", ""],
			["is null", null],
		])("falls back to the default description when the purchase description %s", async (_l, d) => {
			tx.installmentPlan.findFirst.mockResolvedValue(
				makePlan({ transaction: { ...makePlan().transaction, description: d } }),
			);

			await service.recordRefund("card-1", "plan-1", "profile-1", { amount: 100 });

			expect(tx.transaction.create.mock.calls[0][0].data.description).toBe(
				"Installment purchase (refund)",
			);
		});

		it("falls back to the purchase description when the refund description is empty", async () => {
			await service.recordRefund("card-1", "plan-1", "profile-1", { amount: 100, description: "" });

			expect(tx.transaction.create.mock.calls[0][0].data.description).toBe("Laptop (refund)");
		});

		it("cancels at the latest refund date when an earlier-dated refund completes it", async () => {
			const later = new Date("2026-11-02T12:00:00.000Z");
			tx.installmentPlan.findFirst.mockResolvedValue(
				makePlan({ refunds: [{ amount: new Decimal(5000), date: later }] }),
			);

			await service.recordRefund("card-1", "plan-1", "profile-1", {
				amount: 7000,
				date: "2026-10-20T12:00:00.000Z",
			});

			expect(tx.installmentPlan.update.mock.calls[0][0].data.cancelledAt).toEqual(later);
		});

		it("rejects refunds above the purchase amount", async () => {
			tx.installmentPlan.findFirst.mockResolvedValue(
				makePlan({ refunds: [{ amount: new Decimal(11000), date: NOW }] }),
			);

			await expect(
				service.recordRefund("card-1", "plan-1", "profile-1", { amount: 1001 }),
			).rejects.toThrow("at most $10.00 can still be refunded");
			// The refunds were summed from the read taken under the plan row lock
			expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
			expect(tx.transaction.create).not.toHaveBeenCalled();
			expect(tx.account.update).not.toHaveBeenCalled();
		});

		it.each(["COMPLETED", "CANCELLED", "PAID_OFF"])("rejects a %s plan", async (status) => {
			tx.installmentPlan.findFirst.mockResolvedValue(makePlan({ status }));

			await expect(
				service.recordRefund("card-1", "plan-1", "profile-1", { amount: 100 }),
			).rejects.toThrow("ordinary INCOME on the card through /transactions");
			expect(tx.transaction.create).not.toHaveBeenCalled();
		});

		it("throws NotFoundException for a plan of another card or profile", async () => {
			tx.installmentPlan.findFirst.mockResolvedValue(null);
			await expect(
				service.recordRefund("card-1", "plan-x", "profile-1", { amount: 100 }),
			).rejects.toThrow(NotFoundException);

			tx.creditCard.findFirst.mockResolvedValue(null);
			await expect(
				service.recordRefund("card-1", "plan-1", "profile-2", { amount: 100 }),
			).rejects.toThrow(NotFoundException);
			expect(tx.transaction.create).not.toHaveBeenCalled();
		});

		it("rejects refunds on an inactive card", async () => {
			tx.creditCard.findFirst.mockResolvedValue({ ...CARD, isActive: false });

			await expect(
				service.recordRefund("card-1", "plan-1", "profile-1", { amount: 100 }),
			).rejects.toThrow(BadRequestException);
			expect(tx.transaction.create).not.toHaveBeenCalled();
		});

		it.each([
			["in the future", "2026-11-03T12:00:00.001Z", "cannot be in the future"],
			["before the purchase", "2026-10-05T17:59:59.999Z", "before the purchase date"],
			["on the last cut", "2026-10-15T23:59:59.999Z", "after the last statement cut"],
		])("rejects a date %s", async (_label, date, message) => {
			await expect(
				service.recordRefund("card-1", "plan-1", "profile-1", { amount: 100, date }),
			).rejects.toThrow(message);
			expect(tx.transaction.create).not.toHaveBeenCalled();
		});

		it("accepts a refund dated right after the last cut", async () => {
			await service.recordRefund("card-1", "plan-1", "profile-1", {
				amount: 100,
				date: "2026-10-16T00:00:00.000Z",
			});

			expect(tx.transaction.create).toHaveBeenCalledTimes(1);
		});
	});
});

describe("CreateInstallmentPlanRefundDto validation", () => {
	const errorsOf = async (body: object) =>
		(await validate(plainToInstance(CreateInstallmentPlanRefundDto, body))).map((e) => e.property);

	it("accepts a positive amount of integer cents", async () => {
		expect(await errorsOf({ amount: 1200000 })).toEqual([]);
	});

	it("rejects a zero, negative or fractional amount of cents", async () => {
		expect(await errorsOf({ amount: 0 })).toEqual(["amount"]);
		expect(await errorsOf({ amount: -100 })).toEqual(["amount"]);
		expect(await errorsOf({ amount: 1000.5 })).toEqual(["amount"]);
	});
});
