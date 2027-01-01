import { Test } from "@nestjs/testing";
import type { Profile } from "../generated/prisma/client";
import { InstallmentPlansController } from "./installment-plans.controller";
import { InstallmentPlansService } from "./installment-plans.service";

describe("InstallmentPlansController", () => {
	let controller: InstallmentPlansController;
	let service: {
		findActive: jest.Mock;
		requestPayoff: jest.Mock;
		cancelPayoff: jest.Mock;
		recordRefund: jest.Mock;
	};
	const profile = { id: "profile-1", timezone: "America/Mexico_City" } as Profile;

	beforeEach(async () => {
		service = {
			findActive: jest.fn().mockResolvedValue([]),
			requestPayoff: jest.fn().mockResolvedValue({ id: "plan-1" }),
			cancelPayoff: jest.fn().mockResolvedValue({ id: "plan-1" }),
			recordRefund: jest.fn().mockResolvedValue({ refund: { id: "tx-9" }, plan: { id: "plan-1" } }),
		};
		const moduleRef = await Test.createTestingModule({
			controllers: [InstallmentPlansController],
			providers: [{ provide: InstallmentPlansService, useValue: service }],
		}).compile();
		controller = moduleRef.get(InstallmentPlansController);
	});

	it("lists the card's plans scoped to the current profile", async () => {
		await controller.findActive("card-1", profile);
		expect(service.findActive).toHaveBeenCalledWith("card-1", "profile-1");
	});

	it("requests the payoff of a plan of the card", async () => {
		await expect(controller.requestPayoff("card-1", "plan-1", profile)).resolves.toEqual({
			id: "plan-1",
		});
		expect(service.requestPayoff).toHaveBeenCalledWith("card-1", "plan-1", "profile-1");
	});

	it("cancels the payoff request of a plan of the card", async () => {
		await controller.cancelPayoff("card-1", "plan-1", profile);
		expect(service.cancelPayoff).toHaveBeenCalledWith("card-1", "plan-1", "profile-1");
	});

	it("records a refund of a plan of the card", async () => {
		const dto = { amount: 500, description: "Partial refund" };
		await controller.recordRefund("card-1", "plan-1", dto, profile);
		expect(service.recordRefund).toHaveBeenCalledWith(
			"card-1",
			"plan-1",
			"profile-1",
			dto,
			profile.timezone,
		);
	});
});
