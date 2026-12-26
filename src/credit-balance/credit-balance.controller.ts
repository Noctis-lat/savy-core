import { Body, Controller, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import { ApiErrorResponse, ApiSuccessResponse } from "../common/decorators/api-response.decorator";
import type { Profile } from "../generated/prisma/client";
import { CreditBalanceService } from "./credit-balance.service";
import { CreditBalanceRefundResponseDto, RefundCreditBalanceDto } from "./dto/credit-balance.dto";

/**
 * Credit balance (saldo a favor) of a credit card, under the credit card routes. `:id`
 * is the CreditCard id, like every other /credit-cards/:id route.
 */
@ApiTags("credit-cards")
@ApiBearerAuth()
@Controller("credit-cards/:id/credit-balance")
export class CreditBalanceController {
	constructor(private readonly creditBalanceService: CreditBalanceService) {}

	@Post("refund")
	@ApiOperation({
		summary:
			"Refund the card's credit balance (saldo a favor) to a DEBIT or CASH account: a TRANSFER out of the card, dated now, with no cash-advance fee or interest",
	})
	@ApiSuccessResponse(
		201,
		CreditBalanceRefundResponseDto,
		"Returns the TRANSFER and the card figures after the refund",
	)
	@ApiErrorResponse(
		400,
		"Amount above the credit balance, destination not an active DEBIT/CASH account, inactive card, or a non-whitelisted field such as date (the refund is always dated now)",
	)
	@ApiErrorResponse(401, "Unauthorized")
	@ApiErrorResponse(404, "Credit card or destination account not found")
	@ApiErrorResponse(500, "Internal server error")
	async refund(
		@Param("id") id: string,
		@Body() dto: RefundCreditBalanceDto,
		@CurrentUser() profile: Profile,
	) {
		return this.creditBalanceService.refund(id, profile.id, dto);
	}
}
