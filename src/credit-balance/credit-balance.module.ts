import { Module } from "@nestjs/common";
import { CardStatementsModule } from "../card-statements/card-statements.module";
import { TransactionsModule } from "../transactions/transactions.module";
import { CreditBalanceController } from "./credit-balance.controller";
import { CreditBalanceService } from "./credit-balance.service";

/**
 * Credit balance (saldo a favor) of a credit card (routes under
 * /credit-cards/:id/credit-balance). Own module: the refund records a TRANSFER with
 * TransactionsService and generates statements first, and both TransactionsModule and
 * CardStatementsModule already import CreditCardsModule.
 */
@Module({
	imports: [CardStatementsModule, TransactionsModule],
	providers: [CreditBalanceService],
	controllers: [CreditBalanceController],
})
export class CreditBalanceModule {}
