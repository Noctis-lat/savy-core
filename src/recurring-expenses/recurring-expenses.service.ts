import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { toAnnualAmount, toMonthlyAmount } from "../common/utils/frequency.util";
import { roundMoney } from "../common/utils/money.util";
import {
	addLocalDays,
	compareLocalDates,
	type LocalDate,
	localToday,
	resolveTimeZone,
	utcCalendarDay,
} from "../common/utils/timezone.util";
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

/** How far back (in days) a price change is still reported by the summary. */
export const PRICE_CHANGE_LOOKBACK_DAYS = 90;

/** Most recent charges of each recurring expense inspected to detect a price change. */
export const PRICE_CHANGE_SAMPLE_SIZE = 6;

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

/** `yyyy-MM-dd` of a calendar date. */
function formatLocalDate(date: LocalDate): string {
	const month = String(date.month).padStart(2, "0");
	const day = String(date.day).padStart(2, "0");
	return `${date.year}-${month}-${day}`;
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
		now: Date = new Date(),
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

		const priceChanges = await this.detectPriceChanges(expenses, profile.timezone, now);

		return { byType, total, estimatedMonthlyIncome, incomeShare, priceChanges };
	}

	/**
	 * Most recent price change of each expense, read from its generated EXPENSE charges:
	 * the newest consecutive pair of charges (among the last PRICE_CHANGE_SAMPLE_SIZE)
	 * with different amounts. Only changes within PRICE_CHANGE_LOOKBACK_DAYS of the
	 * profile's local today are reported, newest first.
	 */
	private async detectPriceChanges(
		expenses: { id: string; name: string; type: RecurringExpenseType }[],
		timezone: string | null | undefined,
		now: Date,
	): Promise<RecurringExpensePriceChange[]> {
		if (expenses.length === 0) return [];

		const charges = await this.prisma.transaction.findMany({
			where: { recurringExpenseId: { in: expenses.map((e) => e.id) }, type: "EXPENSE" },
			select: { recurringExpenseId: true, amount: true, date: true },
			orderBy: { date: "desc" },
		});

		const samples = new Map<string, { amount: Prisma.Decimal; date: Date }[]>();
		for (const charge of charges) {
			if (!charge.recurringExpenseId) continue;
			const sample = samples.get(charge.recurringExpenseId) ?? [];
			if (sample.length < PRICE_CHANGE_SAMPLE_SIZE) {
				sample.push({ amount: new Prisma.Decimal(charge.amount), date: charge.date });
				samples.set(charge.recurringExpenseId, sample);
			}
		}

		const cutoff = addLocalDays(
			localToday(resolveTimeZone(timezone), now),
			-PRICE_CHANGE_LOOKBACK_DAYS,
		);
		const changes: { day: LocalDate; change: RecurringExpensePriceChange }[] = [];
		for (const expense of expenses) {
			const sample = samples.get(expense.id) ?? [];
			for (let i = 0; i < sample.length - 1; i++) {
				const current = sample[i];
				const previous = sample[i + 1];
				if (current.amount.equals(previous.amount)) continue;

				const day = utcCalendarDay(current.date);
				if (compareLocalDates(day, cutoff) >= 0 && !previous.amount.isZero()) {
					changes.push({
						day,
						change: {
							recurringExpenseId: expense.id,
							name: expense.name,
							type: expense.type,
							previousAmount: previous.amount.toNumber(),
							newAmount: current.amount.toNumber(),
							changedOn: formatLocalDate(day),
							percentChange:
								current.amount
									.minus(previous.amount)
									.div(previous.amount)
									.times(100)
									.toDecimalPlaces(1)
									.toNumber() || 0,
							direction: current.amount.greaterThan(previous.amount) ? "UP" : "DOWN",
						},
					});
				}
				break;
			}
		}

		return changes.sort((a, b) => compareLocalDates(b.day, a.day)).map(({ change }) => change);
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
