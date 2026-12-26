import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ScheduleModule } from "@nestjs/schedule";
import { LoggerModule } from "nestjs-pino";
import { AccountsModule } from "./accounts/accounts.module";
import { AuthModule } from "./auth/auth.module";
import { JwtAuthGuard } from "./auth/jwt-auth.guard";
import { BanksModule } from "./banks/banks.module";
import { BudgetsModule } from "./budgets/budgets.module";
import { CardStatementsModule } from "./card-statements/card-statements.module";
import { CategoriesModule } from "./categories/categories.module";
import { HttpExceptionFilter } from "./common/filters/http-exception.filter";
import { ResponseInterceptor } from "./common/interceptors/response.interceptor";
import { CreditBalanceModule } from "./credit-balance/credit-balance.module";
import { CreditCardsModule } from "./credit-cards/credit-cards.module";
import { DashboardModule } from "./dashboard/dashboard.module";
import { IncomeGenerationModule } from "./income-generation/income-generation.module";
import { IncomeSourcesModule } from "./income-sources/income-sources.module";
import { InstallmentPlansModule } from "./installment-plans/installment-plans.module";
import { LoansModule } from "./loans/loans.module";
import { PrismaModule } from "./prisma/prisma.module";
import { ProfilesModule } from "./profiles/profiles.module";
import { RecurringExpensesModule } from "./recurring-expenses/recurring-expenses.module";
import { SavingsGoalsModule } from "./savings-goals/savings-goals.module";
import { StatementReconciliationModule } from "./statement-reconciliation/statement-reconciliation.module";
import { TransactionsModule } from "./transactions/transactions.module";

@Module({
	imports: [
		ConfigModule.forRoot({
			isGlobal: true,
		}),
		ScheduleModule.forRoot(),
		LoggerModule.forRoot({
			pinoHttp: {
				transport:
					process.env.NODE_ENV !== "production"
						? { target: "pino-pretty", options: { colorize: true } }
						: undefined,
			},
		}),
		PrismaModule,
		AuthModule,
		ProfilesModule,
		AccountsModule,
		BanksModule,
		CategoriesModule,
		IncomeSourcesModule,
		TransactionsModule,
		SavingsGoalsModule,
		BudgetsModule,
		CreditCardsModule,
		CardStatementsModule,
		InstallmentPlansModule,
		CreditBalanceModule,
		StatementReconciliationModule,
		LoansModule,
		DashboardModule,
		RecurringExpensesModule,
		IncomeGenerationModule,
	],
	providers: [
		{
			provide: APP_GUARD,
			useClass: JwtAuthGuard,
		},
		{
			provide: APP_INTERCEPTOR,
			useClass: ResponseInterceptor,
		},
		{
			provide: APP_FILTER,
			useClass: HttpExceptionFilter,
		},
	],
})
export class AppModule {}
