import { ApiProperty, ApiPropertyOptional, OmitType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
	ArrayMaxSize,
	ArrayMinSize,
	IsArray,
	IsBooleanString,
	IsEnum,
	IsInt,
	IsNotEmpty,
	IsNumber,
	IsOptional,
	IsString,
	IsUrl,
	Max,
	MaxLength,
	Min,
} from "class-validator";

enum RecurringExpenseType {
	SUBSCRIPTION = "SUBSCRIPTION",
	SERVICE = "SERVICE",
	UNCLASSIFIED = "UNCLASSIFIED",
}

enum RecurringExpenseFrequency {
	WEEKLY = "WEEKLY",
	BIWEEKLY = "BIWEEKLY",
	MONTHLY = "MONTHLY",
	YEARLY = "YEARLY",
}

enum RecurringExpenseSortBy {
	name = "name",
	amount = "amount",
	createdAt = "createdAt",
}

enum SortOrder {
	asc = "asc",
	desc = "desc",
}

export class CreateRecurringExpenseDto {
	@ApiProperty({ example: "Netflix", description: "Recurring expense display name" })
	@IsString()
	@IsNotEmpty()
	@MaxLength(100)
	name!: string;

	@ApiProperty({ example: 199.0, description: "Amount charged per billing cycle" })
	@Type(() => Number)
	@IsNumber()
	@Min(0)
	amount!: number;

	@ApiProperty({
		enum: RecurringExpenseFrequency,
		example: "MONTHLY",
		description: "Billing frequency",
	})
	@IsEnum(RecurringExpenseFrequency)
	frequency!: RecurringExpenseFrequency;

	@ApiProperty({
		example: [15],
		description:
			"Billing days. WEEKLY: 1 weekday (1-7). BIWEEKLY: 2 days of month (1-31). MONTHLY: 1 day of month (1-31). YEARLY: 1 day of month (1-31).",
	})
	@IsArray()
	@ArrayMinSize(1)
	@ArrayMaxSize(2)
	@IsInt({ each: true })
	@Min(1, { each: true })
	@Max(31, { each: true })
	billingDays!: number[];

	@ApiPropertyOptional({
		enum: RecurringExpenseType,
		example: "SUBSCRIPTION",
		default: "UNCLASSIFIED",
		description: "Type of recurring expense",
	})
	@IsOptional()
	@IsEnum(RecurringExpenseType)
	type?: RecurringExpenseType;

	@ApiProperty({
		example: "account-uuid",
		description: "Account ID where the expense is charged (payment method)",
	})
	@IsString()
	@IsNotEmpty()
	accountId!: string;

	@ApiPropertyOptional({
		example: "category-uuid",
		description: "Category ID for classifying the generated expense transaction",
	})
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	categoryId?: string;

	@ApiPropertyOptional({
		example: "https://www.netflix.com",
		description: "URL of the service or subscription (optional, for management)",
	})
	@IsOptional()
	@IsString()
	@IsUrl()
	url?: string;

	@ApiPropertyOptional({ example: "#e50914", description: "UI color hex/oklch" })
	@IsOptional()
	@IsString()
	color?: string;

	@ApiPropertyOptional({ example: "play", description: "Icon identifier" })
	@IsOptional()
	@IsString()
	icon?: string;
}

export class UpdateRecurringExpenseDto {
	@ApiPropertyOptional({
		example: "Netflix Premium",
		description: "Recurring expense display name",
	})
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	@MaxLength(100)
	name?: string;

	@ApiPropertyOptional({ example: 299.0, description: "Amount charged per billing cycle" })
	@IsOptional()
	@Type(() => Number)
	@IsNumber()
	@Min(0)
	amount?: number;

	@ApiPropertyOptional({
		enum: RecurringExpenseFrequency,
		example: "MONTHLY",
		description: "Billing frequency",
	})
	@IsOptional()
	@IsEnum(RecurringExpenseFrequency)
	frequency?: RecurringExpenseFrequency;

	@ApiPropertyOptional({
		example: [15],
		description:
			"Billing days. WEEKLY: 1 weekday (1-7). BIWEEKLY: 2 days of month (1-31). MONTHLY: 1 day of month (1-31). YEARLY: 1 day of month (1-31).",
	})
	@IsOptional()
	@IsArray()
	@ArrayMinSize(1)
	@ArrayMaxSize(2)
	@IsInt({ each: true })
	@Min(1, { each: true })
	@Max(31, { each: true })
	billingDays?: number[];

	@ApiPropertyOptional({
		enum: RecurringExpenseType,
		example: "SUBSCRIPTION",
		description: "Type of recurring expense",
	})
	@IsOptional()
	@IsEnum(RecurringExpenseType)
	type?: RecurringExpenseType;

	@ApiPropertyOptional({
		example: "account-uuid",
		description: "Account ID where the expense is charged (payment method)",
	})
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	accountId?: string;

	@ApiPropertyOptional({
		example: "category-uuid",
		description: "Category ID for classifying the generated expense transaction",
	})
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	categoryId?: string;

