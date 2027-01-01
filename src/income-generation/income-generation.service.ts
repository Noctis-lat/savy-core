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
import type { IncomeFrequency, Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export type IncomeSourceWithProfile = Prisma.IncomeSourceGetPayload<{
	include: { profile: { select: { timezone: true } } };
}>;

/** A calendar date in `YYYY-MM-DD` form, independent of any timezone. */
export type CalendarDate = string;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Local hour used for generated transaction instants (noon keeps the calendar day stable). */
const PAYDAY_LOCAL_HOUR = 12;

/**
 * Generates INCOME transactions from active income sources.
 *
 * Cursor semantics: `lastGeneratedAt` is a real instant meaning "every payday whose local
 * calendar date is on or before the local date of this instant has been processed". When it
 * is null, processing starts at the local calendar date of `createdAt` (inclusive). The
 * cursor only ever moves forward, so incomes deleted by the user are never recreated.
 */
@Injectable()
export class IncomeGenerationService {
	private readonly logger = new Logger(IncomeGenerationService.name);

	constructor(private readonly prisma: PrismaService) {}

	@Cron(CronExpression.EVERY_HOUR)
	async handleCron(): Promise<void> {
		await this.generatePendingIncomes();
	}

	/** Processes every active income source, optionally restricted to one profile. */
	async generatePendingIncomes(profileId?: string, now: Date = new Date()): Promise<number> {
		const sources = await this.prisma.incomeSource.findMany({
			where: { isActive: true, ...(profileId ? { profileId } : {}) },
			include: { profile: { select: { timezone: true } } },
		});

		let totalTransactions = 0;
		for (const source of sources) {
			try {
				totalTransactions += await this.generateForSource(source, now);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				this.logger.error(`Failed to generate income for source ${source.id}: ${message}`);
			}
		}

		this.logger.log(
			`Income generation complete: ${sources.length} sources processed, ${totalTransactions} transactions created`,
		);
		return totalTransactions;
	}

	/** Convenience entry point to generate pending incomes for a single profile. */
	async generateForProfile(profileId: string, now: Date = new Date()): Promise<number> {
		return this.generatePendingIncomes(profileId, now);
	}

	async generateForSource(
		source: IncomeSourceWithProfile,
		now: Date = new Date(),
	): Promise<number> {
		const timezone = this.resolveTimezone(source.profile.timezone);
		const today = this.toCalendarDate(toLocalDate(now, timezone));

		const from = this.toCalendarDate(
			source.lastGeneratedAt
				? addLocalDays(toLocalDate(source.lastGeneratedAt, timezone), 1)
				: toLocalDate(source.createdAt, timezone),
		);

		if (from > today) {
			return 0;
		}

		const paydays = this.calculatePaydays(source.frequency, source.paydays, from, today);

		let created = 0;
		let cursor = now;
		for (const payday of paydays) {
			const date = zonedInstant(this.fromCalendarDate(payday), timezone, PAYDAY_LOCAL_HOUR);
			if (date > cursor) cursor = date;

			const existing = await this.prisma.transaction.findFirst({
				where: { incomeSourceId: source.id, date },
				select: { id: true },
			});

			const cursorUpdate = this.prisma.incomeSource.update({
				where: { id: source.id },
				data: { lastGeneratedAt: date },
			});

			if (existing) {
				await cursorUpdate;
				continue;
			}

			await this.prisma.$transaction([
				this.prisma.transaction.create({
					data: {
						accountId: source.destinationAccountId,
						type: "INCOME",
						amount: source.amount,
						categoryId: source.categoryId ?? null,
						incomeSourceId: source.id,
						date,
						description: source.name,
					},
				}),
				this.prisma.account.update({
					where: { id: source.destinationAccountId },
					data: { balance: { increment: source.amount } },
				}),
				cursorUpdate,
			]);
			created++;
		}

		// Mark today as fully processed so the next run starts tomorrow without rescanning.
		// `cursor` is never earlier than the last payday instant written above.
		await this.prisma.incomeSource.update({
			where: { id: source.id },
			data: { lastGeneratedAt: cursor },
		});

		return created;
	}

	/**
	 * Returns the paydays between `from` and `to` (both inclusive, `YYYY-MM-DD`).
	 * WEEKLY uses weekday 1-7 (1 = Monday); BIWEEKLY/MONTHLY use days of month, where a day
	 * beyond the month length is clamped to the month's last day.
	 */
	calculatePaydays(
		frequency: IncomeFrequency,
		paydays: number[],
		from: CalendarDate,
		to: CalendarDate,
	): CalendarDate[] {
		const matches = this.buildMatcher(frequency, paydays);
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
		frequency: IncomeFrequency,
		paydays: number[],
	): ((day: Date) => boolean) | null {
		switch (frequency) {
			case "WEEKLY": {
				const weekday = paydays[0];
				if (!weekday || weekday < 1 || weekday > 7) return null;
				return (day) => (day.getUTCDay() === 0 ? 7 : day.getUTCDay()) === weekday;
			}
			case "BIWEEKLY": {
				if (paydays.length < 2) return null;
				const days = paydays.slice(0, 2);
				return (day) => days.some((d) => this.matchesDayOfMonth(day, d));
			}
			case "MONTHLY": {
				const target = paydays[0];
				if (!target) return null;
				return (day) => this.matchesDayOfMonth(day, target);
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
