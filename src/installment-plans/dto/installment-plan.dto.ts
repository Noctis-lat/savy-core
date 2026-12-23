import { ApiProperty } from "@nestjs/swagger";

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

	@ApiProperty({ example: 12000, description: "Amount of the purchase (financed principal)" })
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

	@ApiProperty({ example: 1134.72, description: "Mensualidad of the plan (IVA apart)" })
	monthlyAmount!: number;

	@ApiProperty({
		example: 0.24,
		nullable: true,
		type: Number,
		description: "MSCI annual interest rate as a decimal (0.24 = 24%); null for MSI",
	})
	interestRate!: number | null;

	@ApiProperty({
		example: 9161.42,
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
}
