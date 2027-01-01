import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { toAnnualAmount, toMonthlyAmount } from "../common/utils/frequency.util";
import { roundMoney } from "../common/utils/money.util";
import {
	Prisma,
	type RecurringExpense,
	type RecurringExpenseFrequency,
	type RecurringExpenseType,
} from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { ProfilesService } from "../profiles/profiles.service";
import type {
	CreateRecurringByTypeDto,
	CreateRecurringExpenseDto,
	UpdateRecurringByTypeDto,
	UpdateRecurringExpenseDto,
} from "./dto/recurring-expense.dto";

/** Order in which the summary lists the recurring expense types. */
const SUMMARY_TYPES: RecurringExpenseType[] = ["SUBSCRIPTION", "SERVICE", "UNCLASSIFIED"];

export interface RecurringExpensesSummaryType {
	type: RecurringExpenseType;
	count: number;
	monthly: number;
	annual: number;
}

export interface RecurringExpensesSummaryTotal {
	count: number;
	monthly: number;
	annual: number;
}

export interface RecurringExpensePriceChange {
	recurringExpenseId: string;
	name: string;
	type: RecurringExpenseType;
	previousAmount: number;
	newAmount: number;
	changedOn: string;
	percentChange: number;
	direction: "UP" | "DOWN";
}

export interface RecurringExpensesSummary {
	byType: RecurringExpensesSummaryType[];
	total: RecurringExpensesSummaryTotal;
	estimatedMonthlyIncome: number | null;
	incomeShare: number | null;
	priceChanges: RecurringExpensePriceChange[];
}

const BILLING_DAY_RULES: Record<
	RecurringExpenseFrequency,
	{ count: number; max: number; label: string }
> = {
	WEEKLY: { count: 1, max: 7, label: "weekday (1-7)" },
	BIWEEKLY: { count: 2, max: 31, label: "days of month (1-31)" },
	MONTHLY: { count: 1, max: 31, label: "day of month (1-31)" },
	YEARLY: { count: 1, max: 31, label: "day of month (1-31)" },
};

/** Rounds an unrounded money sum to whole cents as a number, never `-0`. */
function toCents(value: number): number {
	return roundMoney(value).toNumber() || 0;
}

