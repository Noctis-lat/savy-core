import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
	ArrayMaxSize,
	IsArray,
	IsBoolean,
	IsBooleanString,
	IsEnum,
	IsIn,
	IsInt,
	IsNotEmpty,
	IsNumber,
	IsOptional,
	IsString,
	Matches,
	Max,
	Min,
	ValidateIf,
	ValidateNested,
} from "class-validator";

const ANNUAL_FEE_DESCRIPTION =
	"Annual fee (anualidad) before IVA. Charged once a year plus 16% IVA at the cut that falls in annualFeeMonth. Requires annualFeeMonth when greater than 0";
const ANNUAL_FEE_MONTH_DESCRIPTION =
	"Month (1-12) whose cut charges the annual fee, as set in the card agreement";
const AUTO_PAY_OFF_PLANS_DESCRIPTION =
	"When true (default), a PAYMENT that clears the whole card balance (balance <= 0) pays off every ACTIVE installment plan of the card: they stop billing installments. When false, plans keep billing their installments and the overpayment stays as saldo a favor. Issuers differ; match the card agreement. Changing it does not reopen plans already paid off";
const PARTIAL_PNGI_INTEREST_MODE_DESCRIPTION =
	"How interest is computed when the previous statement's PNGI (pago para no generar intereses) was not fully paid by its due date. WHOLE_BALANCE (default): interest accrues on every daily balance of the period. UNPAID_PORTION: payments made on time toward the previous PNGI count as if made on the first day of the period, so interest accrues only on the unpaid portion plus new charges from their posting date. UNPAID_PORTION is an inference (no Mexican primary source documents the exact formula); it equals WHOLE_BALANCE when nothing is paid on time, and no interest is charged in either mode when the PNGI is fully paid on time. Changing it affects statements generated afterwards; running the card statement backfill recomputes every past statement with the card's current mode";
const LATE_FEE_DESCRIPTION =
	"Late payment fee before IVA, charged at most once per period when the minimum payment is not covered by the due date. By law (Banxico C-22/2010) it is capped at the unpaid portion of the minimum payment, plus 16% IVA";

enum CreditCardSortBy {
	createdAt = "createdAt",
	creditLimit = "creditLimit",
}

enum SortOrder {
	asc = "asc",
	desc = "desc",
}

/** Mirrors the Prisma PartialPngiInterestMode enum. */
enum PartialPngiInterestMode {
	WHOLE_BALANCE = "WHOLE_BALANCE",
	UNPAID_PORTION = "UNPAID_PORTION",
}

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** An MSI/MSCI plan already running on the card when it is registered. */
export class ImportedInstallmentPlanDto {
	@ApiProperty({ example: "Laptop", description: "Purchase description, as on the statement" })
	@IsString()
	@IsNotEmpty()
	description!: string;

	@ApiProperty({ enum: ["MSI", "MSCI"], example: "MSI", description: "MSI or MSCI" })
	@IsIn(["MSI", "MSCI"])
	type!: "MSI" | "MSCI";

	@ApiProperty({ example: 12000, description: "Original purchase amount" })
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0.01)
	originalAmount!: number;

	@ApiProperty({ example: 12, description: "Total number of installments (1-48)" })
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(48)
	totalMonths!: number;

	@ApiProperty({
		example: 3,
		description:
			"Installments already billed by the bank up to and including the imported cut: the X in 'pago X de N' on your last statement (0 to totalMonths - 1)",
	})
	@Type(() => Number)
	@IsInt()
	@Min(0)
	billedMonths!: number;

	@ApiPropertyOptional({
		example: 1000,
		description:
			"Monthly installment without IVA, as on the statement. Defaults to originalAmount / totalMonths (MSI) or the French fixed payment used for MSCI purchases (annual rate / 12)",
	})
	@IsOptional()
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0.01)
	monthlyAmount?: number;

	@ApiPropertyOptional({
		example: 0.24,
		description:
			"MSCI only, required for MSCI: ANNUAL interest rate as a decimal (0.24 = 24% annual; monthly rate = annual / 12). 16% IVA on each period's interest is billed on top of the installment",
	})
	@ValidateIf((o: ImportedInstallmentPlanDto) => o.type === "MSCI" || o.interestRate !== undefined)
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 4 })
	@Min(0)
	@Max(9.9999)
	interestRate?: number;

	@ApiPropertyOptional({
		example: "2026-09-20",
		description: "Purchase date (YYYY-MM-DD, on or before the cut). Defaults to the cut date",
	})
	@IsOptional()
	@Matches(LOCAL_DATE, { message: "purchaseDate must be YYYY-MM-DD" })
	purchaseDate?: string;
}

