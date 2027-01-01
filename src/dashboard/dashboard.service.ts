import { Injectable } from "@nestjs/common";
import { type BudgetProgress, BudgetsService } from "../budgets/budgets.service";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { roundMoney } from "../common/utils/money.util";
import { computeNetWorth } from "../common/utils/net-worth.util";
import type {
	Account,
	CardStatement,
	CreditCard,
	IncomeFrequency,
	IncomeSource,
	Loan,
	RecurringExpense,
	RecurringExpenseFrequency,
	SavingsGoal,
	Transaction,
} from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
	AccountDistribution,
	AccountDistributionType,
	ActiveBudget,
	BankSummary,
	CreditCardSummary,
	DashboardSummary,
	IncomeSourceSummary,
	IncomeSourcesSummary,
	LoanSummary,
	NetWorthSummary,
	RecurringExpenseSummary,
	RecurringExpensesSummary,
	SavingsGoalSummary,
} from "./dto/dashboard.dto";

/** Multipliers to normalize income frequency to a monthly estimate. BIWEEKLY means two fixed days of the month, so exactly 2 payments per month. */
const MONTHLY_MULTIPLIER: Record<IncomeFrequency, number> = {
	WEEKLY: 4.33,
	BIWEEKLY: 2,
	MONTHLY: 1,
};

const RECURRING_MONTHLY_MULTIPLIER: Record<RecurringExpenseFrequency, number> = {
	WEEKLY: 4.33,
	BIWEEKLY: 2,
	MONTHLY: 1,
	YEARLY: 1 / 12,
};

