import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsDateString, IsInt, IsOptional, IsPositive, IsString, MaxLength } from "class-validator";

export class InstallmentPlanResponseDto {
	@ApiProperty({ example: "plan-uuid", description: "Installment plan ID" })
	id!: string;

	@ApiProperty({
		example: "transaction-uuid",
		description: "ID of the purchase transaction financed by the plan",
	})
	purchaseTransactionId!: string;

	@ApiProperty({
		example: "Laptop",
		nullable: true,
		type: String,
		description: "Description of the purchase",
	})
	description!: string | null;

	@ApiProperty({ example: "2026-10-05T18:00:00.000Z", description: "Date of the purchase" })
	purchaseDate!: Date;

	@ApiProperty({
		example: 1200000,
		description: "Amount of the purchase (financed principal), in integer cents",
	})
	purchaseAmount!: number;

	@ApiProperty({
		example: "MSCI",
		enum: ["MSI", "MSCI"],
		description: "MSI (meses sin intereses) or MSCI (meses con intereses)",
	})
	type!: string;

	@ApiProperty({
		example: "FRENCH",
		enum: ["FRENCH", "LEGACY_FLAT"],
		nullable: true,
		description: "MSCI amortization method; null for MSI plans (no interest)",
	})
	amortization!: string | null;

	@ApiProperty({
		example: "ACTIVE",
		enum: ["ACTIVE", "COMPLETED", "CANCELLED", "PAID_OFF"],
		description: "Plan status",
	})
	status!: string;

	@ApiProperty({ example: 12, description: "Total number of installments" })
	totalMonths!: number;

	@ApiProperty({
		example: 3,
		description:
			"Installments billed so far, including the ones billed by the bank before the card was registered",
	})
	billedInstallments!: number;

	@ApiProperty({ example: 9, description: "Installments not billed yet" })
	remainingInstallments!: number;

	@ApiProperty({
		example: 113472,
		description: "Mensualidad of the plan (IVA apart), in integer cents",
	})
	monthlyAmount!: number;

	@ApiProperty({
		example: 0.24,
		nullable: true,
		type: Number,
		description: "MSCI annual interest rate as a decimal (0.24 = 24%); null for MSI",
	})
	interestRate!: number | null;

	@ApiProperty({
		example: 916142,
		description:
			"Principal not billed yet: the amount billed at the next cut when the payoff is requested (unaccrued MSCI interest is not charged)",
	})
	remainingPrincipal!: number;

	@ApiProperty({
		example: null,
		nullable: true,
		type: Date,
		description:
			"When the early payoff was requested; the next cut bills the remaining principal as the final installment. null when not requested",
	})
	payoffRequestedAt!: Date | null;

	@ApiProperty({
		example: 0,
		description:
			"Sum of the refunds recorded against the purchase. Below purchaseAmount they are credits to the card and the plan keeps billing",
	})
	refundedAmount!: number;

	@ApiProperty({
		example: null,
		nullable: true,
		type: Date,
		description:
			"CANCELLED plans: effective date of the cancellation (the refund that completed the purchase amount). null otherwise",
	})
	cancelledAt!: Date | null;
}

export class CreateInstallmentPlanRefundDto {
	@ApiProperty({
		example: 1200000,
		description:
			"Refunded amount in cents (integer > 0). Cumulative refunds cannot exceed the purchase amount; reaching it cancels the plan",
	})
	@Type(() => Number)
	@IsInt()
	@IsPositive()
	amount!: number;

	@ApiPropertyOptional({
		example: "2026-11-03T12:00:00.000Z",
		description:
			"Refund date (defaults to now). After the last statement cut, not in the future and not before the purchase",
	})
	@IsOptional()
	@IsDateString()
	date?: string;

	@ApiPropertyOptional({
		example: "Laptop (refund)",
		description: 'Description of the credit (defaults to "<purchase description> (refund)")',
	})
	@IsOptional()
	@IsString()
	@MaxLength(200)
	description?: string;
}

export class InstallmentPlanRefundDto {
	@ApiProperty({ example: "transaction-uuid", description: "ID of the refund transaction" })
	id!: string;

	@ApiProperty({ example: "account-uuid", description: "Card account credited by the refund" })
	accountId!: string;

	@ApiProperty({ example: "INCOME", enum: ["INCOME"], description: "Always INCOME" })
	type!: string;

	@ApiProperty({ example: 1200000, description: "Refunded amount in integer cents" })
	amount!: number;

	@ApiProperty({
		example: "Laptop (refund)",
		nullable: true,
		type: String,
		description: "Description of the credit",
	})
	description!: string | null;

	@ApiProperty({ example: "2026-11-03T12:00:00.000Z", description: "Refund date" })
	date!: Date;

	@ApiProperty({
		example: "plan-uuid",
		description: "Installment plan whose purchase was refunded",
	})
	refundedPlanId!: string;

	@ApiProperty({
		example: null,
		nullable: true,
		type: String,
		description: "Statement the refund was linked to at its cut (null until the next cut)",
	})
	statementId!: string | null;

	@ApiProperty({ example: "2026-11-03T12:00:05.000Z", description: "Creation date" })
	createdAt!: Date;
}

export class InstallmentPlanRefundResponseDto {
	@ApiProperty({
		type: InstallmentPlanRefundDto,
		description: "INCOME recorded on the card account, linked to the plan by refundedPlanId",
	})
	refund!: InstallmentPlanRefundDto;

	@ApiProperty({
		type: InstallmentPlanResponseDto,
		description: "The plan after the refund: CANCELLED when the purchase is fully refunded",
	})
	plan!: InstallmentPlanResponseDto;
}
