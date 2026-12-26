import { Injectable, Logger } from "@nestjs/common";
import { resolveTimeZone } from "../common/utils/timezone.util";
import type { CardStatement } from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { TransactionsService } from "../transactions/transactions.service";
import { splitInstallment } from "./installment-billing.util";
import type {
	CreditCardForGeneration,
	PeriodPlan,
	PreviousStatement,
} from "./statement-generation.service";
import { StatementGenerationService } from "./statement-generation.service";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

const DIFF_FIELDS = [
	"balance",
	"interestAmount",
	"noInterestPayment",
	"minPayment",
	"paidAmount",
	"isPaid",
	"remainingBalance",
	"paymentDueDate",
] as const;
type DiffField = (typeof DIFF_FIELDS)[number];
type FieldValue = string | boolean | null;

/** One hour: tolerance when checking that a statement starts right after the previous cut. */
const CONSECUTIVE_PERIOD_TOLERANCE_MS = 60 * 60 * 1000;

/** Interactive transaction limits: a card with years of statements does many queries. */
const CARD_TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 120_000 };

export interface StatementDiff {
	statementId: string;
	periodEnd: Date;
	changes: Partial<Record<DiffField, { old: FieldValue; new: FieldValue }>>;
}

export interface CardBackfillResult {
	cardId: string;
	statements: number;
	changed: StatementDiff[];
	interestDelta: Decimal;
}

export interface BackfillOptions {
	apply: boolean;
	profileId?: string;
	cardId?: string;
}

export interface BackfillSummary {
	applied: boolean;
	cards: CardBackfillResult[];
	statementsChanged: number;
	interestDelta: Decimal;
	failures: Array<{ cardId: string; error: string }>;
}

/** Thrown inside the card transaction on dry runs so every write is rolled back. */
class DryRunRollback extends Error {}

type RawValue = Decimal | Date | boolean | null;

function fieldValue(value: RawValue): FieldValue {
	if (value === null || typeof value === "boolean") return value;
	if (value instanceof Date) return value.toISOString();
	return new Decimal(value).toString();
}

/** Money compares numerically (Decimal.eq), dates by instant, the rest strictly. */
function sameValue(a: RawValue, b: RawValue): boolean {
	if (a === null || b === null || typeof a === "boolean" || typeof b === "boolean") {
		return a === b;
	}
	if (a instanceof Date || b instanceof Date) {
		return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
	}
	return new Decimal(a).eq(b);
}

/**
 * A CANCELLED plan whose cancellation took effect on or before `cut`. Plans cancelled
 * before cancelledAt existed have none and keep the previous rule (always kept).
 */
function cancelledBy(plan: { status: string; cancelledAt: Date | null }, cut: Date): boolean {
	return plan.status === "CANCELLED" && (!plan.cancelledAt || plan.cancelledAt <= cut);
}

/**
 * Recomputes already generated CardStatements with the current generation math
 * (interest in balance/PNGI, on-time interest trigger, ADB without financed
 * principal, Banxico minimum payment) and re-applies card payments with the stored
 * breakdown. Statements are updated in place, never deleted. Idempotent: a second
 * run over the same data changes nothing.
 *
 * Imported statements and statements with adopted bank figures (see
 * StatementReconciliationModule) are not recomputed and act as the previous statement
 * with their stored figures. A reconciliation that is not adopted does not freeze the
 * statement: it is recomputed normally and the reconciliation keeps the computed
 * snapshot taken when the bank figures were recorded.
 */
@Injectable()
export class StatementBackfillService {
	private readonly logger = new Logger(StatementBackfillService.name);

	constructor(
		private readonly prisma: PrismaService,
		private readonly generation: StatementGenerationService,
		private readonly transactions: TransactionsService,
	) {}

