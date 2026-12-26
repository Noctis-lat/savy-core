import { Prisma } from "../../generated/prisma/client";
import { creditLimitAt } from "./credit-limit-at.util";

const Decimal = Prisma.Decimal;

describe("creditLimitAt", () => {
	const jan = new Date("2026-01-01T06:00:00.000Z");
	const mar = new Date("2026-03-01T06:00:00.000Z");
	// Unordered on purpose: the helper never relies on the input order
	const changes = [
		{ creditLimit: new Decimal(8000), effectiveAt: mar },
		{ creditLimit: new Decimal(10000), effectiveAt: jan },
	];
	const fallback = new Decimal(99999);

	it("uses the latest change in force at the instant (between changes)", () => {
		expect(creditLimitAt(changes, new Date("2026-02-15T05:59:59.999Z"), fallback).toNumber()).toBe(
			10000,
		);
		expect(creditLimitAt(changes, new Date("2026-04-15T05:59:59.999Z"), fallback).toNumber()).toBe(
			8000,
		);
	});

	it("includes a change effective exactly at the instant", () => {
		expect(creditLimitAt(changes, mar, fallback).toNumber()).toBe(8000);
		expect(creditLimitAt(changes, new Date(mar.getTime() - 1), fallback).toNumber()).toBe(10000);
	});

	it("uses the earliest change for an instant before the first one", () => {
		expect(creditLimitAt(changes, new Date("2025-12-15T05:59:59.999Z"), fallback).toNumber()).toBe(
			10000,
		);
	});

	it("falls back to the card's limit without history", () => {
		expect(creditLimitAt([], mar, fallback)).toBe(fallback);
		expect(creditLimitAt(undefined, mar, fallback)).toBe(fallback);
	});

	it("keeps the last recorded row when two changes share an instant", () => {
		const same = [
			{ creditLimit: new Decimal(5000), effectiveAt: mar },
			{ creditLimit: new Decimal(6000), effectiveAt: mar },
		];
		expect(creditLimitAt(same, mar, fallback).toNumber()).toBe(6000);
	});
});
