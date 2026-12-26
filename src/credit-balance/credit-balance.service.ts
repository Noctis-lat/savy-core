import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { StatementGenerationService } from "../card-statements/statement-generation.service";
import { splitLiabilityBalance } from "../common/utils/net-worth.util";
import { endOfLocalDay, resolveTimeZone, toLocalDate } from "../common/utils/timezone.util";
import type { Transaction } from "../generated/prisma/client";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { UserTransactionType } from "../transactions/dto/transaction.dto";
import { TransactionsService } from "../transactions/transactions.service";
import type {
	CreditBalanceCardSummaryDto,
	CreditBalanceRefundResponseDto,
	CreditBalanceRefundTransactionDto,
	RefundCreditBalanceDto,
} from "./dto/credit-balance.dto";

const Decimal = Prisma.Decimal;

/** Default description of the refund TRANSFER. */
const DEFAULT_DESCRIPTION = "Credit balance refund";

/** Account types that can receive the refunded money. */
const DESTINATION_TYPES = ["DEBIT", "CASH"];

/**
 * Credit balance (saldo a favor) of a credit card: the negative card balance left by
 * an overpayment. It is the customer's own money at 0%: new charges consume it first
 * (statement math already handles it) and the customer can ask for it back.
 */
@Injectable()
export class CreditBalanceService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly statementGeneration: StatementGenerationService,
		private readonly transactions: TransactionsService,
	) {}

	/**
	 * Refunds up to the card's credit balance to a DEBIT/CASH account of the user as a
	 * TRANSFER out of the card, recorded through TransactionsService so balances,
	 * cash-advance rules and statements stay consistent. Because the amount never
	 * exceeds the credit balance, nothing is drawn from the credit line: no cash-advance
	 * fee and no cash-advance interest.
	 *
	 * Generates the card's missing statements and locks the card account row first, so
	 * interest or fees of a passed cut are posted and the balance cannot change before
	 * the transfer is applied.
	 */
	async refund(
		cardId: string,
		profileId: string,
		dto: RefundCreditBalanceDto,
	): Promise<CreditBalanceRefundResponseDto> {
		return this.prisma.$transaction(async (tx) => {
			const card = await tx.creditCard.findFirst({
				where: { id: cardId, account: { profileId } },
				select: {
					id: true,
					accountId: true,
					isActive: true,
					creditLimit: true,
					account: { select: { profile: { select: { timezone: true } } } },
				},
			});
			if (!card) {
				throw new NotFoundException("Credit card not found");
			}
			if (!card.isActive) {
				throw new BadRequestException(
					"The credit balance of an inactive card cannot be refunded. Reactivate the card first",
				);
			}
			await this.assertDestination(tx, dto.destinationAccountId, profileId);

			await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${card.accountId} FOR UPDATE`;
			await this.statementGeneration.generateForAccount(tx, card.accountId);

			const now = new Date(Date.now());
			const date = dto.date ? new Date(dto.date) : now;
			const timeZone = resolveTimeZone(card.account.profile?.timezone);
			await this.assertRefundDate(tx, card.id, date, now, timeZone);

			const before = await tx.account.findUniqueOrThrow({
				where: { id: card.accountId },
				select: { balance: true },
			});
			const { creditInFavor } = splitLiabilityBalance(before.balance);
			if (new Decimal(dto.amount).gt(creditInFavor)) {
				throw new BadRequestException(
					`The refund cannot exceed the card's credit balance: at most ${new Decimal(creditInFavor).toFixed(2)} can be refunded`,
				);
			}

			const transaction = await this.transactions.createWithin(tx, profileId, {
				type: UserTransactionType.TRANSFER,
				accountId: card.accountId,
				destinationAccountId: dto.destinationAccountId,
				amount: dto.amount,
				date: date.toISOString(),
				description: dto.description || DEFAULT_DESCRIPTION,
			});

			const after = await tx.account.findUniqueOrThrow({
				where: { id: card.accountId },
				select: { balance: true },
			});
			return {
				transaction: toTransactionDto(transaction, dto.destinationAccountId),
				card: toCardSummary(card.id, card.creditLimit, after.balance),
			};
		});
	}

	private async assertDestination(
		tx: Prisma.TransactionClient,
		accountId: string,
		profileId: string,
	): Promise<void> {
		const destination = await tx.account.findFirst({
			where: { id: accountId, profileId },
			select: { type: true, isActive: true },
		});
		if (!destination) {
			throw new NotFoundException("Destination account not found");
		}
		if (!DESTINATION_TYPES.includes(destination.type)) {
			throw new BadRequestException(
				`The credit balance can only be refunded to a DEBIT or CASH account, got ${destination.type}`,
			);
		}
		if (!destination.isActive) {
			throw new BadRequestException("The destination account is inactive");
		}
	}

	/**
	 * The refund lands in the open period: after the last generated cut (frozen
	 * statements never change) and not after the end of today in the profile timezone.
	 */
	private async assertRefundDate(
		tx: Prisma.TransactionClient,
		cardId: string,
		date: Date,
		now: Date,
		timeZone: string,
	): Promise<void> {
		const endOfToday = endOfLocalDay(toLocalDate(now, timeZone), timeZone);
		if (date.getTime() > endOfToday.getTime()) {
			throw new BadRequestException("The refund date cannot be after today");
		}
		const lastCut = await tx.cardStatement.findFirst({
			where: { creditCardId: cardId, isActive: true },
			orderBy: { periodEnd: "desc" },
			select: { periodEnd: true },
		});
		if (lastCut && date.getTime() <= lastCut.periodEnd.getTime()) {
			throw new BadRequestException(
				`The refund date must be after the last statement cut (${lastCut.periodEnd.toISOString()})`,
			);
		}
	}
}

function toTransactionDto(
	transaction: Transaction,
	destinationAccountId: string,
): CreditBalanceRefundTransactionDto {
	return {
		id: transaction.id,
		accountId: transaction.accountId,
		destinationAccountId: transaction.destinationAccountId ?? destinationAccountId,
		type: transaction.type,
		amount: new Decimal(transaction.amount).toNumber(),
		description: transaction.description,
		date: transaction.date,
		createdAt: transaction.createdAt,
	};
}

function toCardSummary(
	id: string,
	creditLimit: Prisma.Decimal,
	balance: Prisma.Decimal,
): CreditBalanceCardSummaryDto {
	const { debt, creditInFavor } = splitLiabilityBalance(balance);
	const signed = new Decimal(balance).toDecimalPlaces(2).toNumber();
	return {
		id,
		currentBalance: signed === 0 ? 0 : signed,
		debt,
		creditBalance: creditInFavor,
		availableCredit: new Decimal(creditLimit).sub(balance).toDecimalPlaces(2).toNumber(),
	};
}