	@ApiPropertyOptional({
		example: "https://www.netflix.com",
		description: "URL of the service or subscription (optional, for management)",
	})
	@IsOptional()
	@IsString()
	@IsUrl()
	url?: string;

	@ApiPropertyOptional({ example: "#e50914", description: "UI color hex/oklch" })
	@IsOptional()
	@IsString()
	color?: string;

	@ApiPropertyOptional({ example: "play", description: "Icon identifier" })
	@IsOptional()
	@IsString()
	icon?: string;
}

export class RecurringExpenseResponseDto {
	@ApiProperty({
		example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
		description: "Recurring expense ID",
	})
	id!: string;

	@ApiProperty({ example: "profile-uuid", description: "Owner profile ID" })
	profileId!: string;

	@ApiProperty({ example: "Netflix", description: "Recurring expense display name" })
	name!: string;

	@ApiProperty({ example: 199.0, description: "Amount charged per billing cycle" })
	amount!: number;

	@ApiProperty({
		enum: RecurringExpenseFrequency,
		example: "MONTHLY",
		description: "Billing frequency",
	})
	frequency!: RecurringExpenseFrequency;

	@ApiProperty({
		example: [15],
		description:
			"Billing days. WEEKLY: 1 weekday (1-7). BIWEEKLY: 2 days of month (1-31). MONTHLY: 1 day of month (1-31). YEARLY: 1 day of month (1-31).",
	})
	billingDays!: number[];

	@ApiProperty({
		enum: RecurringExpenseType,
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
		example: "category-uuid",
		description: "Category ID for classifying the generated expense transaction",
	})
	categoryId!: string | null;

	@ApiPropertyOptional({
		example: "https://www.netflix.com",
		description: "URL of the service or subscription",
	})
	url!: string | null;

	@ApiPropertyOptional({ example: "#e50914", description: "UI color" })
	color!: string | null;

	@ApiPropertyOptional({ example: "play", description: "Icon identifier" })
	icon!: string | null;

	@ApiProperty({ example: true, description: "Whether the recurring expense is active" })
	isActive!: boolean;

	@ApiProperty({ example: "2026-10-02T18:32:59.000Z", description: "Creation date" })
	createdAt!: Date;

	@ApiProperty({ example: "2026-10-02T18:32:59.000Z", description: "Last update date" })
	updatedAt!: Date;
}

export class QueryRecurringExpensesDto {
	@ApiPropertyOptional({
		enum: RecurringExpenseType,
		example: "SUBSCRIPTION",
		description: "Filter by recurring expense type",
	})
	@IsOptional()
	@IsEnum(RecurringExpenseType)
	type?: RecurringExpenseType;

	@ApiPropertyOptional({
		example: "true",
		description: 'Filter by active state (accepts "true"/"false"). Defaults to true.',
	})
	@IsOptional()
	@IsBooleanString()
	isActive?: string;

	@ApiPropertyOptional({
		enum: RecurringExpenseSortBy,
		example: "createdAt",
		default: "createdAt",
		description: "Sort field",
	})
	@IsOptional()
	@IsEnum(RecurringExpenseSortBy)
	sortBy?: RecurringExpenseSortBy;

	@ApiPropertyOptional({
		enum: SortOrder,
		example: "desc",
		default: "desc",
		description: "Sort order",
	})
	@IsOptional()
	@IsEnum(SortOrder)
	order?: SortOrder;

	@ApiPropertyOptional({
		example: "netflix",
		description: "Case-insensitive search by name (substring match)",
	})
	@IsOptional()
	@IsString()
	search?: string;

	@ApiPropertyOptional({
		example: 1,
		default: 1,
		minimum: 1,
		description: "Page number (1-based)",
	})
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

export class CreateRecurringByTypeDto extends OmitType(CreateRecurringExpenseDto, ["type"]) {}

export class UpdateRecurringByTypeDto extends OmitType(UpdateRecurringExpenseDto, ["type"]) {}

export class QueryRecurringByTypeDto {
	@ApiPropertyOptional({
		example: "true",
		description: 'Filter by active state (accepts "true"/"false"). Defaults to true.',
	})
	@IsOptional()
	@IsBooleanString()
	isActive?: string;

	@ApiPropertyOptional({
		enum: RecurringExpenseSortBy,
		example: RecurringExpenseSortBy.createdAt,
		default: RecurringExpenseSortBy.createdAt,
		description: "Sort field",
	})
	@IsOptional()
	@IsEnum(RecurringExpenseSortBy)
	sortBy?: RecurringExpenseSortBy;

	@ApiPropertyOptional({
		enum: SortOrder,
		example: SortOrder.desc,
		default: SortOrder.desc,
		description: "Sort order",
	})
	@IsOptional()
	@IsEnum(SortOrder)
	order?: SortOrder;

	@ApiPropertyOptional({
		example: "netflix",
		description: "Case-insensitive search by name (substring match)",
	})
	@IsOptional()
	@IsString()
	search?: string;

