import { Module } from "@nestjs/common";
import { CardStatementsModule } from "../card-statements/card-statements.module";
import { InstallmentPlansController } from "./installment-plans.controller";
import { InstallmentPlansService } from "./installment-plans.service";

/**
 * Own module (routes under /credit-cards/:id/installment-plans): it needs
 * StatementGenerationService, and CardStatementsModule already imports
 * CreditCardsModule, so living there would create a circular import.
 */
@Module({
	imports: [CardStatementsModule],
	providers: [InstallmentPlansService],
	controllers: [InstallmentPlansController],
})
export class InstallmentPlansModule {}