@Injectable()
export class DashboardService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly budgetsService: BudgetsService,
		private readonly statementGenerationService: StatementGenerationService,
	) {}

	async getSummary(profile: {
		id: string;
		currency: string;
		timezone?: string | null;
	}): Promise<DashboardSummary> {
		const profileId = profile.id;
		const currency = profile.currency;

		// Lazy statement generation trigger — runs before reads so the dashboard
		// reflects up-to-date statement state. No-op when feature flag is off.
		await this.statementGenerationService.generatePending(profileId);

		const [
			accounts,
			recentTransactions,
			budgetProgress,
			savingsGoals,
			creditCards,
			loans,
			banks,
			incomeSources,
			recurringExpenses,
		] = await Promise.all([
			this.prisma.account.findMany({
				where: { profileId, isActive: true },
			}),
			this.fetchRecentTransactions(profileId),
			this.budgetsService.getProgressForAll(profileId, profile.timezone),
			this.prisma.savingsGoal.findMany({
				where: { profileId, isActive: true },
				include: { account: { select: { balance: true } } },
			}),
			this.prisma.creditCard.findMany({
				where: { account: { profileId } },
				include: {
					account: true,
					statements: { orderBy: { periodEnd: "desc" }, take: 1 },
				},
			}),
			// Deactivating a loan flips both the loan and its account, so either flag
			// alone would do; filtering on both keeps the dashboard robust to drift.
			this.prisma.loan.findMany({
				where: { isActive: true, account: { profileId, isActive: true } },
			}),
			this.prisma.bank.findMany({
				where: { profileId, isActive: true },
				include: { _count: { select: { accounts: { where: { isActive: true } } } } },
			}),
			this.prisma.incomeSource.findMany({
				where: { profileId, isActive: true },
				orderBy: { amount: "desc" },
			}),
			this.prisma.recurringExpense.findMany({
				where: { profileId, isActive: true },
				orderBy: { amount: "desc" },
			}),
		]);

		const netWorth = this.computeNetWorth(accounts, currency);
		const accountsDistribution = this.computeAccountsDistribution(accounts);
		const activeBudgets = this.computeActiveBudgets(budgetProgress);
		const savingsGoalsSummary = this.computeSavingsGoals(savingsGoals);
		const creditOverview = this.computeCreditOverview(creditCards);
		const loansSummary = this.computeLoans(loans);
		const banksSummary = this.computeBanks(banks);
		const incomeSourcesSummary = this.computeIncomeSources(incomeSources);
		const recurringExpensesSummary = this.computeRecurringExpenses(recurringExpenses);

		return {
			netWorth,
			accountsDistribution,
			recentTransactions,
			activeBudgets,
			savingsGoals: savingsGoalsSummary,
			creditOverview: { creditCards: creditOverview, loans: loansSummary },
			banks: banksSummary,
			incomeSources: incomeSourcesSummary,
			recurringExpenses: recurringExpensesSummary,
			generatedAt: new Date().toISOString(),
		};
	}

	private async fetchRecentTransactions(profileId: string): Promise<Transaction[]> {
		const accountIds = await this.prisma.account
			.findMany({ where: { profileId }, select: { id: true } })
			.then((rows) => rows.map((r) => r.id));

		if (accountIds.length === 0) {
			return [];
		}

		// INSTALLMENT rows are the statement engine billing an existing purchase per
		// cut; showing them as recent activity would read as new spending.
		return this.prisma.transaction.findMany({
			where: { accountId: { in: accountIds }, type: { not: "INSTALLMENT" } },
			orderBy: { date: "desc" },
			take: 5,
		});
	}

	/**
	 * Sign-aware net worth (see `computeNetWorth`): assets = liquidity + credit in
	 * favor (negative CREDIT/LOAN balances), liabilities = debt, total = assets - liabilities.
	 */
	private computeNetWorth(accounts: Account[], currency: string): NetWorthSummary {
		const { netWorth, liquidity, debt, creditInFavor } = computeNetWorth(accounts);
		const assets = new Prisma.Decimal(liquidity).plus(creditInFavor).toNumber();

		return {
			total: netWorth,
			assets: assets === 0 ? 0 : assets,
			liabilities: debt,
			currency,
			monthDelta: null,
		};
	}

	private computeAccountsDistribution(accounts: Account[]): AccountDistribution[] {
		const groups = new Map<AccountDistributionType, { count: number; totalBalance: number }>();

		let absoluteTotal = 0;
		for (const account of accounts) {
			const absBalance = Math.abs(Number(account.balance));
			absoluteTotal += absBalance;

			const type = account.type as AccountDistributionType;
			const existing = groups.get(type);
			if (existing) {
				existing.count += 1;
				existing.totalBalance += absBalance;
			} else {
				groups.set(type, { count: 1, totalBalance: absBalance });
			}
		}

		const result: AccountDistribution[] = [];
		for (const [type, { count, totalBalance }] of groups) {
			const percentage = absoluteTotal > 0 ? Math.round((totalBalance / absoluteTotal) * 100) : 0;
			result.push({ type, count, totalBalance, percentage });
		}

		result.sort((a, b) => b.totalBalance - a.totalBalance);
		return result.slice(0, 4);
	}

	private computeActiveBudgets(progress: BudgetProgress[]): ActiveBudget[] {
		return progress
			.map((p) => ({
				id: p.id,
				name: p.name,
				color: p.color,
				icon: p.icon,
				kind: p.kind,
				period: p.period,
				periodStart: p.periodStart.toISOString(),
				periodEnd: p.periodEnd.toISOString(),
				totalPlanned: p.totalPlanned,
				totalSpent: p.totalSpent,
				totalRemaining: p.totalRemaining,
				totalPercentage: p.totalPercentage,
			}))
			.sort((a, b) => b.totalPercentage - a.totalPercentage)
			.slice(0, 4);
	}

	private computeSavingsGoals(
		goals: Array<SavingsGoal & { account: { balance: Prisma.Decimal } }>,
	): SavingsGoalSummary[] {
		const mapped = goals.map((g) => {
			const currentAmount = Number(g.account.balance);
			const targetAmount = Number(g.targetAmount);
			const percentage = targetAmount > 0 ? Math.round((currentAmount / targetAmount) * 100) : 0;
			return {
				id: g.id,
				name: g.name,
				currentAmount,
				targetAmount,
				percentage,
				deadline: g.deadline ? g.deadline.toISOString() : null,
				isCompleted: currentAmount >= targetAmount,
			} satisfies SavingsGoalSummary;
		});

		mapped.sort((a, b) => {
			if (a.isCompleted !== b.isCompleted) {
				return a.isCompleted ? 1 : -1;
			}
			const aTime = a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY;
			const bTime = b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY;
			return aTime - bTime;
		});

		return mapped.slice(0, 4);
	}

	private computeCreditOverview(
		cards: Array<
			CreditCard & {
				account: Account;
				statements: CardStatement[];
			}
		>,
	): CreditCardSummary[] {
		return cards.map((card) => {
			const creditLimit = Number(card.creditLimit);
			const latest = card.statements[0];

			// Use paymentDueDate (not periodEnd) for nextPaymentDue — per payment-due-date spec
			const nextPaymentDue =
				latest && !latest.isPaid && latest.paymentDueDate
					? latest.paymentDueDate.toISOString()
					: null;
			const minPayment = latest ? Number(latest.minPayment) : null;
			const noInterestPayment = latest ? Number(latest.noInterestPayment) : null;
			const interestAmount = latest ? Number(latest.interestAmount) : null;
			const paymentDueDate = latest?.paymentDueDate ? latest.paymentDueDate.toISOString() : null;
			// availableCredit = creditLimit - account.balance (see available-credit spec).
			// Uncapped: negative over limit, limit + saldo a favor with a credit balance.
			const availableCredit = roundMoney(
				new Prisma.Decimal(card.creditLimit.toString()).sub(
					new Prisma.Decimal(card.account.balance.toString()),
				),
			).toNumber();
			// `available` is kept for the frontend contract and equals availableCredit, so
			// the dashboard and the card endpoints never disagree on the same card.
			const available = availableCredit;

			return {
				id: card.id,
				creditLimit,
				available,
				nextPaymentDue,
				minPayment,
				noInterestPayment,
				interestAmount,
				availableCredit,
				paymentDueDate,
			};
		});
	}

	private computeLoans(loans: Loan[]): LoanSummary[] {
		return loans.map((loan) => ({
			id: loan.id,
			principal: Number(loan.principal),
			remaining: Number(loan.remaining),
			monthlyPayment: Number(loan.monthlyPayment),
			nextPaymentDue: null,
		}));
	}

	private computeBanks(
		banks: Array<{
			id: string;
			name: string;
			color: string | null;
			logo: string | null;
			_count: { accounts: number };
		}>,
	): BankSummary[] {
		return banks
			.map((b) => ({
				id: b.id,
				name: b.name,
				color: b.color,
				logo: b.logo,
				accountCount: b._count.accounts,
			}))
			.sort((a, b) => b.accountCount - a.accountCount);
	}

	private computeIncomeSources(sources: IncomeSource[]): IncomeSourcesSummary {
		const mapped: IncomeSourceSummary[] = sources.map((s) => ({
			id: s.id,
			name: s.name,
			amount: Number(s.amount),
			frequency: s.frequency,
			destinationAccountId: s.destinationAccountId,
		}));

		const estimatedMonthlyTotal = Math.round(
			mapped.reduce((acc, s) => acc + s.amount * MONTHLY_MULTIPLIER[s.frequency], 0),
		);

		return { sources: mapped, estimatedMonthlyTotal };
	}

	private computeRecurringExpenses(expenses: RecurringExpense[]): RecurringExpensesSummary {
		const mapped: RecurringExpenseSummary[] = expenses.map((e) => ({
			id: e.id,
			name: e.name,
			amount: Number(e.amount),
			frequency: e.frequency,
			type: e.type,
			accountId: e.accountId,
			url: e.url,
		}));

		const estimatedMonthlyTotal = Math.round(
			mapped.reduce((acc, e) => acc + e.amount * RECURRING_MONTHLY_MULTIPLIER[e.frequency], 0),
		);

		return { expenses: mapped, estimatedMonthlyTotal };
	}
}
