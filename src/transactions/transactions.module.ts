import { Module } from "@nestjs/common";
import { CardStatementsModule } from "../card-statements/card-statements.module";
import { CreditCardsModule } from "../credit-cards/credit-cards.module";
import { TransactionsController } from "./transactions.controller";
import { TransactionsService } from "./transactions.service";

@Module({
	imports: [CreditCardsModule, CardStatementsModule],
	providers: [TransactionsService],
	controllers: [TransactionsController],
	exports: [TransactionsService],
})
export class TransactionsModule {}
