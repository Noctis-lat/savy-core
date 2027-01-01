import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import {
	addLocalDays,
	type LocalDate,
	resolveTimeZone,
	toLocalDate,
	toUtcDayStart,
	utcCalendarDay,
	zonedInstant,
} from "../common/utils/timezone.util";
import type { AccountType, Prisma, RecurringExpenseFrequency } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export type RecurringExpenseWithProfile = Prisma.RecurringExpenseGetPayload<{
	include: {
		profile: { select: { timezone: true } };
		account: { select: { type: true } };
	};
}>;

/** A calendar date in `YYYY-MM-DD` form, independent of any timezone. */
export type CalendarDate = string;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Local hour used for generated transaction instants (noon keeps the calendar day stable). */
const BILLING_LOCAL_HOUR = 12;

/** Account types where a positive balance means debt you owe. */
const LIABILITY_TYPES: AccountType[] = ["CREDIT", "LOAN"];

/**
 * Generates EXPENSE transactions from active recurring expenses.
 *
 * Cursor semantics: `lastGeneratedAt` is a real instant meaning "every billing day whose local
 * calendar date is on or before the local date of this instant has been processed". When it
 * is null, processing starts at the local calendar date of `createdAt` (inclusive). The
 * cursor only ever moves forward, so expenses deleted by the user are never recreated.
 *
 * Balance direction: for asset accounts (DEBIT/CASH) an EXPENSE decrements the balance;
 * for liability accounts (CREDIT/LOAN) an EXPENSE increments the balance (more debt).
 */
@Injectable()
export class RecurringExpenseGenerationService {
	private readonly logger = new Logger(RecurringExpenseGenerationService.name);

	constructor(private readonly prisma: PrismaService) {}

	@Cron(CronExpression.EVERY_HOUR)
	async handleCron(): Promise<void> {
		await this.generatePendingExpenses();
	}

	/** Processes every active recurring expense, optionally restricted to one profile. */
	async generatePendingExpenses(profileId?: string, now: Date = new Date()): Promise<number> {
		const expenses = await this.prisma.recurringExpense.findMany({
			where: { isActive: true, ...(profileId ? { profileId } : {}) },
			include: {
				profile: { select: { timezone: true } },
				account: { select: { type: true } },
			},
		});

		let totalTransactions = 0;
		for (const expense of expenses) {
			try {
				totalTransactions += await this.generateForExpense(expense, now);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				this.logger.error(`Failed to generate expense for source ${expense.id}: ${message}`);
			}
		}

		this.logger.log(
			`Recurring expense generation complete: ${expenses.length} sources processed, ${totalTransactions} transactions created`,
		);
		return totalTransactions;
	}

	/** Convenience entry point to generate pending expenses for a single profile. */
	async generateForProfile(profileId: string, now: Date = new Date()): Promise<number> {
		return this.generatePendingExpenses(profileId, now);
	}

	async generateForExpense(
		expense: RecurringExpenseWithProfile,
		now: Date = new Date(),
	): Promise<number> {
		const timezone = this.resolveTimezone(expense.profile.timezone);
		const today = this.toCalendarDate(toLocalDate(now, timezone));

		const from = this.toCalendarDate(
			expense.lastGeneratedAt
				? addLocalDays(toLocalDate(expense.lastGeneratedAt, timezone), 1)
				: toLocalDate(expense.createdAt, timezone),
		);

		if (from > today) {
			return 0;
		}

		const createdAtMonth = toLocalDate(expense.createdAt, timezone).month;

		const billingDays = this.calculateBillingDays(
			expense.frequency,
			expense.billingDays,
			from,
			today,
			createdAtMonth,
		);

		let created = 0;
		let cursor = now;
		for (const billingDay of billingDays) {
			const date = zonedInstant(this.fromCalendarDate(billingDay), timezone, BILLING_LOCAL_HOUR);
			if (date > cursor) cursor = date;

			const existing = await this.prisma.transaction.findFirst({
				where: { recurringExpenseId: expense.id, date },
				select: { id: true },
			});

			const cursorUpdate = this.prisma.recurringExpense.update({
				where: { id: expense.id },
				data: { lastGeneratedAt: date },
			});

			if (existing) {
				await cursorUpdate;
				continue;
			}

			const isLiability = LIABILITY_TYPES.includes(expense.account.type);
			const balanceOp = isLiability ? "increment" : "decrement";

			await this.prisma.$transaction([
				this.prisma.transaction.create({
					data: {
						accountId: expense.accountId,
						type: "EXPENSE",
						amount: expense.amount,
						categoryId: expense.categoryId ?? null,
						recurringExpenseId: expense.id,
						date,
						description: expense.name,
					},
				}),
				this.prisma.account.update({
					where: { id: expense.accountId },
					data: { balance: { [balanceOp]: expense.amount } },
				}),
				cursorUpdate,
			]);
			created++;
		}

		// Mark today as fully processed so the next run starts tomorrow without rescanning.
		await this.prisma.recurringExpense.update({
			where: { id: expense.id },
			data: { lastGeneratedAt: cursor },
		});

		return created;
	}