/** Latest bank statement of a card that already carries debt (imported on create). */
export class OpeningStatementDto {
	@ApiProperty({ example: "2026-12-05", description: "Last cut date (YYYY-MM-DD, already over)" })
	@Matches(LOCAL_DATE, { message: "cutDate must be YYYY-MM-DD" })
	cutDate!: string;

	@ApiProperty({
		example: 12000,
		description:
			"Total debt at the cut (saldo deudor total): revolving debt plus the principal of installment plans not billed yet",
	})
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0)
	statementBalance!: number;

	@ApiProperty({ example: 11500, description: "Payment to avoid interest (PNGI)" })
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0)
	noInterestPayment!: number;

	@ApiProperty({ example: 600, description: "Minimum payment" })
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0)
	minPayment!: number;

	@ApiPropertyOptional({
		example: "2026-12-26",
		description:
			"Payment due date (YYYY-MM-DD, after the cut and before the next cut). Defaults to the cut + the card's payment offset",
	})
	@IsOptional()
	@Matches(LOCAL_DATE, { message: "paymentDueDate must be YYYY-MM-DD" })
	paymentDueDate?: string;

	@ApiPropertyOptional({
		example: 5000,
		default: 0,
		description: "Amount already paid toward this statement since the cut",
	})
	@IsOptional()
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0)
	paidAmount?: number;

	@ApiPropertyOptional({
		example: "2026-12-15",
		description:
			"When paidAmount was paid (YYYY-MM-DD, after the cut). When omitted, the payment is assumed to have been made on time.",
	})
	@IsOptional()
	@Matches(LOCAL_DATE, { message: "paymentDate must be YYYY-MM-DD" })
	paymentDate?: string;

	@ApiPropertyOptional({
		type: () => [ImportedInstallmentPlanDto],
		description:
			"MSI/MSCI plans still running at the cut (max 30). Their pending principal is part of statementBalance and must not exceed it",
	})
	@IsOptional()
	@IsArray()
	@ArrayMaxSize(30)
	@ValidateNested({ each: true })
	@Type(() => ImportedInstallmentPlanDto)
	installmentPlans?: ImportedInstallmentPlanDto[];
}

export class CreateCreditCardDto {
	@ApiProperty({
		example: "account-uuid",
		description: "Account ID (must be type CREDIT). The card inherits its name/color/icon.",
	})
	@IsString()
	@IsNotEmpty()
	accountId!: string;

	@ApiProperty({ example: 50000, description: "Credit limit" })
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0)
	creditLimit!: number;

	@ApiProperty({ example: 15, description: "Cut day of the month (1-31)" })
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(31)
	cutDay!: number;

	@ApiProperty({
		example: 5,
		description:
			"Payment day of the month (1-31). Converted server-side into paymentDueDays (offset from cut day).",
	})
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(31)
	paymentDay!: number;

	@ApiProperty({ example: 0.36, description: "Annual interest rate as decimal (0.36 = 36%)" })
	@Type(() => Number)
	@IsNumber()
	@Min(0)
	interestRate!: number;

	@ApiPropertyOptional({
		example: 0.065,
		default: 0,
		description:
			"Cash advance commission rate before IVA, as decimal (0.065 = 6.5%). Charged once per cash advance (TRANSFER or PAYMENT out of the card) plus 16% IVA",
	})
	@IsOptional()
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 4 })
	@Min(0)
	@Max(0.2)
	cashAdvanceFeeRate?: number;

	@ApiPropertyOptional({ example: 650, default: 0, description: ANNUAL_FEE_DESCRIPTION })
	// null is rejected: the column is NOT NULL (send 0 to clear the fee)
	@ValidateIf((_, value) => value !== undefined)
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0)
	annualFee?: number;

	@ApiPropertyOptional({ example: 3, description: ANNUAL_FEE_MONTH_DESCRIPTION })
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(12)
	annualFeeMonth?: number;

	@ApiPropertyOptional({ example: 400, default: 0, description: LATE_FEE_DESCRIPTION })
	// null is rejected: the column is NOT NULL (send 0 to clear the fee)
	@ValidateIf((_, value) => value !== undefined)
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0)
	lateFee?: number;

	@ApiPropertyOptional({
		example: true,
		default: true,
		description: AUTO_PAY_OFF_PLANS_DESCRIPTION,
	})
	// null is rejected: the column is NOT NULL
	@ValidateIf((_, value) => value !== undefined)
	@IsBoolean()
	autoPayOffPlans?: boolean;

	@ApiPropertyOptional({
		enum: PartialPngiInterestMode,
		example: "WHOLE_BALANCE",
		default: "WHOLE_BALANCE",
		description: PARTIAL_PNGI_INTEREST_MODE_DESCRIPTION,
	})
	// null is rejected: the column is NOT NULL
	@ValidateIf((_, value) => value !== undefined)
	@IsEnum(PartialPngiInterestMode)
	partialPngiInterestMode?: PartialPngiInterestMode;

	@ApiPropertyOptional({
		example: "account-uuid",
		description: "Default payment account ID (DEBIT/CASH account to pay this card)",
	})
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	paymentAccountId?: string;

	@ApiPropertyOptional({
		type: () => OpeningStatementDto,
		description:
			"Latest bank statement, for a card that already carries debt. The account's balance stays the current balance (saldo actual).",
	})
	@IsOptional()
	@ValidateNested()
	@Type(() => OpeningStatementDto)
	lastStatement?: OpeningStatementDto;
}

