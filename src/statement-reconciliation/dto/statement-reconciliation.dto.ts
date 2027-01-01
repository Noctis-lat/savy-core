import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Largest amount of integer cents a Decimal(12, 2) column holds: amounts are stored
 * as whole cents, so the two decimal places are always zero.
 */
export const RECONCILIATION_MAX_AMOUNT = 9999999999;

/** Max length of the free-text notes of a reconciliation. */
export const RECONCILIATION_NOTES_MAX_LENGTH = 500;

/**
 * The real figures of the bank statement for a generated cut. PUT replaces every
 * field: an optional figure left out is cleared.
 */
export class UpsertStatementReconciliationDto {
	@ApiProperty({
		example: 1523050,
		description:
			"Total debt at the cut on the bank statement (saldo deudor total), in integer cents",
	})
	@Type(() => Number)
	@IsInt()
	@Min(-RECONCILIATION_MAX_AMOUNT)
	@Max(RECONCILIATION_MAX_AMOUNT)
	balance!: number;

	@ApiProperty({
		example: 980000,
		description: "Payment to avoid interest on the bank statement (PNGI), in integer cents",
	})
	@Type(() => Number)
	@IsInt()
	@Min(0)
	@Max(RECONCILIATION_MAX_AMOUNT)
	noInterestPayment!: number;

	@ApiProperty({
		example: 65000,
		description: "Minimum payment on the bank statement (at most the PNGI), in integer cents",
	})
	@Type(() => Number)
	@IsInt()
	@Min(0)
	@Max(RECONCILIATION_MAX_AMOUNT)
	minPayment!: number;

	@ApiProperty({
		example: "2026-12-07",
		description:
			"Payment due date on the bank statement (YYYY-MM-DD, after the cut and before the next cut)",
	})
	@Matches(LOCAL_DATE, { message: "paymentDueDate must be YYYY-MM-DD" })
	paymentDueDate!: string;

	@ApiPropertyOptional({
		example: 9890,
		description: "Interest charged on the bank statement, before IVA, in integer cents",
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(0)
	@Max(RECONCILIATION_MAX_AMOUNT)
	interestAmount?: number;

	@ApiPropertyOptional({
		example: 1582,
		description:
			"IVA on the interest charged on the bank statement (requires interestAmount), in integer cents",
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(0)
	@Max(RECONCILIATION_MAX_AMOUNT)
	interestIva?: number;

	@ApiPropertyOptional({
		example: 40600,
		description: "Fees (comisiones) charged on the bank statement, IVA included, in integer cents",
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(0)
	@Max(RECONCILIATION_MAX_AMOUNT)
	fees?: number;

	@ApiPropertyOptional({
		example: "Bank charged a late fee I did not record",
		description: `Free-text notes (max ${RECONCILIATION_NOTES_MAX_LENGTH} characters)`,
	})
	@IsOptional()
	@IsString()
	@MaxLength(RECONCILIATION_NOTES_MAX_LENGTH)
	notes?: string;
}

export class ReconciliationBankFiguresDto {
	@ApiProperty({ example: 1523050, description: "Total debt at the cut (saldo deudor total)" })
	balance!: number;

	@ApiProperty({ example: 980000, description: "Payment to avoid interest (PNGI)" })
	noInterestPayment!: number;

	@ApiProperty({ example: 65000, description: "Minimum payment" })
	minPayment!: number;

	@ApiProperty({
		example: "2026-12-07T06:00:00.000Z",
		description: "Payment due date (start of the local due day in the profile timezone)",
	})
	paymentDueDate!: Date;

	@ApiProperty({
		example: 9890,
		nullable: true,
		type: Number,
		description: "Interest before IVA (null when not entered)",
	})
	interestAmount!: number | null;

	@ApiProperty({
		example: 1582,
		nullable: true,
		type: Number,
		description: "IVA on the interest (null when not entered)",
	})
	interestIva!: number | null;

	@ApiProperty({
		example: 40600,
		nullable: true,
		type: Number,
		description: "Fees, IVA included (null when not entered)",
	})
	fees!: number | null;
}

export class ReconciliationComputedFiguresDto {
	@ApiProperty({ example: 1500000, description: "Statement balance computed by Savy" })
	balance!: number;

	@ApiProperty({ example: 975000, description: "PNGI computed by Savy" })
	noInterestPayment!: number;

	@ApiProperty({ example: 60000, description: "Minimum payment computed by Savy" })
	minPayment!: number;

	@ApiProperty({
		example: "2026-12-07T06:00:00.000Z",
		nullable: true,
		type: Date,
		description: "Payment due date computed by Savy",
	})
	paymentDueDate!: Date | null;

	@ApiProperty({ example: 11472, description: "Interest computed by Savy (IVA included)" })
	interestAmount!: number;
}

export class ReconciliationDifferencesDto {
	@ApiProperty({ example: 23050, description: "Bank balance − computed balance" })
	balance!: number;

	@ApiProperty({ example: 5000, description: "Bank PNGI − computed PNGI" })
	noInterestPayment!: number;

	@ApiProperty({ example: 5000, description: "Bank minimum payment − computed minimum payment" })
	minPayment!: number;

	@ApiProperty({
		example: 0,
		nullable: true,
		type: Number,
		description:
			"Days between the bank due date and the computed one, as local dates of the profile timezone (bank − computed; null when no due date was computed)",
	})
	paymentDueDays!: number | null;

	@ApiProperty({
		example: 0,
		nullable: true,
		type: Number,
		description:
			"(bank interest + bank IVA) − computed interest (IVA included); null when the bank interest was not entered",
	})
	interestAmount!: number | null;
}

export class StatementReconciliationResponseDto {
	@ApiProperty({
		example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
		description: "Reconciliation ID",
	})
	id!: string;

	@ApiProperty({ example: "statement-uuid", description: "Card statement ID" })
	statementId!: string;

	@ApiProperty({ type: () => ReconciliationBankFiguresDto, description: "Bank statement figures" })
	bank!: ReconciliationBankFiguresDto;

	@ApiProperty({
		type: () => ReconciliationComputedFiguresDto,
		description:
			"Snapshot of the figures Savy computed, taken when the bank figures were first recorded; replacing the bank figures keeps it",
	})
	computed!: ReconciliationComputedFiguresDto;

	@ApiProperty({
		type: () => ReconciliationDifferencesDto,
		description: "Per-field differences (bank − computed)",
	})
	differences!: ReconciliationDifferencesDto;

	@ApiProperty({ example: null, nullable: true, type: String, description: "Free-text notes" })
	notes!: string | null;

	@ApiProperty({
		example: false,
		description:
			"Whether the bank PNGI, minimum payment and due date drive the statement (and the next period)",
	})
	isAdopted!: boolean;

	@ApiProperty({
		example: null,
		nullable: true,
		type: Date,
		description: "When the bank figures were adopted (null when not adopted)",
	})
	adoptedAt!: Date | null;

	@ApiProperty({ example: "2026-12-20T18:00:00.000Z", description: "Creation date" })
	createdAt!: Date;

	@ApiProperty({ example: "2026-12-20T18:00:00.000Z", description: "Last update timestamp" })
	updatedAt!: Date;
}
