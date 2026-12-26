import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import type {
	BudgetKind,
	BudgetPeriod,
	IncomeFrequency,
	RecurringExpenseFrequency,
	RecurringExpenseType,
	Transaction,
} from "../../generated/prisma/client";

// ─── Types (for code consumers) ───────────────────────────────────────

export type AccountDistributionType = "DEBIT" | "CREDIT" | "LOAN" | "CASH";
export interface NetWorthSummary {
	total: number;
	assets: number;
	liabilities: number;
	currency: string;
	monthDelta: number | null;
}

export interface AccountDistribution {
	type: AccountDistributionType;
	count: number;
	totalBalance: number;
	percentage: number;
}

export interface ActiveBudget {
	id: string;
	name: string;
	color: string | null;
	icon: string | null;
	kind: BudgetKind;
	period: BudgetPeriod | null;
	periodStart: string;
	periodEnd: string;
	totalPlanned: number;
	totalSpent: number;
	totalRemaining: number;
	totalPercentage: number;
}

export interface SavingsGoalSummary {
	id: string;
	name: string;
	currentAmount: number;
	targetAmount: number;
	percentage: number;
	deadline: string | null;
	isCompleted: boolean;
}

export interface CreditCardSummary {
	id: string;
	creditLimit: number;
	available: number;
	nextPaymentDue: string | null;
	minPayment: number | null;
	noInterestPayment: number | null;
	interestAmount: number | null;
	availableCredit: number;
	paymentDueDate: string | null;
}

export interface LoanSummary {
	id: string;
	principal: number;
	remaining: number;
	monthlyPayment: number;
	nextPaymentDue: string | null;
}

export interface CreditOverview {
	creditCards: CreditCardSummary[];
	loans: LoanSummary[];
}

export interface BankSummary {
	id: string;
	name: string;
	color: string | null;
	logo: string | null;
	accountCount: number;
}

export interface IncomeSourceSummary {
	id: string;
	name: string;
	amount: number;
	frequency: IncomeFrequency;
	destinationAccountId: string;
}

export interface IncomeSourcesSummary {
	sources: IncomeSourceSummary[];
	estimatedMonthlyTotal: number;
}

export interface RecurringExpenseSummary {
	id: string;
	name: string;
	amount: number;
	frequency: RecurringExpenseFrequency;
	type: RecurringExpenseType;
	accountId: string;
	url: string | null;
}

export interface RecurringExpensesSummary {
	expenses: RecurringExpenseSummary[];
	estimatedMonthlyTotal: number;
}

export interface DashboardSummary {
	netWorth: NetWorthSummary;
	accountsDistribution: AccountDistribution[];
	recentTransactions: Transaction[];
	activeBudgets: ActiveBudget[];
	savingsGoals: SavingsGoalSummary[];
	creditOverview: CreditOverview;
	banks: BankSummary[];
	incomeSources: IncomeSourcesSummary;
	recurringExpenses: RecurringExpensesSummary;
	generatedAt: string;
}

// ─── Swagger DTOs ─────────────────────────────────────────────────────

class NetWorthSummaryDto implements NetWorthSummary {
	@ApiProperty({ example: 125000, description: "Net worth (assets - liabilities)" })
	total!: number;

	@ApiProperty({ example: 180000, description: "Sum of asset account balances" })
	assets!: number;

	@ApiProperty({
		example: 55000,
		description: "Sum of liability account balances (absolute value)",
	})
	liabilities!: number;

	@ApiProperty({ example: "MXN", description: "Profile currency code" })
	currency!: string;

	@ApiPropertyOptional({
		example: null,
		description: "Month-over-month delta (reserved, currently null)",
	})
	monthDelta!: number | null;
}

class AccountDistributionDto implements AccountDistribution {
	@ApiProperty({
		enum: ["DEBIT", "CREDIT", "LOAN", "CASH"],
		example: "DEBIT",
		description: "Account type",
	})
	type!: AccountDistributionType;

	@ApiProperty({ example: 3, description: "Number of active accounts of this type" })
	count!: number;