export class UpdateCreditCardDto {
	@ApiPropertyOptional({
		example: 50000,
		description:
			"Credit limit. A different value is recorded in the credit limit history, effective now or at creditLimitEffectiveDate. Statements generated afterwards use the limit in force at their cut",
	})
	@IsOptional()
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0)
	creditLimit?: number;

	@ApiPropertyOptional({
		example: "2026-12-01",
		description:
			"Local day (YYYY-MM-DD, profile timezone) the new creditLimit took effect, to record a change made earlier. Only with a creditLimit different from the current one; it must not be in the future and must be after the latest generated statement's cut and the latest recorded change, so frozen statements never contradict the history. Defaults to now",
	})
	@IsOptional()
	@Matches(LOCAL_DATE, { message: "creditLimitEffectiveDate must be YYYY-MM-DD" })
	creditLimitEffectiveDate?: string;

	@ApiPropertyOptional({
		example: 15,
		description:
			"Cut day of the month (1-31). Changing only the cut day keeps the paymentDueDays offset.",
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(31)
	cutDay?: number;

	@ApiPropertyOptional({
		example: 5,
		description:
			"Payment day of the month (1-31). Recomputes paymentDueDays from the (new or current) cut day.",
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(31)
	paymentDay?: number;

	@ApiPropertyOptional({ example: 0.36, description: "Annual interest rate as decimal" })
	@IsOptional()
	@Type(() => Number)
	@IsNumber()
	@Min(0)
	interestRate?: number;

	@ApiPropertyOptional({
		example: 0.065,
		default: 0,
		description:
			"Cash advance commission rate before IVA, as decimal (0.065 = 6.5%). Charged once per cash advance (TRANSFER or PAYMENT out of the card) plus 16% IVA",
	})
	@IsOptional()
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 4 })
	@Min(0)
	@Max(0.2)
	cashAdvanceFeeRate?: number;

	@ApiPropertyOptional({ example: 650, default: 0, description: ANNUAL_FEE_DESCRIPTION })
	// null is rejected: the column is NOT NULL (send 0 to clear the fee)
	@ValidateIf((_, value) => value !== undefined)
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0)
	annualFee?: number;

	@ApiPropertyOptional({
		example: 3,
		nullable: true,
		description: `${ANNUAL_FEE_MONTH_DESCRIPTION}. null clears it (only when the annual fee is 0)`,
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(12)
	annualFeeMonth?: number | null;

	@ApiPropertyOptional({ example: 400, default: 0, description: LATE_FEE_DESCRIPTION })
	// null is rejected: the column is NOT NULL (send 0 to clear the fee)
	@ValidateIf((_, value) => value !== undefined)
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@Min(0)
	lateFee?: number;

	@ApiPropertyOptional({
		example: true,
		default: true,
		description: AUTO_PAY_OFF_PLANS_DESCRIPTION,
	})
	// null is rejected: the column is NOT NULL
	@ValidateIf((_, value) => value !== undefined)
	@IsBoolean()
	autoPayOffPlans?: boolean;

	@ApiPropertyOptional({
		enum: PartialPngiInterestMode,
		example: "WHOLE_BALANCE",
		default: "WHOLE_BALANCE",
		description: PARTIAL_PNGI_INTEREST_MODE_DESCRIPTION,
	})
	// null is rejected: the column is NOT NULL
	@ValidateIf((_, value) => value !== undefined)
	@IsEnum(PartialPngiInterestMode)
	partialPngiInterestMode?: PartialPngiInterestMode;

	@ApiPropertyOptional({
		example: "Visa Oro",
		description: "Card name (synced to the linked account)",
	})
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	name?: string;

	@ApiPropertyOptional({
		example: "#1E40AF",
		description: "Card color (synced to the linked account)",
	})
	@IsOptional()
	@IsString()
	color?: string;

	@ApiPropertyOptional({
		example: "credit-card",
		description: "Card icon (synced to the linked account)",
	})
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	icon?: string;

	@ApiPropertyOptional({
		example: "account-uuid",
		description: "Default payment account ID (DEBIT/CASH account to pay this card)",
	})
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	paymentAccountId?: string | null;
}

export class CreditCardResponseDto {
	@ApiProperty({ example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890", description: "Credit card ID" })
	id!: string;

	@ApiProperty({ example: "account-uuid", description: "Associated account ID" })
	accountId!: string;

	@ApiPropertyOptional({
		example: "account-uuid",
		description: "Default payment account ID, or null if not set",
	})
	paymentAccountId!: string | null;

	@ApiProperty({ example: "Visa Oro", description: "Card name (source of truth for the account)" })
	name!: string;

	@ApiPropertyOptional({ example: "#1E40AF", description: "Card color", nullable: true })
	color!: string | null;

	@ApiPropertyOptional({ example: "credit-card", description: "Card icon", nullable: true })
	icon!: string | null;

	@ApiProperty({ example: 50000, description: "Credit limit" })
	creditLimit!: number;

	@ApiProperty({ example: 15, description: "Cut day of the month" })
	cutDay!: number;

	@ApiPropertyOptional({
		example: 20,
		description: "Payment due days offset from cut day (computed server-side from paymentDay)",
	})
	paymentDueDays?: number;

	@ApiPropertyOptional({ example: 0, description: "Over-limit tolerance amount" })
	overLimitTolerance?: number;

	@ApiProperty({ example: 0.36, description: "Annual interest rate as decimal" })
	interestRate!: number;

	@ApiProperty({
		example: 0.065,
		description: "Cash advance commission rate before IVA, as decimal (0.065 = 6.5%)",
	})
	cashAdvanceFeeRate!: number;

	@ApiProperty({ example: 650, description: ANNUAL_FEE_DESCRIPTION })
	annualFee!: number;

	@ApiPropertyOptional({ example: 3, nullable: true, description: ANNUAL_FEE_MONTH_DESCRIPTION })
	annualFeeMonth!: number | null;

	@ApiProperty({ example: 400, description: LATE_FEE_DESCRIPTION })
	lateFee!: number;

	@ApiProperty({ example: true, description: AUTO_PAY_OFF_PLANS_DESCRIPTION })
	autoPayOffPlans!: boolean;

	@ApiProperty({
		enum: PartialPngiInterestMode,
		example: "WHOLE_BALANCE",
		description: PARTIAL_PNGI_INTEREST_MODE_DESCRIPTION,
	})
	partialPngiInterestMode!: PartialPngiInterestMode;

	@ApiProperty({
		example: 7000.0,
		description:
			"Available credit: creditLimit - account.balance, uncapped. Negative when over limit. With a credit balance (saldo a favor) it is the limit plus the credit balance, because new charges consume the credit balance first",
	})
	availableCredit!: number;

	@ApiProperty({
		example: 3000.0,
		description:
			"Current account balance, signed (mapped from account.balance): positive = amount owed, negative = credit balance (saldo a favor)",
	})
	currentBalance!: number;

	@ApiProperty({ example: 3000.0, description: "Amount owed on the card: max(balance, 0)" })
	debt!: number;

	@ApiProperty({
		example: 0,
		description:
			"Credit balance (saldo a favor) left by an overpayment: max(-balance, 0). It earns no interest; refund it with POST /credit-cards/:id/credit-balance/refund",
	})
	creditBalance!: number;

	@ApiPropertyOptional({
		example: "2026-11-04T00:00:00.000Z",
		description: "Next payment due date from latest unpaid statement, or null",
	})
	nextPaymentDueDate!: Date | null;

	@ApiProperty({
		example: "2026-11-07T00:00:00.000Z",
		description: "Next upcoming cut date (end of the current billing cycle), computed from cutDay",
	})
	currentCycleCutDate!: Date;

	@ApiProperty({
		example: "2026-11-28T00:00:00.000Z",
		description:
			"Projected payment due date for the current cycle (cutDate + paymentDueDays, adjusted to next business day)",
	})
	currentCyclePaymentDueDate!: Date;

	@ApiProperty({ example: "2026-07-28T20:00:00.000Z", description: "Creation date" })
	createdAt!: Date;

	@ApiProperty({ example: "2026-07-28T20:00:00.000Z", description: "Last update date" })
	updatedAt!: Date;
}

export class CreditCardInfoDto {
	@ApiProperty({
		example: 47000,
		description: "Total available credit: sum of each card's availableCredit",
	})
	totalAvailableCredit!: number;

	@ApiProperty({
		example: 3000,
		description:
			"Sum of 'pago para no generar intereses' from latest unpaid statement of each card",
	})
	totalNoInterestPayment!: number;

	@ApiProperty({
		example: 1500,
		description: "Sum of minimum payments from latest unpaid statement of each card",
	})
	totalMinPayment!: number;

	@ApiProperty({
		example: 53000,
		description:
			"Total debt: sum of each card's debt (max(balance, 0)). A card's credit balance never offsets another card's debt",
	})
	totalDebt!: number;

	@ApiProperty({
		example: 800,
		description: "Sum of each card's credit balance (saldo a favor, max(-balance, 0))",
	})
	totalCreditBalance!: number;

	@ApiProperty({ example: 3, description: "Total count of credit cards" })
	total!: number;
}

export class CreditCardListResponseDto {
	@ApiProperty({
		type: () => [CreditCardResponseDto],
		description: "Credit cards in the current page",
	})
	data!: CreditCardResponseDto[];

	@ApiProperty({
		type: () => CreditCardInfoDto,
		description: "Aggregated totals across all cards (not just this page)",
	})
	info!: CreditCardInfoDto;

	@ApiProperty({ example: 1, description: "Current page number" })
	page!: number;

	@ApiProperty({ example: 10, description: "Items per page" })
	perPage!: number;

	@ApiProperty({ example: 3, description: "Total matching items across all pages" })
	total!: number;

	@ApiProperty({ example: 1, description: "Total pages (ceil(total / perPage))" })
	totalPages!: number;
}

export class QueryCreditCardsDto {
	@ApiPropertyOptional({
		example: "visa",
		description: "Search by credit card name (case-insensitive)",
	})
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	search?: string;

	@ApiPropertyOptional({
		example: "true",
		default: "true",
		description: "Filter by account active state (accepts 'true'/'false')",
	})
	@IsOptional()
	@IsBooleanString()
	isActive?: string;

	@ApiPropertyOptional({
		example: "bank-uuid",
		description: "Filter by associated bank ID",
	})
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	bankId?: string;

	@ApiPropertyOptional({
		example: "true",
		description: "Filter cards that have at least one unpaid statement (accepts 'true'/'false')",
	})
	@IsOptional()
	@IsBooleanString()
	hasUnpaidStatement?: string;

	@ApiPropertyOptional({
		enum: CreditCardSortBy,
		example: "createdAt",
		default: "createdAt",
		description: "Sort field",
	})
	@IsOptional()
	@IsEnum(CreditCardSortBy)
	sortBy?: CreditCardSortBy;

	@ApiPropertyOptional({
		enum: SortOrder,
		example: "desc",
		default: "desc",
		description: "Sort order",
	})
	@IsOptional()
	@IsEnum(SortOrder)
	order?: SortOrder;

	@ApiPropertyOptional({ example: 1, default: 1, minimum: 1, description: "Page number (1-based)" })
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	page?: number;

	@ApiPropertyOptional({
		example: 10,
		default: 10,
		minimum: 1,
		maximum: 100,
		description: "Items per page",
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(100)
	perPage?: number;
}

export class CreditLimitChangeResponseDto {
	@ApiProperty({ example: 50000, description: "Credit limit in force from effectiveAt" })
	creditLimit!: number;

	@ApiProperty({
		example: "2026-12-01T06:00:00.000Z",
		description:
			"Instant the limit took effect. Statements whose cut is at or after it (and before the next change) use this limit for their cut-time figures",
	})
	effectiveAt!: Date;
}