	async run(options: BackfillOptions): Promise<BackfillSummary> {
		const cards = await this.prisma.creditCard.findMany({
			where: {
				isActive: true,
				...(options.cardId ? { id: options.cardId } : {}),
				...(options.profileId ? { account: { profileId: options.profileId } } : {}),
			},
			orderBy: { createdAt: "asc" },
			include: { account: { select: { profile: { select: { timezone: true } } } } },
		});

		const summary: BackfillSummary = {
			applied: options.apply,
			cards: [],
			statementsChanged: 0,
			interestDelta: new Decimal(0),
			failures: [],
		};
		for (const card of cards) {
			try {
				const result = await this.backfillCard(
					{ ...card, timeZone: resolveTimeZone(card.account?.profile?.timezone) },
					options.apply,
				);
				summary.cards.push(result);
				summary.statementsChanged += result.changed.length;
				summary.interestDelta = summary.interestDelta.add(result.interestDelta);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				this.logger.error(`Card ${card.id}: backfill failed: ${message}`);
				summary.failures.push({ cardId: card.id, error: message });
			}
		}
		return summary;
	}

	/** One transaction per card; dry runs compute everything and then roll back. */
	private async backfillCard(
		card: CreditCardForGeneration,
		apply: boolean,
	): Promise<CardBackfillResult> {
		const holder: { result?: CardBackfillResult } = {};
		try {
			await this.prisma.$transaction(async (tx) => {
				holder.result = await this.recomputeCard(tx, card);
				if (!apply) {
					throw new DryRunRollback();
				}
			}, CARD_TRANSACTION_OPTIONS);
		} catch (error) {
			if (!(error instanceof DryRunRollback)) {
				throw error;
			}
		}
		if (!holder.result) {
			throw new Error("backfill produced no result");
		}
		return holder.result;
	}

