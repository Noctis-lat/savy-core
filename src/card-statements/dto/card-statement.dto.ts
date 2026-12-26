import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsBooleanString, IsDateString, IsEnum, IsOptional, IsString } from "class-validator";
import { TransactionResponseDto } from "../../transactions/dto/transaction.dto";

enum CardStatementSortBy {
	periodEnd = "periodEnd",
	balance = "balance",
	createdAt = "createdAt",
}

enum SortOrder {
	asc = "asc",
	desc = "desc",
}

/**
 * paidAmount, remainingBalance and isPaid are derived from the PAYMENT
 * transactions applied to the statement and cannot be set by the client.
 */
export class UpdateCardStatementDto {}

export class StatementReconciliationSummaryDto {
	@ApiProperty({
		example: false,
		description:
			"Whether the bank PNGI, minimum payment and due date drive the statement (see /card-statements/:id/reconciliation)",
	})
	isAdopted!: boolean;

	@ApiProperty({
		example: 230.5,
		description:
			"Bank balance − the balance Savy computed (snapshot taken when the bank figures were first recorded)",
	})
	balanceDifference!: number;
}

export class CardStatementResponseDto {
	@ApiProperty({ example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890", description: "Statement ID" })
	id!: string;

	@ApiProperty({ example: "credit-card-uuid", description: "Credit card ID" })
	creditCardId!: string;

	@ApiProperty({ example: "2026-07-01T00:00:00.000Z", description: "Period start" })
	periodStart!: Date;

	@ApiProperty({ example: "2026-07-31T23:59:59.999Z", description: "Period end" })
	periodEnd!: Date;

	@ApiProperty({
		example: 15000,
		description:
			"Statement balance, signed: negative when the card held a credit balance at the cut",
	})
	balance!: number;

	@ApiProperty({
		example: 0,
		description:
			"Credit balance (saldo a favor) at the cut: max(-balance, 0). No interest, minimum payment or late fee applies while it covers the balance",
	})
	creditBalance!: number;

	@ApiProperty({ example: 750, description: "Minimum payment (excludes mensualidades)" })
	minPayment!: number;

	@ApiProperty({
		example: 1250,
		description:
			"Minimum payment plus the mensualidades (MSI/MSCI) billed on this statement, including the IVA on MSCI interest",
	})
	minPaymentWithInstallments!: number;

	@ApiProperty({ example: 15000, description: "No-interest payment" })
	noInterestPayment!: number;

	@ApiProperty({ example: 2250, description: "Interest amount" })
	interestAmount!: number;

	@ApiProperty({
		example: false,
		description: "Whether the statement is paid",
	})
	isPaid!: boolean;

	@ApiProperty({
		enum: ["pending", "overdue", "partial", "paid"],
		example: "pending",
		description:
			"Computed display status: paid (paid ≥ PNGI), pending (due date not reached), partial (due date passed, minimum payment ≤ paid < PNGI), overdue (due date passed, paid < minimum payment)",
	})
	status!: "pending" | "overdue" | "partial" | "paid";

	@ApiPropertyOptional({
		example: "2026-11-04T00:00:00.000Z",
		description: "Payment due date (calculated)",
	})
	@IsOptional()
	@IsDateString()
	paymentDueDate?: Date;

	@ApiPropertyOptional({
		example: 2000,
		description: "Amount paid towards this statement",
		required: false,
	})
	paidAmount?: number;

	@ApiPropertyOptional({
		example: 3000,
		description: "Remaining balance after partial payment",
		required: false,
	})
	remainingBalance?: number;

	@ApiPropertyOptional({
		example: true,
		description: "Whether this statement was auto-generated",
		required: false,
	})
	isGenerated?: boolean;

	@ApiProperty({
		example: false,
		description: "Imported from the user's last bank statement when the card was registered",
	})
	isImported!: boolean;

	@ApiProperty({
		example: false,
		description:
			"Interest is approximate: the period starts before the card was registered, so daily balances before registration are estimated",
	})
	isEstimated!: boolean;

	@ApiProperty({
		example: false,
		description: "Whether the real bank figures were recorded for this statement",
	})
	isReconciled!: boolean;

	@ApiProperty({
		type: () => StatementReconciliationSummaryDto,
		nullable: true,
		description: "Summary of the recorded bank figures; null when not reconciled",
	})
	reconciliation!: StatementReconciliationSummaryDto | null;

	@ApiPropertyOptional({
		example: "2026-10-15T12:00:00.000Z",
		description: "Last update timestamp",
		required: false,
	})
	updatedAt?: Date;

	@ApiProperty({ example: "2026-07-28T20:00:00.000Z", description: "Creation date" })
	createdAt!: Date;
}

export class QueryCardStatementsDto {
	@ApiPropertyOptional({ example: "credit-card-uuid", description: "Filter by credit card" })
	@IsOptional()
	@IsString()
	creditCardId?: string;

	@ApiPropertyOptional({
		example: "false",
		description: 'Filter by paid state (accepts "true"/"false")',
	})
	@IsOptional()
	@IsBooleanString()
	isPaid?: string;

	@ApiPropertyOptional({
		enum: CardStatementSortBy,
		example: "createdAt",
		default: "createdAt",
		description: "Sort field",
	})
	@IsOptional()
	@IsEnum(CardStatementSortBy)
	sortBy?: CardStatementSortBy;

	@ApiPropertyOptional({
		enum: SortOrder,
		example: "desc",
		default: "desc",
		description: "Sort order",
	})
	@IsOptional()
	@IsEnum(SortOrder)
	order?: SortOrder;
}

// ─── Statement detail (GET /card-statements/:id/transactions) ────────────

export class InstallmentPurchaseDto {
	@ApiProperty({ example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890", description: "Purchase ID" })
	id!: string;

	@ApiProperty({
		example: "Laptop",
		nullable: true,
		type: String,
		description: "Purchase description",
	})
	description!: string | null;

	@ApiProperty({ example: 3000, description: "Full purchase amount" })
	amount!: number;

	@ApiProperty({ example: "2026-10-05T12:00:00.000Z", description: "Purchase date" })
	date!: Date;
}

export class InstallmentDetailDto {
	@ApiProperty({ example: 2, description: "Number of this installment (1-based)" })
	number!: number;

	@ApiProperty({ example: 3, description: "Total installments of the plan" })
	totalInstallments!: number;

	@ApiProperty({ example: 2, description: "Installment rows billed so far" })
	billedInstallments!: number;

	@ApiProperty({
		example: 1,
		description: "Installments whose statement is paid (all of them when the plan is PAID_OFF)",
	})
	paidInstallments!: number;

	@ApiProperty({
		example: 2,
		description: "totalInstallments − paidInstallments (0 when the plan is CANCELLED)",
	})
	remainingInstallments!: number;

	@ApiProperty({
		example: 1000,
		description: "Mensualidad billed on this row (principal + interest, IVA not included)",
	})
	monthlyAmount!: number;

	@ApiProperty({ example: 1000, description: "Principal part of this installment" })
	principalAmount!: number;

	@ApiProperty({ example: 0, description: "Interest part of this installment (0 for MSI)" })
	interestAmount!: number;

	@ApiProperty({
		example: 0,
		description:
			"16% IVA on the interest, billed on top of the mensualidad (MSCI plans with French amortization; 0 for MSI and legacy MSCI plans)",
	})
	ivaAmount!: number;

	@ApiProperty({
		example: 2000,
		description:
			"Unpaid principal after the paid installments: French schedule balance for MSCI, purchase × remainingInstallments / total otherwise (0 if PAID_OFF or CANCELLED)",
	})
	remainingAmount!: number;

	@ApiProperty({ enum: ["MSI", "MSCI"], example: "MSI", description: "Installment plan type" })
	type!: "MSI" | "MSCI";

	@ApiProperty({
		enum: ["ACTIVE", "COMPLETED", "CANCELLED", "PAID_OFF"],
		example: "ACTIVE",
		description:
			"Current installment plan status. CANCELLED: the purchase was fully refunded and the plan bills nothing more; the rows already billed stay on their statements",
	})
	status!: "ACTIVE" | "COMPLETED" | "CANCELLED" | "PAID_OFF";

	@ApiProperty({ type: () => InstallmentPurchaseDto, description: "Original purchase" })
	purchase!: InstallmentPurchaseDto;
}

export class StatementTransactionResponseDto extends TransactionResponseDto {
	@ApiProperty({
		type: () => InstallmentDetailDto,
		nullable: true,
		description: "Installment summary for INSTALLMENT rows; null for every other row",
	})
	installment!: InstallmentDetailDto | null;
}