@Injectable()
export class RecurringExpensesService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly profilesService: ProfilesService,
	) {}

	/**
	 * Monthly and annual cost of the active recurring expenses, per type and in total,
	 * with the share of the estimated monthly income they take.
	 */
	async getSummary(
		profile: { id: string; timezone?: string | null },
		_now: Date = new Date(),
	): Promise<RecurringExpensesSummary> {
		const [expenses, estimatedMonthlyIncome] = await Promise.all([
			this.prisma.recurringExpense.findMany({
				where: { profileId: profile.id, isActive: true },
				select: { id: true, name: true, type: true, amount: true, frequency: true },
			}),
			this.profilesService.computeEstimatedMonthlyIncome(profile.id),
		]);

		const sums = new Map<RecurringExpenseType, { count: number; monthly: number; annual: number }>(
			SUMMARY_TYPES.map((type) => [type, { count: 0, monthly: 0, annual: 0 }]),
		);
		const totalSum = { count: 0, monthly: 0, annual: 0 };
		for (const expense of expenses) {
			const amount = Number(expense.amount);
			const monthly = toMonthlyAmount(amount, expense.frequency);
			const annual = toAnnualAmount(amount, expense.frequency);
			const sum = sums.get(expense.type);
			if (sum) {
				sum.count += 1;
				sum.monthly += monthly;
				sum.annual += annual;
			}
			totalSum.count += 1;
			totalSum.monthly += monthly;
			totalSum.annual += annual;
		}

		const byType = SUMMARY_TYPES.map((type) => {
			const sum = sums.get(type) ?? { count: 0, monthly: 0, annual: 0 };
			return {
				type,
				count: sum.count,
				monthly: toCents(sum.monthly),
				annual: toCents(sum.annual),
			};
		});
		const total = {
			count: totalSum.count,
			monthly: toCents(totalSum.monthly),
			annual: toCents(totalSum.annual),
		};

		const incomeShare =
			estimatedMonthlyIncome === null || estimatedMonthlyIncome === 0
				? null
				: new Prisma.Decimal(total.monthly)
						.div(estimatedMonthlyIncome)
						.toDecimalPlaces(4)
						.toNumber() || 0;

		return { byType, total, estimatedMonthlyIncome, incomeShare, priceChanges: [] };
	}

	async findAllByProfile(
		profileId: string,
		filters?: {
			type?: RecurringExpenseType;
			isActive?: boolean;
			sortBy?: "name" | "amount" | "createdAt";
			order?: "asc" | "desc";
			search?: string;
			page?: number;
			perPage?: number;
		},
	): Promise<{
		data: RecurringExpense[];
		info: { total: number; totalEstimated: number };
		page: number;
		perPage: number;
		total: number;
		totalPages: number;
	}> {
		const sortBy = filters?.sortBy ?? "createdAt";
		const order = filters?.order ?? "desc";
		const isActive = filters?.isActive === undefined ? true : filters.isActive;
		const page = filters?.page ?? 1;
		const perPage = filters?.perPage ?? 10;

		const where: Prisma.RecurringExpenseWhereInput = {
			profileId,
			isActive,
			...(filters?.type ? { type: filters.type } : {}),
			...(filters?.search ? { name: { contains: filters.search, mode: "insensitive" } } : {}),
		};

		// info is scoped to UNCLASSIFIED only, so /recurring-expenses does not
		// duplicate the totals already exposed by /services and /subscriptions.
		const infoWhere: Prisma.RecurringExpenseWhereInput = {
			profileId,
			isActive,
			type: "UNCLASSIFIED",
			...(filters?.search ? { name: { contains: filters.search, mode: "insensitive" } } : {}),
		};

		const [data, total, infoTotal, infoAmounts] = await Promise.all([
			this.prisma.recurringExpense.findMany({
				where,
				orderBy: { [sortBy]: order },
				skip: (page - 1) * perPage,
				take: perPage,
			}),
			this.prisma.recurringExpense.count({ where }),
			this.prisma.recurringExpense.count({ where: infoWhere }),
			this.prisma.recurringExpense.findMany({
				where: infoWhere,
				select: { amount: true, frequency: true },
			}),
		]);

		return {
			data,
			info: {
				total: infoTotal,
				totalEstimated: this.sumMonthlyEstimate(infoAmounts),
			},
			page,
			perPage,
			total,
			totalPages: Math.ceil(total / perPage) || 1,
		};
	}

	async findOne(id: string, profileId: string): Promise<RecurringExpense> {
		const expense = await this.prisma.recurringExpense.findFirst({
			where: { id, profileId },
		});
		if (!expense) {
			throw new NotFoundException("Recurring expense not found");
		}
		return expense;
	}

	async create(profileId: string, dto: CreateRecurringExpenseDto): Promise<RecurringExpense> {
		const billingErrors = this.validateBillingDays(dto.frequency, dto.billingDays);
		if (billingErrors.length > 0) {
			throw new BadRequestException(billingErrors);
		}

		await this.validateAccountOwnership(dto.accountId, profileId);

		if (dto.categoryId) {
			await this.validateCategoryOwnership(dto.categoryId, profileId);
		}

		return this.prisma.recurringExpense.create({
			data: {
				profileId,
				name: dto.name,
				amount: dto.amount,
				frequency: dto.frequency,
				billingDays: dto.billingDays,
				type: dto.type ?? "UNCLASSIFIED",
				accountId: dto.accountId,
				categoryId: dto.categoryId ?? null,
				url: dto.url ?? null,
				color: dto.color ?? null,
				icon: dto.icon ?? null,
			},
		});
	}

	async update(
		id: string,
		profileId: string,
		dto: UpdateRecurringExpenseDto,
	): Promise<RecurringExpense> {
		const existing = await this.findOne(id, profileId);

		const frequency = dto.frequency ?? existing.frequency;
		const billingDays = dto.billingDays ?? existing.billingDays;

		const billingErrors = this.validateBillingDays(frequency, billingDays);
		if (billingErrors.length > 0) {
			throw new BadRequestException(billingErrors);
		}

		if (dto.accountId) {
			await this.validateAccountOwnership(dto.accountId, profileId);
		}

		if (dto.categoryId) {
			await this.validateCategoryOwnership(dto.categoryId, profileId);
		}

		return this.prisma.recurringExpense.update({
			where: { id },
			data: dto,
		});
	}

	async cancel(id: string, profileId: string): Promise<void> {
		await this.findOne(id, profileId);
		await this.prisma.recurringExpense.update({
			where: { id },
			data: { isActive: false },
		});
	}

	async activate(id: string, profileId: string): Promise<RecurringExpense> {
		await this.findOne(id, profileId);
		return this.prisma.recurringExpense.update({
			where: { id },
			data: { isActive: true },
		});
	}

	async deletePermanent(id: string, profileId: string): Promise<void> {
		await this.findOne(id, profileId);
		await this.prisma.recurringExpense.delete({
			where: { id },
		});
	}

	/**
	 * Monthly-normalized sum of recurring amounts (weekly x4.33, biweekly x2, monthly x1,
	 * yearly /12), rounded to whole cents once over the unrounded sum.
	 */
	private sumMonthlyEstimate(
		items: { amount: Prisma.Decimal; frequency: RecurringExpenseFrequency }[],
	): number {
		const monthly = items.reduce(
			(acc, item) => acc + toMonthlyAmount(Number(item.amount), item.frequency),
			0,
		);
		return toCents(monthly);
	}

	private validateBillingDays(
		frequency: RecurringExpenseFrequency,
		billingDays: number[],
	): string[] {
		const errors: string[] = [];
		const rule = BILLING_DAY_RULES[frequency];

		if (billingDays.length !== rule.count) {
			errors.push(
				`billingDays must contain exactly ${rule.count} value(s) for ${frequency} frequency, got ${billingDays.length}`,
			);
		}

		for (const d of billingDays) {
			if (d < 1 || d > rule.max) {
				errors.push(`billing day ${d} is out of range (1-${rule.max}) for ${frequency} frequency`);
			}
		}

		return errors;
	}

	private async validateAccountOwnership(accountId: string, profileId: string): Promise<void> {
		const account = await this.prisma.account.findFirst({
			where: { id: accountId, profileId },
			select: { id: true },
		});
		if (!account) {
			throw new NotFoundException("Account not found or does not belong to the user");
		}
	}

	private async validateCategoryOwnership(categoryId: string, profileId: string): Promise<void> {
		const category = await this.prisma.category.findFirst({
			where: { id: categoryId, profileId },
			select: { id: true },
		});
		if (!category) {
			throw new NotFoundException("Category not found or does not belong to the user");
		}
	}

	async findAllByType(
		profileId: string,
		type: RecurringExpenseType,
		filters?: {
			isActive?: boolean;
			sortBy?: "name" | "amount" | "createdAt";
			order?: "asc" | "desc";
			search?: string;
			page?: number;
			perPage?: number;
		},
	): Promise<{
		data: RecurringExpense[];
		info: { total: number; totalEstimated: number };
		page: number;
		perPage: number;
		total: number;
		totalPages: number;
	}> {
		const isActive = filters?.isActive === undefined ? true : filters.isActive;
		const sortBy = filters?.sortBy ?? "createdAt";
		const order = filters?.order ?? "desc";
		const page = filters?.page ?? 1;
		const perPage = filters?.perPage ?? 10;

		const where: Prisma.RecurringExpenseWhereInput = {
			profileId,
			type,
			isActive,
			...(filters?.search ? { name: { contains: filters.search, mode: "insensitive" } } : {}),
		};

		const [data, total, amounts] = await Promise.all([
			this.prisma.recurringExpense.findMany({
				where,
				orderBy: { [sortBy]: order },
				skip: (page - 1) * perPage,
				take: perPage,
			}),
			this.prisma.recurringExpense.count({ where }),
			this.prisma.recurringExpense.findMany({
				where,
				select: { amount: true, frequency: true },
			}),
		]);

		return {
			data,
			info: {
				total,
				totalEstimated: this.sumMonthlyEstimate(amounts),
			},
			page,
			perPage,
			total,
			totalPages: Math.ceil(total / perPage) || 1,
		};
	}

	async findOneByType(
		id: string,
		profileId: string,
		type: RecurringExpenseType,
	): Promise<RecurringExpense> {
		const expense = await this.prisma.recurringExpense.findFirst({
			where: { id, profileId, type },
		});
		if (!expense) {
			throw new NotFoundException("Recurring expense not found");
		}
		return expense;
	}

	async createByType(
		profileId: string,
		type: RecurringExpenseType,
		dto: CreateRecurringByTypeDto,
	): Promise<RecurringExpense> {
		const billingErrors = this.validateBillingDays(dto.frequency, dto.billingDays);
		if (billingErrors.length > 0) {
			throw new BadRequestException(billingErrors);
		}
		await this.validateAccountOwnership(dto.accountId, profileId);
		if (dto.categoryId) {
			await this.validateCategoryOwnership(dto.categoryId, profileId);
		}
		return this.prisma.recurringExpense.create({
			data: {
				profileId,
				name: dto.name,
				amount: dto.amount,
				frequency: dto.frequency,
				billingDays: dto.billingDays,
				type,
				accountId: dto.accountId,
				categoryId: dto.categoryId ?? null,
				url: dto.url ?? null,
				color: dto.color ?? null,
				icon: dto.icon ?? null,
			},
		});
	}

	async updateByType(
		id: string,
		profileId: string,
		type: RecurringExpenseType,
		dto: UpdateRecurringByTypeDto,
	): Promise<RecurringExpense> {
		const existing = await this.findOneByType(id, profileId, type);

		const frequency = dto.frequency ?? existing.frequency;
		const billingDays = dto.billingDays ?? existing.billingDays;
		const billingErrors = this.validateBillingDays(frequency, billingDays);
		if (billingErrors.length > 0) {
			throw new BadRequestException(billingErrors);
		}

		if (dto.accountId) {
			await this.validateAccountOwnership(dto.accountId, profileId);
		}
		if (dto.categoryId) {
			await this.validateCategoryOwnership(dto.categoryId, profileId);
		}

		return this.prisma.recurringExpense.update({
			where: { id },
			data: dto,
		});
	}

	async cancelByType(id: string, profileId: string, type: RecurringExpenseType): Promise<void> {
		await this.findOneByType(id, profileId, type);
		await this.prisma.recurringExpense.update({
			where: { id },
			data: { isActive: false },
		});
	}

	async activateByType(
		id: string,
		profileId: string,
		type: RecurringExpenseType,
	): Promise<RecurringExpense> {
		await this.findOneByType(id, profileId, type);
		return this.prisma.recurringExpense.update({
			where: { id },
			data: { isActive: true },
		});
	}

	async deletePermanentByType(
		id: string,
		profileId: string,
		type: RecurringExpenseType,
	): Promise<void> {
		await this.findOneByType(id, profileId, type);
		await this.prisma.recurringExpense.delete({ where: { id } });
	}
}
