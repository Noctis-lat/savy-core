import { Test } from "@nestjs/testing";
import type { Profile } from "../generated/prisma/client";
import { CreditBalanceController } from "./credit-balance.controller";
import { CreditBalanceService } from "./credit-balance.service";

describe("CreditBalanceController", () => {
	let controller: CreditBalanceController;
	let service: { refund: jest.Mock };
	const profile = { id: "profile-1" } as Profile;

	beforeEach(async () => {
		service = {
			refund: jest.fn().mockResolvedValue({ transaction: { id: "tx-1" }, card: { id: "card-1" } }),
		};
		const moduleRef = await Test.createTestingModule({
			controllers: [CreditBalanceController],
			providers: [{ provide: CreditBalanceService, useValue: service }],
		}).compile();
		controller = moduleRef.get(CreditBalanceController);
	});

	it("refunds the credit balance of the card scoped to the current profile", async () => {
		const dto = { amount: 500, destinationAccountId: "acct-debit" };
		await expect(controller.refund("card-1", dto, profile)).resolves.toEqual({
			transaction: { id: "tx-1" },
			card: { id: "card-1" },
		});
		expect(service.refund).toHaveBeenCalledWith("card-1", "profile-1", dto);
	});
});