	@ApiProperty({ example: 80000, description: "Sum of balances (absolute) for this type" })
	totalBalance!: number;

	@ApiProperty({ example: 64, description: "Percentage of total absolute balances (0-100)" })
	percentage!: number;
}

class RecentTransactionDto {
	@ApiProperty({ example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890", description: "Transaction ID" })
	id!: string;

	@ApiProperty({ example: "account-uuid", description: "Source account ID" })
	accountId!: string;

	@ApiPropertyOptional({
		example: "destination-uuid",
		description: "Destination account ID (transfers/payments) or null",
	})
	destinationAccountId!: string | null;

	@ApiPropertyOptional({ example: "category-uuid", description: "Category ID or null" })
	categoryId!: string | null;

	@ApiProperty({ enum: ["INCOME", "EXPENSE", "TRANSFER", "PAYMENT"], example: "EXPENSE" })
	type!: string;

	@ApiProperty({ example: 1500, description: "Transaction amount" })
	amount!: number;

	@ApiPropertyOptional({ example: "Grocery shopping", description: "Description (may be null)" })
	description!: string | null;

	@ApiPropertyOptional({
		example: "Weekly groceries at Walmart",
		description: "Additional note (may be null)",
	})
	note!: string | null;

	@ApiProperty({ example: "2026-07-28T12:00:00.000Z", description: "Transaction date (ISO)" })
	date!: string;

	@ApiProperty({ example: "2026-07-28T12:00:00.000Z", description: "Creation timestamp (ISO)" })
	createdAt!: string;

	@ApiProperty({ example: "2026-07-28T12:00:00.000Z", description: "Last update timestamp (ISO)" })
	updatedAt!: string;
}

class ActiveBudgetDto implements ActiveBudget {
	@ApiProperty({ example: "budget-uuid", description: "Budget ID" })
	id!: string;

	@ApiProperty({ example: "Base", description: "Budget name" })
	name!: string;

	@ApiPropertyOptional({ example: "#0d9488", description: "UI color" })
	color!: string | null;

	@ApiPropertyOptional({ example: "wallet", description: "Icon identifier" })
	icon!: string | null;

	@ApiProperty({
		enum: ["RECURRING", "ONE_TIME"],
		example: "RECURRING",
		description: "RECURRING repeats every period; ONE_TIME covers a single date range",
	})
	kind!: BudgetKind;

	@ApiProperty({
		enum: ["WEEKLY", "BIWEEKLY", "MONTHLY", "YEARLY"],
		nullable: true,
		example: "MONTHLY",
		description: "Recurrence period (null for ONE_TIME budgets)",
	})
	period!: BudgetPeriod | null;

	@ApiProperty({
		example: "2026-10-01T00:00:00.000Z",
		description: "Start of the current (or last) budget period",
	})
	periodStart!: string;

	@ApiProperty({
		example: "2026-11-01T00:00:00.000Z",
		description: "End of the current (or last) budget period",
	})
	periodEnd!: string;

	@ApiProperty({ example: 38500, description: "Sum of planned amounts across all items" })
	totalPlanned!: number;

	@ApiProperty({ example: 24640, description: "Sum of amounts recorded across all items" })
	totalSpent!: number;

	@ApiProperty({ example: 13860, description: "Remaining amount (totalPlanned - totalSpent)" })
	totalRemaining!: number;

	@ApiProperty({ example: 64, description: "Percentage of the budget used (0-100+)" })
	totalPercentage!: number;
}

class SavingsGoalSummaryDto implements SavingsGoalSummary {
	@ApiProperty({ example: "goal-uuid", description: "Savings goal ID" })
	id!: string;

	@ApiProperty({ example: "Viaje a Europa", description: "Savings goal name" })
	name!: string;

	@ApiProperty({ example: 12500, description: "Current amount saved (account balance)" })
	currentAmount!: number;

	@ApiProperty({ example: 50000, description: "Target amount to save" })
	targetAmount!: number;

	@ApiProperty({ example: 25, description: "Progress percentage (0-100)" })
	percentage!: number;

	@ApiPropertyOptional({
		example: "2026-12-31T00:00:00.000Z",
		description: "Deadline (ISO) or null",
	})
	deadline!: string | null;

	@ApiProperty({ example: false, description: "Whether the goal is completed" })
	isCompleted!: boolean;
}

class CreditCardSummaryDto implements CreditCardSummary {
	@ApiProperty({ example: "card-uuid", description: "Credit card ID" })
	id!: string;

	@ApiProperty({ example: 50000, description: "Credit limit" })
	creditLimit!: number;

	@ApiProperty({
		example: 35000,
		description:
			"Available credit, same value as availableCredit (creditLimit - current account balance, uncapped). Kept for compatibility; prefer availableCredit",
	})
	available!: number;

	@ApiPropertyOptional({
		example: "2026-08-25T00:00:00.000Z",
		description: "Next payment due date (ISO) or null",
	})
	nextPaymentDue!: string | null;

	@ApiPropertyOptional({
		example: 750,
		description: "Minimum payment from latest statement or null",
	})
	minPayment!: number | null;

	@ApiPropertyOptional({
		example: 12000,
		description: "No-interest payment amount from latest statement or null",
	})
	noInterestPayment!: number | null;

	@ApiPropertyOptional({
		example: 52.2,
		description: "Interest amount from latest statement or null",
	})
	interestAmount!: number | null;

	@ApiProperty({
		example: 7000,
		description:
			"Available credit: creditLimit - account balance, uncapped (negative when over limit; limit + credit balance when the card holds a saldo a favor)",
	})
	availableCredit!: number;

	@ApiPropertyOptional({
		example: "2026-11-04T00:00:00.000Z",
		description: "Frozen payment due date of the latest statement (ISO) or null",
	})
	paymentDueDate!: string | null;
}

class LoanSummaryDto implements LoanSummary {
	@ApiProperty({ example: "loan-uuid", description: "Loan ID" })
	id!: string;

	@ApiProperty({ example: 200000, description: "Loan principal amount" })
	principal!: number;

	@ApiProperty({ example: 185000, description: "Remaining balance" })
	remaining!: number;

	@ApiProperty({ example: 6800, description: "Monthly payment amount" })
	monthlyPayment!: number;

	@ApiPropertyOptional({
		example: null,
		description: "Next payment due date (reserved, currently null)",
	})
	nextPaymentDue!: string | null;
}

class CreditOverviewDto implements CreditOverview {
	@ApiProperty({ type: [CreditCardSummaryDto], description: "Credit cards overview" })
	creditCards!: CreditCardSummaryDto[];

	@ApiProperty({ type: [LoanSummaryDto], description: "Loans overview" })
	loans!: LoanSummaryDto[];
}

class BankSummaryDto implements BankSummary {
	@ApiProperty({ example: "bank-uuid", description: "Bank ID" })
	id!: string;

	@ApiProperty({ example: "BBVA", description: "Bank display name" })
	name!: string;

	@ApiPropertyOptional({ example: "#0d9488", description: "UI color or null" })
	color!: string | null;

	@ApiPropertyOptional({ example: "bbva-logo", description: "Logo identifier or null" })
	logo!: string | null;

	@ApiProperty({ example: 3, description: "Number of active accounts linked to this bank" })
	accountCount!: number;
}

class IncomeSourceSummaryDto implements IncomeSourceSummary {
	@ApiProperty({ example: "income-source-uuid", description: "Income source ID" })
	id!: string;

	@ApiProperty({ example: "Trabajo principal", description: "Income source display name" })
	name!: string;

	@ApiProperty({ example: 25000, description: "Amount received per payment cycle" })
	amount!: number;

	@ApiProperty({
		enum: ["WEEKLY", "BIWEEKLY", "MONTHLY"],
		example: "MONTHLY",
		description: "Payment frequency",
	})
	frequency!: IncomeFrequency;

	@ApiProperty({
		example: "account-uuid",
		description: "Destination account ID where income lands",
	})
	destinationAccountId!: string;
}

class IncomeSourcesSummaryDto implements IncomeSourcesSummary {
	@ApiProperty({
		type: [IncomeSourceSummaryDto],
		description: "Active income sources, sorted by amount descending",
	})
	sources!: IncomeSourceSummaryDto[];

	@ApiProperty({
		example: 35000,
		description: "Estimated total monthly income (WEEKLY ×4.33, BIWEEKLY ×2, MONTHLY ×1, rounded)",
	})
	estimatedMonthlyTotal!: number;
}

class RecurringExpenseSummaryDto implements RecurringExpenseSummary {
	@ApiProperty({ example: "recurring-expense-uuid", description: "Recurring expense ID" })
	id!: string;

	@ApiProperty({ example: "Netflix", description: "Recurring expense display name" })
	name!: string;

	@ApiProperty({ example: 199, description: "Amount charged per billing cycle" })
	amount!: number;

	@ApiProperty({
		enum: ["WEEKLY", "BIWEEKLY", "MONTHLY", "YEARLY"],
		example: "MONTHLY",
		description: "Billing frequency",
	})
	frequency!: RecurringExpenseFrequency;

	@ApiProperty({
		enum: ["SUBSCRIPTION", "SERVICE", "UNCLASSIFIED"],
		example: "SUBSCRIPTION",
		description: "Type of recurring expense",
	})
	type!: RecurringExpenseType;

	@ApiProperty({
		example: "account-uuid",
		description: "Account ID where the expense is charged",
	})
	accountId!: string;

	@ApiPropertyOptional({
		example: "https://www.netflix.com",
		description: "URL of the service or null",
	})
	url!: string | null;
}

class RecurringExpensesSummaryDto implements RecurringExpensesSummary {
	@ApiProperty({
		type: [RecurringExpenseSummaryDto],
		description: "Active recurring expenses, sorted by amount descending",
	})
	expenses!: RecurringExpenseSummaryDto[];

	@ApiProperty({
		example: 1500,
		description:
			"Estimated total monthly expense (WEEKLY ×4.33, BIWEEKLY ×2, MONTHLY ×1, YEARLY ÷12, rounded)",
	})
	estimatedMonthlyTotal!: number;
}

export class DashboardSummaryDto {
	@ApiProperty({ type: NetWorthSummaryDto, description: "Net worth summary" })
	netWorth!: NetWorthSummaryDto;

	@ApiProperty({
		type: [AccountDistributionDto],
		description: "Distribution of active accounts by type",
	})
	accountsDistribution!: AccountDistributionDto[];

	@ApiProperty({ type: [RecentTransactionDto], description: "5 most recent transactions" })
	recentTransactions!: RecentTransactionDto[];

	@ApiProperty({ type: [ActiveBudgetDto], description: "Top 4 active budgets by usage percentage" })
	activeBudgets!: ActiveBudgetDto[];

	@ApiProperty({
		type: [SavingsGoalSummaryDto],
		description: "Top 4 savings goals (incomplete first)",
	})
	savingsGoals!: SavingsGoalSummaryDto[];

	@ApiProperty({ type: CreditOverviewDto, description: "Credit cards and loans overview" })
	creditOverview!: CreditOverviewDto;

	@ApiProperty({ type: [BankSummaryDto], description: "Banks grouped by account count" })
	banks!: BankSummaryDto[];

	@ApiProperty({
		type: IncomeSourcesSummaryDto,
		description: "Active income sources with estimated monthly total",
	})
	incomeSources!: IncomeSourcesSummaryDto;

	@ApiProperty({
		type: RecurringExpensesSummaryDto,
		description: "Active recurring expenses with estimated monthly total",
	})
	recurringExpenses!: RecurringExpensesSummaryDto;

	@ApiProperty({
		example: "2026-07-29T12:00:00.000Z",
		description: "Summary generation timestamp (ISO)",
	})
	generatedAt!: string;
}
