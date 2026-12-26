import { Body, Controller, Delete, Get, Param, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import {
	ApiErrorResponse,
	ApiMessageResponse,
	ApiSuccessResponse,
} from "../common/decorators/api-response.decorator";
import type { Profile } from "../generated/prisma/client";
import {
	StatementReconciliationResponseDto,
	UpsertStatementReconciliationDto,
} from "./dto/statement-reconciliation.dto";
import { StatementReconciliationService } from "./statement-reconciliation.service";

/**
 * Reconciliation of a card statement against the real bank statement, under the
 * card statement routes. `:id` is the CardStatement id.
 */
@ApiTags("card-statements")
@ApiBearerAuth()
@Controller("card-statements/:id/reconciliation")
export class StatementReconciliationController {
	constructor(private readonly reconciliationService: StatementReconciliationService) {}

	@Get()
	@ApiOperation({
		summary:
			"Get the bank figures recorded for a statement, the computed snapshot and their differences",
	})
	@ApiSuccessResponse(200, StatementReconciliationResponseDto, "Returns the reconciliation")
	@ApiErrorResponse(401, "Unauthorized")
	@ApiErrorResponse(404, "Card statement or reconciliation not found")
	@ApiErrorResponse(500, "Internal server error")
	async findOne(@Param("id") id: string, @CurrentUser() profile: Profile) {
		return this.reconciliationService.findOne(id, profile.id, profile.timezone);
	}

	@Put()
	@ApiOperation({
		summary:
			"Record or replace the real bank figures of a generated statement (the statement balance is never adjusted)",
	})
	@ApiSuccessResponse(
		200,
		StatementReconciliationResponseDto,
		"Returns the reconciliation with its differences",
	)
	@ApiErrorResponse(
		400,
		"Validation error, statement not reconcilable (inactive, imported or not generated), due date outside the cycle or figures adopted",
	)
	@ApiErrorResponse(401, "Unauthorized")
	@ApiErrorResponse(404, "Card statement not found")
	@ApiErrorResponse(500, "Internal server error")
	async upsert(
		@Param("id") id: string,
		@CurrentUser() profile: Profile,
		@Body() dto: UpsertStatementReconciliationDto,
	) {
		return this.reconciliationService.upsert(id, profile.id, dto, profile.timezone);
	}

	@Delete()
	@ApiOperation({ summary: "Delete the bank figures recorded for a statement" })
	@ApiMessageResponse(200, "Statement reconciliation deleted")
	@ApiErrorResponse(400, "The bank figures are adopted: undo the adoption first")
	@ApiErrorResponse(401, "Unauthorized")
	@ApiErrorResponse(404, "Card statement or reconciliation not found")
	@ApiErrorResponse(500, "Internal server error")
	async remove(@Param("id") id: string, @CurrentUser() profile: Profile) {
		await this.reconciliationService.remove(id, profile.id);
		return { message: "Statement reconciliation deleted" };
	}
}
