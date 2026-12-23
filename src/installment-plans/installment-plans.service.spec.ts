import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { InstallmentPlansService } from "./installment-plans.service";

const Decimal = Prisma.Decimal;

const CARD = { accountId: "acct-1", isActive: true };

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
					amortization: "FRENCH",
					status: "ACTIVE",
					totalMonths: 12,
					billedInstallments: 3,
					remainingInstallments: 9,
					monthlyAmount: 1000,
					interestRate: null,
					remainingPrincipal: 9000,
					payoffRequestedAt: null,
				},
			]);
		});

		it("returns the French schedule balance as the remaining principal of FRENCH MSCI", async () => {
			tx.installmentPlan.findMany.mockResolvedValue([
				makePlan({
					type: "MSCI",
					totalMonths: 6,
					currentMonth: 1,
					monthlyAmount: new Decimal("2142.31"),
					interestRate: new Decimal("0.24"),
				}),
			]);

			const [plan] = await service.findActive("card-1", "profile-1");

			// 12,000 − (2,142.31 − 240.00 interest of installment 1)
			expect(plan.remainingPrincipal).toBe(10097.69);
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
});
