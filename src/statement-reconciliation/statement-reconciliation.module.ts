import { Module } from "@nestjs/common";
import { CardStatementsModule } from "../card-statements/card-statements.module";
import { TransactionsModule } from "../transactions/transactions.module";
import { StatementReconciliationController } from "./statement-reconciliation.controller";
import { StatementReconciliationService } from "./statement-reconciliation.service";

/**
 * Reconciliation of card statements against the real bank statements (routes under
 * /card-statements/:id/reconciliation). Own module: adoption re-applies payments with
 * TransactionsService, and TransactionsModule already imports CardStatementsModule.
 */
@Module({
	imports: [CardStatementsModule, TransactionsModule],
	providers: [StatementReconciliationService],
	controllers: [StatementReconciliationController],
})
export class StatementReconciliationModule {}
