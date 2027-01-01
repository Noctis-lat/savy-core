import { Body, Controller, Get, Param, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import {
	ApiArraySuccessResponse,
	ApiErrorResponse,
	ApiSuccessResponse,
} from "../common/decorators/api-response.decorator";
import type { Profile } from "../generated/prisma/client";
import {
	CreateInstallmentPlanRefundDto,
	InstallmentPlanRefundResponseDto,
	InstallmentPlanResponseDto,
} from "./dto/installment-plan.dto";
import { InstallmentPlansService } from "./installment-plans.service";

/**
 * Installment plans of a credit card, under the credit card routes. `:id` is the
 * CreditCard id, like every other /credit-cards/:id route.
 */
@ApiTags("credit-cards")
@ApiBearerAuth()
@Controller("credit-cards/:id/installment-plans")
export class InstallmentPlansController {
	constructor(private readonly installmentPlansService: InstallmentPlansService) {}

	@Get()
	@ApiOperation({
		summary: "List the active installment plans (MSI/MSCI) of a credit card",
	})
	@ApiArraySuccessResponse(
		200,
		InstallmentPlanResponseDto,
		"Returns the active plans with their remaining principal (payoff amount)",
	)
	@ApiErrorResponse(401, "Unauthorized")
	@ApiErrorResponse(404, "Credit card not found")
	@ApiErrorResponse(500, "Internal server error")
	async findActive(@Param("id") id: string, @CurrentUser() profile: Profile) {
		return this.installmentPlansService.findActive(id, profile.id);
	}

	@Patch(":planId/pay-off")
	@ApiOperation({
		summary:
			"Request the early payoff of an installment plan: the next cut bills its remaining principal as the final installment",
	})
	@ApiSuccessResponse(
		200,
		InstallmentPlanResponseDto,
		"Returns the plan with payoffRequestedAt set",
	)
	@ApiErrorResponse(
		400,
		"Plan not active, payoff already requested, no remaining principal or inactive card",
	)
	@ApiErrorResponse(401, "Unauthorized")
	@ApiErrorResponse(404, "Credit card or installment plan not found")
	@ApiErrorResponse(500, "Internal server error")
	async requestPayoff(
		@Param("id") id: string,
		@Param("planId") planId: string,
		@CurrentUser() profile: Profile,
	) {
		return this.installmentPlansService.requestPayoff(id, planId, profile.id);
	}

	@Patch(":planId/cancel-pay-off")
	@ApiOperation({
		summary: "Cancel a pending payoff request before the next cut bills it",
	})
	@ApiSuccessResponse(
		200,
		InstallmentPlanResponseDto,
		"Returns the plan with payoffRequestedAt cleared",
	)
	@ApiErrorResponse(400, "No payoff requested or the payoff was already billed")
	@ApiErrorResponse(401, "Unauthorized")
	@ApiErrorResponse(404, "Credit card or installment plan not found")
	@ApiErrorResponse(500, "Internal server error")
	async cancelPayoff(
		@Param("id") id: string,
		@Param("planId") planId: string,
		@CurrentUser() profile: Profile,
	) {
		return this.installmentPlansService.cancelPayoff(id, planId, profile.id);
	}

	@Post(":planId/refunds")
	@ApiOperation({
		summary:
			"Record a refund (devolución) of an installment purchase: partial refunds are credits to the card; reaching the purchase amount cancels the plan",
	})
	@ApiSuccessResponse(
		201,
		InstallmentPlanRefundResponseDto,
		"Returns the INCOME recorded on the card and the plan (CANCELLED when fully refunded)",
	)
	@ApiErrorResponse(
		400,
		"Plan not active, refunds above the purchase amount, date on or before the last cut, in the future or before the purchase, or inactive card",
	)
	@ApiErrorResponse(401, "Unauthorized")
	@ApiErrorResponse(404, "Credit card or installment plan not found")
	@ApiErrorResponse(500, "Internal server error")
	async recordRefund(
		@Param("id") id: string,
		@Param("planId") planId: string,
		@Body() dto: CreateInstallmentPlanRefundDto,
		@CurrentUser() profile: Profile,
	) {
		return this.installmentPlansService.recordRefund(id, planId, profile.id, dto, profile.timezone);
	}
}