	private async recomputeCard(
		tx: Prisma.TransactionClient,
		card: CreditCardForGeneration,
	): Promise<CardBackfillResult> {
		// Lock the card account first: every balance-moving write of the live API updates
		// this row, so the movements and account.balance read below stay consistent until
		// commit (or the dry-run rollback, which also holds the lock until then).
		await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${card.accountId} FOR UPDATE`;

		const where = { creditCardId: card.id, isActive: true };
		const before = await tx.cardStatement.findMany({ where, orderBy: { periodEnd: "asc" } });
		const adopted = new Set(
			(
				await tx.statementReconciliation.findMany({
					where: { statementId: { in: before.map((s) => s.id) }, adoptedAt: { not: null } },
					select: { statementId: true },
				})
			).map((r) => r.statementId),
		);

		let interestDelta = new Decimal(0);
		let previous: PreviousStatement | null = null;
		for (const statement of before) {
			if (statement.isImported) {
				await this.resetImportedPaidAmount(tx, statement);
				previous = statement;
				continue;
			}
			if (adopted.has(statement.id)) {
				await this.resetAdoptedPaidAmount(tx, statement);
				previous = statement;
				continue;
			}
			// Generation treats the first period after skipped catch-up periods (a gap
			// before this statement) as a first statement: no interest trigger.
			const consecutive =
				previous !== null &&
				statement.periodStart.getTime() - previous.periodEnd.getTime() <=
					CONSECUTIVE_PERIOD_TOLERANCE_MS;
			const { delta, noInterestPayment, paymentDueDate } = await this.recomputeStatement(
				tx,
				card,
				statement,
				consecutive ? previous : null,
			);
			interestDelta = interestDelta.add(delta);
			previous = { periodEnd: statement.periodEnd, paymentDueDate, noInterestPayment };
		}

		await this.reapplyPayments(tx, card.accountId);

		const after = await tx.cardStatement.findMany({ where, orderBy: { periodEnd: "asc" } });
		const changed = after.flatMap((s) => {
			const old = before.find((b) => b.id === s.id);
			const changes: StatementDiff["changes"] = {};
			for (const field of DIFF_FIELDS) {
				const oldValue = old ? old[field] : null;
				if (!sameValue(oldValue, s[field])) {
					changes[field] = { old: fieldValue(oldValue), new: fieldValue(s[field]) };
				}
			}
			return Object.keys(changes).length > 0
				? [{ statementId: s.id, periodEnd: s.periodEnd, changes }]
				: [];
		});
		return { cardId: card.id, statements: after.length, changed, interestDelta };
	}

	/**
	 * Rebuilds the inputs generation saw right before this statement's cut, recomputes
	 * its figures with the shared generation math and fixes its INTEREST_CHARGE row.
	 * Payment fields are reset to the seed values; reapplyPayments fills them.
	 */
	private async recomputeStatement(
		tx: Prisma.TransactionClient,
		card: CreditCardForGeneration,
		statement: CardStatement,
		previous: PreviousStatement | null,
	): Promise<{ delta: Decimal; noInterestPayment: Decimal; paymentDueDate: Date }> {
		const involvesCard = [{ accountId: card.accountId }, { destinationAccountId: card.accountId }];
		const interestRows = await tx.transaction.findMany({
			where: { statementId: statement.id, commissionType: "INTEREST_CHARGE" },
		});
		if (interestRows.length > 1) {
			throw new Error(
				`Statement ${statement.id} has ${interestRows.length} INTEREST_CHARGE rows; ` +
					"merge them manually before running the backfill",
			);
		}
		const ownInterest = interestRows[0] ?? null;
		const notOwnInterest = (t: { id: string }) => t.id !== ownInterest?.id;

		const periodTransactions = (
			await tx.transaction.findMany({
				where: {
					OR: involvesCard,
					type: { not: "INSTALLMENT" },
					date: { gte: statement.periodStart, lte: statement.periodEnd },
				},
			})
		).filter(notOwnInterest);
		const later = (
			await tx.transaction.findMany({
				where: {
					OR: involvesCard,
					type: { not: "INSTALLMENT" },
					date: { gt: statement.periodEnd },
				},
			})
		).filter(notOwnInterest);

		// account.balance also holds the charges posted at this cut and every later one,
		// which generation had not posted yet: this statement's own interest (rolled back
		// with the later movements) and the MSCI interest (+ IVA for FRENCH plans) of each
		// billed installment (INSTALLMENT rows never move the debt in cardDebtDelta, so
		// subtract it here).
		const billedFromCut = await tx.transaction.findMany({
			where: { accountId: card.accountId, type: "INSTALLMENT", date: { gte: statement.periodEnd } },
			include: { billedPlan: { include: { transaction: true } } },
		});
		// FRENCH rows store the interest and IVA they added; legacy rows are re-split.
		const msciInterestFromCut = billedFromCut.reduce((sum, row) => {
			if (row.installmentInterest !== null && row.installmentInterest !== undefined) {
				return sum.add(row.installmentInterest).add(row.installmentIva ?? 0);
			}
			return row.billedPlan
				? sum.add(
						splitInstallment({
							type: row.billedPlan.type,
							monthlyAmount: row.amount,
							purchaseAmount: row.billedPlan.transaction.amount,
							totalMonths: row.billedPlan.totalMonths,
						}).interest,
					)
				: sum;
		}, new Decimal(0));
		const account = await tx.account.findFirst({
			where: { id: card.accountId },
			select: { balance: true },
		});

		// Stored boundaries (periodStart/periodEnd) are reused, never re-derived: the day
		// walk counts days from the stored start, so legacy UTC-boundary periods keep
		// their day count and buckets.
		const figures = await this.generation.computePeriodFigures(tx, card, statement, previous, {
			currentBalance: new Decimal(account?.balance ?? 0).sub(msciInterestFromCut),
			periodTransactions,
			laterTransactions: ownInterest ? [...later, ownInterest] : later,
			plans: await this.plansAsOfCut(tx, card.accountId, statement, billedFromCut),
		});

		// Ordering: every row change below moves account.balance by the same delta, so
		// the ledger (rows) and account.balance stay consistent after each statement.
		// Later statements roll back from account.balance over rows dated after their
		// cut; this row is dated on an earlier cut, so its corrected amount is carried
		// into their principal exactly as if generation had posted it right the first
		// time, while rows of later cuts still match what account.balance holds.
		const newInterest = figures.interestAmount;
		const delta = newInterest.sub(ownInterest?.amount ?? 0);
		if (!delta.isZero()) {
			if (!ownInterest) {
				await this.generation.postInterestCharge(
					tx,
					card.accountId,
					statement.id,
					statement.periodEnd,
					newInterest,
				);
			} else {
				if (newInterest.gt(0)) {
					await tx.transaction.update({
						where: { id: ownInterest.id },
						data: { amount: newInterest },
					});
				} else {
					await tx.transaction.delete({ where: { id: ownInterest.id } });
				}
				await tx.account.update({
					where: { id: card.accountId },
					data: { balance: { increment: delta.toNumber() } },
				});
			}
		}

		// The due date is frozen like the boundaries: a stored one is kept (legacy rows hold
		// UTC midnight), so the recompute never shifts it to the local-midnight convention.
		const paymentDueDate = statement.paymentDueDate ?? figures.paymentDueDate;
		const pngi = figures.noInterestPayment;
		await tx.cardStatement.update({
			where: { id: statement.id },
			// isEstimated is not recomputed: pre-existing statements keep their stored flag
			data: {
				balance: figures.balance,
				minPayment: figures.minPayment,
				noInterestPayment: pngi,
				interestAmount: newInterest,
				paymentDueDate,
				paidAmount: 0,
				remainingBalance: pngi,
				isPaid: pngi.lte(0),
			},
		});
		return { delta, noInterestPayment: pngi, paymentDueDate };
	}

	/**
	 * Plans as generation saw them at this cut. currentMonth is the number of
	 * installments billed before the cut: importedMonths plus the INSTALLMENT rows
	 * dated before it (billing is the only thing that advances it), or totalMonths
	 * once the final row (numbered totalMonths, e.g. an early payoff) was billed.
	 * payoffRequestedAt is kept, so the cut that billed a payoff recomputes it as one.
	 * - Billed here: ACTIVE at the cut, with missedInstallments = its rows here − 1 (a cut
	 *   that caught up on installments skipped while the plan was paid off bills several).
	 *   That includes a plan PAID_OFF or CANCELLED after the cut (see isBillableAtCut).
	 * - Not billed here: billedAtCut = false, so it is never billed in the recompute even
	 *   when it closed after the cut (statements generated before plans were billed by
	 *   their status at the cut skipped it; their figures are kept as generated).
	 * - Created after this statement: generation never saw it, excluded.
	 * - Currently PAID_OFF: kept with that status and paidOffAt (updatedAt only when a
	 *   legacy row has none), so its principal is released when generation released it.
	 * - Currently CANCELLED (full refund) and cancelled on or before this cut: kept, so
	 *   its principal is released at cancelledAt like generation did. Cancelled after
	 *   this cut, it was ACTIVE here: billed here (above) unless it had been paid off and
	 *   reopened, which falls through to the rule below.
	 * - Otherwise (ACTIVE or COMPLETED now, not billed here, installments left): it
	 *   was not billable at the cut, so it was paid off then and reopened later. It
	 *   stays out of PNGI (not ACTIVE) and is financed until its current updatedAt,
	 *   which is after the cut: paidOffAt is cleared on reopen, so the whole period is
	 *   treated as financed (undercharges, never overcharges). A paidOffAt of a later
	 *   payoff is ignored here too: it dates that payoff, not this earlier one.
	 * - No installments left: COMPLETED before this cut, excluded.
	 */
	private async plansAsOfCut(
		tx: Prisma.TransactionClient,
		accountId: string,
		statement: CardStatement,
		billedFromCut: Array<{ statementId: string | null; installmentPlanId: string | null }>,
	): Promise<PeriodPlan[]> {
		// Rows each plan billed at this cut: more than one when a reopened plan caught up on
		// the installments it missed while paid off (missedInstallments = rows - 1)
		const rowsHere = new Map<string | null, number>();
		for (const row of billedFromCut) {
			if (row.statementId === statement.id) {
				rowsHere.set(row.installmentPlanId, (rowsHere.get(row.installmentPlanId) ?? 0) + 1);
			}
		}
		const billedBefore = new Map<string, number>();
		// Highest installment number billed before the cut, to spot the final row
		const lastNumberBefore = new Map<string, number>();
		const earlierRows = await tx.transaction.findMany({
			where: { accountId, type: "INSTALLMENT", date: { lt: statement.periodEnd } },
			select: { installmentPlanId: true, installmentNumber: true },
		});
		for (const { installmentPlanId: id, installmentNumber } of earlierRows) {
			if (!id) continue;
			billedBefore.set(id, (billedBefore.get(id) ?? 0) + 1);
			lastNumberBefore.set(id, Math.max(lastNumberBefore.get(id) ?? 0, installmentNumber ?? 0));
		}
		const plans = await tx.installmentPlan.findMany({
			where: { transaction: { accountId, date: { lte: statement.periodEnd } } },
			include: { transaction: true },
		});
		return plans.flatMap((plan): PeriodPlan[] => {
			// Imported plans start with the installments the bank billed before registration
			const billed =
				(lastNumberBefore.get(plan.id) ?? 0) >= plan.totalMonths
					? plan.totalMonths
					: plan.importedMonths + (billedBefore.get(plan.id) ?? 0);
			const here = rowsHere.get(plan.id) ?? 0;
			const asOfCut = { ...plan, currentMonth: billed, missedInstallments: Math.max(here - 1, 0) };
			if (here > 0) return [{ ...asOfCut, status: "ACTIVE" }];
			if (plan.createdAt > statement.createdAt) return [];
			// Not billed here: generation did not bill it, even if it closed after the cut
			const unbilled = { ...asOfCut, billedAtCut: false };
			if (plan.status === "PAID_OFF" || cancelledBy(plan, statement.periodEnd)) return [unbilled];
			return asOfCut.currentMonth < plan.totalMonths
				? [{ ...unbilled, status: "PAID_OFF", paidOffAt: null }]
				: [];
		});
	}

	/**
	 * Imported statements keep their bank figures. Their paidAmount is the amount paid
	 * before registration plus the PAYMENTs applied since; only the latter are
	 * re-applied by reapplyPayments, so reset it to the imported part first.
	 */
	private async resetImportedPaidAmount(
		tx: Prisma.TransactionClient,
		statement: CardStatement,
	): Promise<void> {
		const applied = await tx.transaction.aggregate({
			where: { appliedStatementId: statement.id },
			_sum: {
				appliedCommissions: true,
				appliedInterest: true,
				appliedPrincipal: true,
				appliedInstallments: true,
			},
		});
		const total = Object.values(applied._sum).reduce<Decimal>(
			(sum, value) => sum.add(value ?? 0),
			new Decimal(0),
		);
		const paid = Decimal.max(new Decimal(statement.paidAmount).sub(total), 0);
		const pngi = new Decimal(statement.noInterestPayment);
		await tx.cardStatement.update({
			where: { id: statement.id },
			data: {
				paidAmount: paid,
				remainingBalance: Decimal.max(pngi.sub(paid), 0),
				isPaid: paid.gte(pngi),
			},
		});
	}

	/**
	 * A statement with adopted bank figures keeps them (PNGI, minimum payment and due
	 * date from the bank, balance and interest as generated, INTEREST_CHARGE row
	 * untouched): its figures are not recomputed. Only its payments are re-applied by
	 * reapplyPayments, so its paidAmount starts from 0 (none was paid outside Savy).
	 */
	private async resetAdoptedPaidAmount(
		tx: Prisma.TransactionClient,
		statement: CardStatement,
	): Promise<void> {
		const pngi = new Decimal(statement.noInterestPayment);
		await tx.cardStatement.update({
			where: { id: statement.id },
			data: { paidAmount: 0, remainingBalance: pngi, isPaid: pngi.lte(0) },
		});
	}

	/** Clears every card payment's breakdown and re-applies them oldest first. */
	private async reapplyPayments(tx: Prisma.TransactionClient, accountId: string): Promise<void> {
		const where = { type: "PAYMENT" as const, destinationAccountId: accountId };
		await tx.transaction.updateMany({
			where,
			data: {
				appliedStatementId: null,
				appliedCommissions: 0,
				appliedInterest: 0,
				appliedPrincipal: 0,
				appliedInstallments: 0,
			},
		});
		const payments = await tx.transaction.findMany({
			where,
			orderBy: [{ date: "asc" }, { createdAt: "asc" }],
		});
		// applyPaymentToStatement sets paidAmount, remainingBalance and isPaid per payment
		for (const payment of payments) {
			await this.transactions.applyPaymentToStatement(tx, {
				id: payment.id,
				date: payment.date,
				amount: Number(payment.amount),
				destinationAccountId: accountId,
			});
		}
	}
}