	/**
	 * Returns the billing days between `from` and `to` (both inclusive, `YYYY-MM-DD`).
	 * WEEKLY uses weekday 1-7 (1 = Monday); BIWEEKLY/MONTHLY use days of month, where a day
	 * beyond the month length is clamped to the month's last day.
	 * YEARLY uses the month from `createdAt` + the day from `billingDays[0]`.
	 */
	calculateBillingDays(
		frequency: RecurringExpenseFrequency,
		billingDays: number[],
		from: CalendarDate,
		to: CalendarDate,
		createdAtMonth: number,
	): CalendarDate[] {
		const matches = this.buildMatcher(frequency, billingDays, createdAtMonth);
		if (!matches) return [];

		const result: CalendarDate[] = [];
		const end = this.toUtcMs(to);
		for (let cursor = this.toUtcMs(from); cursor <= end; cursor += DAY_MS) {
			const day = new Date(cursor);
			if (matches(day)) {
				result.push(this.formatUtcDate(day));
			}
		}
		return result;
	}

	private buildMatcher(
		frequency: RecurringExpenseFrequency,
		billingDays: number[],
		createdAtMonth: number,
	): ((day: Date) => boolean) | null {
		switch (frequency) {
			case "WEEKLY": {
				const weekday = billingDays[0];
				if (!weekday || weekday < 1 || weekday > 7) return null;
				return (day) => (day.getUTCDay() === 0 ? 7 : day.getUTCDay()) === weekday;
			}
			case "BIWEEKLY": {
				if (billingDays.length < 2) return null;
				const days = billingDays.slice(0, 2);
				return (day) => days.some((d) => this.matchesDayOfMonth(day, d));
			}
			case "MONTHLY": {
				const target = billingDays[0];
				if (!target) return null;
				return (day) => this.matchesDayOfMonth(day, target);
			}
			case "YEARLY": {
				const targetDay = billingDays[0];
				if (!targetDay || targetDay < 1 || targetDay > 31) return null;
				if (createdAtMonth < 1 || createdAtMonth > 12) return null;
				return (day) =>
					day.getUTCMonth() + 1 === createdAtMonth && this.matchesDayOfMonth(day, targetDay);
			}
			default:
				return null;
		}
	}

	private matchesDayOfMonth(day: Date, target: number): boolean {
		if (target < 1 || target > 31) return false;
		const lastDom = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate();
		return day.getUTCDate() === Math.min(target, lastDom);
	}

	/** Profile timezone, or DEFAULT_TIMEZONE (with a warning) when the stored one is invalid. */
	private resolveTimezone(timezone: string | null | undefined): string {
		const resolved = resolveTimeZone(timezone);
		if (timezone && resolved !== timezone) {
			this.logger.warn(`Invalid timezone "${timezone}", falling back to ${resolved}`);
		}
		return resolved;
	}

	private toCalendarDate(date: LocalDate): CalendarDate {
		return this.formatUtcDate(toUtcDayStart(date));
	}

	private fromCalendarDate(date: CalendarDate): LocalDate {
		return utcCalendarDay(new Date(this.toUtcMs(date)));
	}

	private toUtcMs(date: CalendarDate): number {
		return Date.parse(`${date}T00:00:00Z`);
	}

	private formatUtcDate(date: Date): CalendarDate {
		return date.toISOString().slice(0, 10);
	}
}
