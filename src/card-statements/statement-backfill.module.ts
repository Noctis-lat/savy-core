import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { CreditCardsModule } from "../credit-cards/credit-cards.module";
import { PrismaModule } from "../prisma/prisma.module";
import { TransactionsModule } from "../transactions/transactions.module";
import { CardStatementsModule } from "./card-statements.module";
import { StatementBackfillService } from "./statement-backfill.service";

/**
 * Standalone module for scripts/backfill-card-statements.ts. It imports only what
 * the backfill needs: no ScheduleModule (the hourly income/expense crons never
 * start), no HTTP server, guards or auth.
 */
@Module({
	imports: [
		ConfigModule.forRoot({ isGlobal: true }),
		PrismaModule,
		CreditCardsModule,
		CardStatementsModule,
		TransactionsModule,
	],
	providers: [StatementBackfillService],
	exports: [StatementBackfillService],
})
export class StatementBackfillModule {}
