import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
	IsDateString,
	IsNotEmpty,
	IsNumber,
	IsOptional,
	IsPositive,
	IsString,
	MaxLength,
} from "class-validator";

export class RefundCreditBalanceDto {
	@ApiProperty({
		example: 1200.5,
		description:
			"Amount to refund (> 0, 2 decimals). Cannot exceed the card's credit balance (saldo a favor)",
	})
	@Type(() => Number)
	@IsNumber({ maxDecimalPlaces: 2 })
	@IsPositive()
	amount!: number;

	@ApiProperty({
		example: "account-uuid",
		description: "Active DEBIT or CASH account of the user that receives the money",
	})
	@IsString()
	@IsNotEmpty()
	destinationAccountId!: string;

	@ApiPropertyOptional({
		example: "2026-12-26T12:00:00.000Z",
		description:
			"Refund date (defaults to now). After the last statement cut and not after today in the profile timezone",
	})
	@IsOptional()
	@IsDateString()
	date?: string;

	@ApiPropertyOptional({
		example: "Credit balance refund",
		description: 'Description of the transfer (defaults to "Credit balance refund")',
	})
	@IsOptional()
	@IsString()
	@MaxLength(200)
	description?: string;
}

export class CreditBalanceRefundTransactionDto {
	@ApiProperty({ example: "transaction-uuid", description: "ID of the TRANSFER" })
	id!: string;

	@ApiProperty({ example: "card-account-uuid", description: "Card account (origin)" })
	accountId!: string;

	@ApiProperty({ example: "account-uuid", description: "Account that received the money" })
	destinationAccountId!: string;

	@ApiProperty({ example: "TRANSFER", enum: ["TRANSFER"], description: "Always TRANSFER" })
	type!: string;

	@ApiProperty({ example: 1200.5, description: "Refunded amount" })
	amount!: number;

	@ApiProperty({
		example: "Credit balance refund",
		nullable: true,
		type: String,
		description: "Description of the transfer",
	})
	description!: string | null;

	@ApiProperty({ example: "2026-12-26T12:00:00.000Z", description: "Refund date" })
	date!: Date;

	@ApiProperty({ example: "2026-12-26T12:00:05.000Z", description: "Creation date" })
	createdAt!: Date;
}

export class CreditBalanceCardSummaryDto {
	@ApiProperty({ example: "card-uuid", description: "Credit card ID" })
	id!: string;

	@ApiProperty({
		example: -300,
		description: "Card account balance after the refund, signed (negative = credit balance)",
	})
	currentBalance!: number;

	@ApiProperty({ example: 0, description: "Amount owed: max(balance, 0)" })
	debt!: number;

	@ApiProperty({ example: 300, description: "Credit balance left: max(-balance, 0)" })
	creditBalance!: number;

	@ApiProperty({
		example: 10300,
		description: "creditLimit - balance, uncapped (includes the credit balance left)",
	})
	availableCredit!: number;
}

export class CreditBalanceRefundResponseDto {
	@ApiProperty({
		type: () => CreditBalanceRefundTransactionDto,
		description: "TRANSFER from the card account to the destination account",
	})
	transaction!: CreditBalanceRefundTransactionDto;

	@ApiProperty({
		type: () => CreditBalanceCardSummaryDto,
		description: "Card figures after the refund",
	})
	card!: CreditBalanceCardSummaryDto;
}
