import { Test } from "@nestjs/testing";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import type { Profile } from "../generated/prisma/client";
import { UpsertStatementReconciliationDto } from "./dto/statement-reconciliation.dto";
import { StatementReconciliationController } from "./statement-reconciliation.controller";
import { StatementReconciliationService } from "./statement-reconciliation.service";

describe("StatementReconciliationController", () => {
	let controller: StatementReconciliationController;
	let service: {
		findOne: jest.Mock;
		upsert: jest.Mock;
		remove: jest.Mock;
		adopt: jest.Mock;
		undoAdopt: jest.Mock;
	};
	const profile = { id: "profile-1", timezone: "America/Mexico_City" } as Profile;
	const dto = {
		balance: 100,
		noInterestPayment: 100,
		minPayment: 10,
		paymentDueDate: "2026-11-05",
	};

	beforeEach(async () => {
		service = {
			findOne: jest.fn().mockResolvedValue({ id: "rec-1" }),
			upsert: jest.fn().mockResolvedValue({ id: "rec-1" }),
			remove: jest.fn().mockResolvedValue(undefined),
			adopt: jest.fn().mockResolvedValue({ id: "rec-1", isAdopted: true }),
			undoAdopt: jest.fn().mockResolvedValue({ id: "rec-1", isAdopted: false }),
		};
		const moduleRef = await Test.createTestingModule({
			controllers: [StatementReconciliationController],
			providers: [{ provide: StatementReconciliationService, useValue: service }],
		}).compile();
		controller = moduleRef.get(StatementReconciliationController);
	});

	it("reads the reconciliation with the profile and its timezone", async () => {
		await expect(controller.findOne("stmt-1", profile)).resolves.toEqual({ id: "rec-1" });
		expect(service.findOne).toHaveBeenCalledWith("stmt-1", "profile-1", "America/Mexico_City");
	});

	it("records the bank figures in the profile timezone", async () => {
		await controller.upsert("stmt-1", profile, dto);
		expect(service.upsert).toHaveBeenCalledWith("stmt-1", "profile-1", dto, "America/Mexico_City");
	});

	it("adopts and restores the bank figures in the profile timezone", async () => {
		await controller.adopt("stmt-1", profile);
		await controller.undoAdopt("stmt-1", profile);
		expect(service.adopt).toHaveBeenCalledWith("stmt-1", "profile-1", "America/Mexico_City");
		expect(service.undoAdopt).toHaveBeenCalledWith("stmt-1", "profile-1", "America/Mexico_City");
	});

	it("deletes the reconciliation and returns a message", async () => {
		await expect(controller.remove("stmt-1", profile)).resolves.toEqual({
			message: "Statement reconciliation deleted",
		});
		expect(service.remove).toHaveBeenCalledWith("stmt-1", "profile-1");
	});
});

describe("UpsertStatementReconciliationDto validation", () => {
	const valid = { balance: -50, noInterestPayment: 0, minPayment: 0, paymentDueDate: "2026-11-05" };
	const errorsOf = async (body: object) =>
		(
			await validate(plainToInstance(UpsertStatementReconciliationDto, body), {
				whitelist: true,
				forbidNonWhitelisted: true,
			})
		).map((e) => e.property);

	it("accepts a negative balance (saldo a favor) and omitted optional figures", async () => {
		expect(await errorsOf(valid)).toEqual([]);
	});

	it("rejects malformed dates, negative payments, fractional cents and long notes", async () => {
		expect(await errorsOf({ ...valid, paymentDueDate: "05/11/2026" })).toEqual(["paymentDueDate"]);
		expect(await errorsOf({ ...valid, noInterestPayment: -1 })).toEqual(["noInterestPayment"]);
		expect(await errorsOf({ ...valid, fees: 1.234 })).toEqual(["fees"]);
		for (const field of [
			"balance",
			"noInterestPayment",
			"minPayment",
			"interestAmount",
			"interestIva",
			"fees",
		]) {
			expect(await errorsOf({ ...valid, [field]: 1523.5 })).toEqual([field]);
		}
		expect(await errorsOf({ ...valid, notes: "x".repeat(501) })).toEqual(["notes"]);
	});

	it("bounds every amount to the integer cents a Decimal(12, 2) holds", async () => {
		const max = 9999999999;
		const atBound = {
			balance: -max,
			noInterestPayment: max,
			minPayment: max,
			paymentDueDate: "2026-11-05",
			interestAmount: max,
			interestIva: max,
			fees: max,
		};
		expect(await errorsOf(atBound)).toEqual([]);
		const fields = ["balance", "noInterestPayment", "minPayment", "interestAmount", "interestIva"];
		for (const field of [...fields, "fees"]) {
			expect(await errorsOf({ ...atBound, [field]: 10000000000 })).toEqual([field]);
		}
		expect(await errorsOf({ ...atBound, balance: -10000000000 })).toEqual(["balance"]);
	});
});
