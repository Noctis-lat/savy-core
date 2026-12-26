import { Module } from "@nestjs/common";
import { StatementReconciliationController } from "./statement-reconciliation.controller";
import { StatementReconciliationService } from "./statement-reconciliation.service";

/** Reconciliation of card statements against the real bank statements. */
@Module({
	providers: [StatementReconciliationService],
	controllers: [StatementReconciliationController],
})
export class StatementReconciliationModule {}
