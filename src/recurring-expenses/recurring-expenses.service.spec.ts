import { NotFoundException } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { PrismaService } from "../prisma/prisma.service";
import { ProfilesService } from "../profiles/profiles.service";
import { CreateRecurringByTypeDto, QueryRecurringByTypeDto } from "./dto/recurring-expense.dto";
import { RecurringExpensesService } from "./recurring-expenses.service";

describe("RecurringExpensesService (by-type endpoints)", () => {
	let service: RecurringExpensesService;
	let recurringExpense: Record<string, jest.Mock>;
	let account: Record<string, jest.Mock>;
	let category: Record<string, jest.Mock>;
	let transaction: Record<string, jest.Mock>;
	let profilesService: { computeEstimatedMonthlyIncome: jest.Mock };

	beforeEach(async () => {
		recurringExpense = {
			findMany: jest.fn().mockResolvedValue([]),
			count: jest.fn().mockResolvedValue(0),
			findFirst: jest.fn().mockResolvedValue(null),
			create: jest.fn().mockResolvedValue({}),
			update: jest.fn().mockResolvedValue({}),
			delete: jest.fn().mockResolvedValue({}),
		};
		account = {
			findFirst: jest.fn().mockResolvedValue({ id: "acc-1" }),
		};
		category = {
			findFirst: jest.fn().mockResolvedValue({ id: "cat-1" }),
		};
		transaction = {
			findMany: jest.fn().mockResolvedValue([]),
		};
		profilesService = { computeEstimatedMonthlyIncome: jest.fn().mockResolvedValue(null) };
		const prisma = { recurringExpense, account, category, transaction } as unknown as PrismaService;
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				RecurringExpensesService,
				{ provide: PrismaService, useValue: prisma },
				{ provide: ProfilesService, useValue: profilesService },
			],
		}).compile();
		service = module.get(RecurringExpensesService);
	});

	/** Resolves the paginated list and the amounts query (the one with `select`) separately. */
	function mockFindMany(list: unknown[], amounts: unknown[]): void {
		recurringExpense.findMany.mockImplementation((args: { select?: unknown }) =>
			Promise.resolve(args?.select ? amounts : list),
		);
	}

	describe("findAllByProfile", () => {
		it("normalizes totalEstimated to a monthly amount", async () => {
			mockFindMany(
				[],
				[
					{ amount: 100, frequency: "WEEKLY" },
					{ amount: 120000, frequency: "YEARLY" },
				],
			);
			const result = await service.findAllByProfile("p1");
			expect(result.info.totalEstimated).toBe(10433);
		});

		it("keeps the info query scoped to UNCLASSIFIED", async () => {
			await service.findAllByProfile("p1", { type: "SERVICE" });
			const amountsCall = recurringExpense.findMany.mock.calls
				.map((c) => c[0])
				.find((args) => args.select);
			expect(amountsCall.where.type).toBe("UNCLASSIFIED");
			expect(amountsCall.where.profileId).toBe("p1");
			expect(amountsCall.where.isActive).toBe(true);
			const countCalls = recurringExpense.count.mock.calls.map((c) => c[0].where.type);
			expect(countCalls).toEqual(["SERVICE", "UNCLASSIFIED"]);
		});
	});

	describe("findAllByType", () => {
		it("filters by type SERVICE in the where clause", async () => {
			await service.findAllByType("p1", "SERVICE");
			const call = recurringExpense.findMany.mock.calls[0][0];
			expect(call.where.type).toBe("SERVICE");
			expect(call.where.profileId).toBe("p1");
		});

		it("applies case-insensitive search on name", async () => {
			await service.findAllByType("p1", "SERVICE", { search: "netflix" });
			const call = recurringExpense.findMany.mock.calls[0][0];
			expect(call.where.name).toEqual({ contains: "netflix", mode: "insensitive" });
		});

		it("paginates with skip and take", async () => {
			await service.findAllByType("p1", "SERVICE", { page: 3, perPage: 5 });
			const call = recurringExpense.findMany.mock.calls[0][0];
			expect(call.skip).toBe(10);
			expect(call.take).toBe(5);
		});

		it("returns info with total (count) and totalEstimated (monthly-normalized sum)", async () => {
			mockFindMany(
				[{ id: "a" }, { id: "b" }],
				[
					{ amount: 19900, frequency: "MONTHLY" },
					{ amount: 120000, frequency: "YEARLY" },
				],
			);
			recurringExpense.count.mockResolvedValue(2);
			const result = await service.findAllByType("p1", "SERVICE");
			expect(result.info.total).toBe(2);
			expect(result.info.totalEstimated).toBe(29900);
			expect(result.total).toBe(2);
			expect(result.totalPages).toBe(1);
		});

		it("normalizes a yearly amount to a monthly totalEstimated", async () => {
			mockFindMany([], [{ amount: 120000, frequency: "YEARLY" }]);
			const result = await service.findAllByType("p1", "SUBSCRIPTION");
			expect(result.info.totalEstimated).toBe(10000);
		});

		it("normalizes a weekly amount to a monthly totalEstimated", async () => {
			mockFindMany([], [{ amount: 100, frequency: "WEEKLY" }]);
			const result = await service.findAllByType("p1", "SUBSCRIPTION");
			expect(result.info.totalEstimated).toBe(433);
		});

		it("rounds the normalized sum to whole cents", async () => {
			mockFindMany([], [{ amount: 100, frequency: "YEARLY" }]);
			const result = await service.findAllByType("p1", "SUBSCRIPTION");
			expect(result.info.totalEstimated).toBe(8);
		});

		it("returns totalEstimated 0 when nothing matches", async () => {
			const result = await service.findAllByType("p1", "SERVICE");
			expect(result.info.totalEstimated).toBe(0);
		});

		it("queries the amounts with the same filters as the list", async () => {
			await service.findAllByType("p1", "SERVICE", { search: "net" });
			const [listCall, amountsCall] = recurringExpense.findMany.mock.calls.map((c) => c[0]);
			expect(amountsCall.select).toEqual({ amount: true, frequency: true });
			expect(amountsCall.where).toEqual(listCall.where);
		});

		it("defaults isActive to true when not provided", async () => {
			await service.findAllByType("p1", "SERVICE");
			const call = recurringExpense.findMany.mock.calls[0][0];
			expect(call.where.isActive).toBe(true);
		});

		it("respects isActive false when explicitly provided", async () => {
			await service.findAllByType("p1", "SERVICE", { isActive: false });
			const call = recurringExpense.findMany.mock.calls[0][0];
			expect(call.where.isActive).toBe(false);
		});
	});

	describe("getSummary", () => {
		const profile = { id: "p1", timezone: "America/Mexico_City" };

		function expense(
			id: string,
			type: string,
			amount: number,
			frequency: string,
		): Record<string, unknown> {
			return { id, name: id, type, amount, frequency };
		}

		it("always lists the three types in order, with zeros for empty types", async () => {
			const result = await service.getSummary(profile);
			expect(result.byType).toEqual([
				{ type: "SUBSCRIPTION", count: 0, monthly: 0, annual: 0 },
				{ type: "SERVICE", count: 0, monthly: 0, annual: 0 },
				{ type: "UNCLASSIFIED", count: 0, monthly: 0, annual: 0 },
			]);
			expect(result.total).toEqual({ count: 0, monthly: 0, annual: 0 });
			expect(Object.is(result.total.monthly, -0)).toBe(false);
		});

		it("normalizes amounts to monthly and annual costs per type and in total", async () => {
			recurringExpense.findMany.mockResolvedValue([
				expense("gym", "SUBSCRIPTION", 100, "WEEKLY"),
				expense("domain", "SERVICE", 120000, "YEARLY"),
				expense("other", "UNCLASSIFIED", 100, "YEARLY"),
			]);
			const result = await service.getSummary(profile);
			expect(result.byType).toEqual([
				{ type: "SUBSCRIPTION", count: 1, monthly: 433, annual: 5200 },
				{ type: "SERVICE", count: 1, monthly: 10000, annual: 120000 },
				{ type: "UNCLASSIFIED", count: 1, monthly: 8, annual: 100 },
			]);
			expect(result.total).toEqual({ count: 3, monthly: 10441, annual: 125300 });
		});

		it("computes the total from the unrounded sums", async () => {
			recurringExpense.findMany.mockResolvedValue([
				expense("a", "SUBSCRIPTION", 100, "YEARLY"),
				expense("b", "SERVICE", 100, "YEARLY"),
			]);
			const result = await service.getSummary(profile);
			expect(result.byType[0].monthly).toBe(8);
			expect(result.byType[1].monthly).toBe(8);
			expect(result.total.monthly).toBe(17);
		});

		it("only reads active expenses of the profile", async () => {
			await service.getSummary(profile);
			const call = recurringExpense.findMany.mock.calls[0][0];
			expect(call.where).toEqual({ profileId: "p1", isActive: true });
		});

		it("returns the share of the estimated monthly income", async () => {
			profilesService.computeEstimatedMonthlyIncome.mockResolvedValue(2_000_000);
			recurringExpense.findMany.mockResolvedValue([
				expense("rent", "SERVICE", 200_000, "MONTHLY"),
				expense("internet", "SERVICE", 50_000, "BIWEEKLY"),
			]);
			const result = await service.getSummary(profile);
			expect(profilesService.computeEstimatedMonthlyIncome).toHaveBeenCalledWith("p1");
			expect(result.total.monthly).toBe(300_000);
			expect(result.estimatedMonthlyIncome).toBe(2_000_000);
			expect(result.incomeShare).toBe(0.15);
		});

		it("returns a null income share when there is no income", async () => {
			recurringExpense.findMany.mockResolvedValue([expense("a", "SERVICE", 100, "MONTHLY")]);
			const result = await service.getSummary(profile);
			expect(result.estimatedMonthlyIncome).toBeNull();
			expect(result.incomeShare).toBeNull();
		});

		it("returns a null income share when the income is 0", async () => {
			profilesService.computeEstimatedMonthlyIncome.mockResolvedValue(0);
			const result = await service.getSummary(profile);
			expect(result.estimatedMonthlyIncome).toBe(0);
			expect(result.incomeShare).toBeNull();
		});
	});

	describe("findOneByType", () => {
		it("throws NotFound when the item has wrong type", async () => {
			recurringExpense.findFirst.mockResolvedValue(null);
			await expect(service.findOneByType("id-1", "p1", "SERVICE")).rejects.toThrow(
				NotFoundException,
			);
		});

		it("returns the expense when found with correct type", async () => {
			const expense = { id: "id-1", type: "SERVICE", profileId: "p1" };
			recurringExpense.findFirst.mockResolvedValue(expense);
			const result = await service.findOneByType("id-1", "p1", "SERVICE");
			expect(result).toEqual(expense);
		});
	});

	describe("createByType", () => {
		it("forces the type to SERVICE even if dto does not have it", async () => {
			const dto = plainToInstance(CreateRecurringByTypeDto, {
				name: "Netflix",
				amount: 199,
				frequency: "MONTHLY",
				billingDays: [15],
				accountId: "acc-1",
			});
			recurringExpense.create.mockResolvedValue({ id: "new-1", type: "SERVICE" });
			await service.createByType("p1", "SERVICE", dto);
			const createCall = recurringExpense.create.mock.calls[0][0];
			expect(createCall.data.type).toBe("SERVICE");
		});
	});
});

describe("QueryRecurringByTypeDto validation", () => {
	it("rejects an invalid sortBy value", async () => {
		const instance = plainToInstance(QueryRecurringByTypeDto, { sortBy: "bogus" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "sortBy")).toBe(true);
	});

	it("rejects an invalid order value", async () => {
		const instance = plainToInstance(QueryRecurringByTypeDto, { order: "sideways" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "order")).toBe(true);
	});

	it("rejects perPage above 100", async () => {
		const instance = plainToInstance(QueryRecurringByTypeDto, { perPage: 101 });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "perPage")).toBe(true);
	});

	it("rejects page below 1", async () => {
		const instance = plainToInstance(QueryRecurringByTypeDto, { page: 0 });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "page")).toBe(true);
	});

	it("rejects a `type` field since it is not part of the DTO", async () => {
		const instance = plainToInstance(QueryRecurringByTypeDto, { type: "SERVICE" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "type")).toBe(true);
	});

	it("rejects an invalid isActive value", async () => {
		const instance = plainToInstance(QueryRecurringByTypeDto, { isActive: "maybe" });
		const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
		expect(errors.some((e) => e.property === "isActive")).toBe(true);
	});
});