	@ApiPropertyOptional({
		example: 1,
		default: 1,
		minimum: 1,
		description: "Page number (1-based)",
	})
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

export class RecurringByTypeInfoDto {
	@ApiProperty({
		example: 5,
		description: "Count of items matching the active filters for this type",
	})
	total!: number;

	@ApiProperty({
		example: 1200,
		description:
			"Monthly-normalized sum of amounts across all filtered items (weekly x4.33, biweekly x2, monthly x1, yearly /12), in cents rounded to whole cents",
	})
	totalEstimated!: number;
}

export class RecurringByTypeListResponseDto {
	@ApiProperty({
		type: () => [RecurringExpenseResponseDto],
		description: "Items in the current page",
	})
	data!: RecurringExpenseResponseDto[];

	@ApiProperty({
		type: () => RecurringByTypeInfoDto,
		description: "Totals across all filtered items (not just this page)",
	})
	info!: RecurringByTypeInfoDto;

	@ApiProperty({ example: 1, description: "Current page number" })
	page!: number;

	@ApiProperty({ example: 10, description: "Items per page" })
	perPage!: number;

	@ApiProperty({ example: 1, description: "Total matching items across all pages" })
	total!: number;

	@ApiProperty({ example: 1, description: "Total pages (ceil(total / perPage))" })
	totalPages!: number;
}

enum PriceChangeDirection {
	UP = "UP",
	DOWN = "DOWN",
}

export class RecurringExpensesSummaryTypeDto {
	@ApiProperty({
		enum: RecurringExpenseType,
		example: "SUBSCRIPTION",
		description: "Recurring expense type",
	})
	type!: RecurringExpenseType;

	@ApiProperty({ example: 4, description: "Number of active recurring expenses of this type" })
	count!: number;

	@ApiProperty({
		example: 79600,
		description:
			"Monthly cost in cents (weekly x4.33, biweekly x2, monthly x1, yearly /12), rounded to whole cents",
	})
	monthly!: number;

	@ApiProperty({
		example: 955200,
		description:
			"Annual cost in cents (weekly x52, biweekly x24, monthly x12, yearly x1), rounded to whole cents",
	})
	annual!: number;
}

export class RecurringExpensesSummaryTotalDto {
	@ApiProperty({ example: 9, description: "Number of active recurring expenses" })
	count!: number;

	@ApiProperty({
		example: 300000,
		description: "Monthly cost of all active recurring expenses in cents, rounded to whole cents",
	})
	monthly!: number;

	@ApiProperty({
		example: 3600000,
		description: "Annual cost of all active recurring expenses in cents, rounded to whole cents",
	})
	annual!: number;
}

export class RecurringExpensePriceChangeDto {
	@ApiProperty({ example: "recurring-expense-uuid", description: "Recurring expense ID" })
	recurringExpenseId!: string;

	@ApiProperty({ example: "Netflix", description: "Recurring expense display name" })
	name!: string;

	@ApiProperty({
		enum: RecurringExpenseType,
		example: "SUBSCRIPTION",
		description: "Recurring expense type",
	})
	type!: RecurringExpenseType;

	@ApiProperty({ example: 19900, description: "Amount in cents charged before the change" })
	previousAmount!: number;

	@ApiProperty({ example: 21900, description: "Amount in cents charged since the change" })
	newAmount!: number;

	@ApiProperty({
		example: "2026-12-15",
		description: "Calendar day (YYYY-MM-DD) of the first charge with the new amount",
	})
	changedOn!: string;

	@ApiProperty({
		example: 10.1,
		description: "Change relative to the previous amount, in percent with 1 decimal",
	})
	percentChange!: number;

	@ApiProperty({
		enum: PriceChangeDirection,
		example: "UP",
		description: "Whether the amount went up or down",
	})
	direction!: PriceChangeDirection;
}

export class RecurringExpensesSummaryResponseDto {
	@ApiProperty({
		type: () => [RecurringExpensesSummaryTypeDto],
		description: "Cost per type, always in the order SUBSCRIPTION, SERVICE, UNCLASSIFIED",
	})
	byType!: RecurringExpensesSummaryTypeDto[];

	@ApiProperty({
		type: () => RecurringExpensesSummaryTotalDto,
		description: "Cost of all active recurring expenses",
	})
	total!: RecurringExpensesSummaryTotalDto;

	@ApiProperty({
		example: 2000000,
		nullable: true,
		type: Number,
		description:
			"Estimated monthly income in cents from the active income sources; null when there are none",
	})
	estimatedMonthlyIncome!: number | null;

	@ApiProperty({
		example: 0.15,
		nullable: true,
		type: Number,
		description:
			"Share of the estimated monthly income taken by the monthly cost (0.15 = 15%), 4 decimals; null when there is no income",
	})
	incomeShare!: number | null;

	@ApiProperty({
		type: () => [RecurringExpensePriceChangeDto],
		description: "Recent price changes of active recurring expenses, newest first",
	})
	priceChanges!: RecurringExpensePriceChangeDto[];
}
