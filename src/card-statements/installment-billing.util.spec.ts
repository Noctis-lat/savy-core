import { Prisma } from "../generated/prisma/client";
import {
	buildInstallmentDetail,
	formatInstallmentDescription,
	type InstallmentPlanForDetail,
	installmentCharge,
	planRemainingPrincipal,
	splitInstallment,
} from "./installment-billing.util";

const Decimal = Prisma.Decimal;

describe("splitInstallment", () => {
	it("returns the whole mensualidad as principal for MSI", () => {
		const split = splitInstallment({
			type: "MSI",
			monthlyAmount: new Decimal("333.33"),
			purchaseAmount: new Decimal(1000),
			totalMonths: 3,
		});

		expect(split.principal.toFixed(2)).toBe("333.33");
		expect(split.interest.toFixed(2)).toBe("0.00");
	});

	it("separates the MSCI interest component from the principal share", () => {
		const split = splitInstallment({
			type: "MSCI",
			monthlyAmount: new Decimal(560),
			purchaseAmount: new Decimal(6000),
			totalMonths: 12,
		});

		expect(split.principal.toFixed(2)).toBe("500.00");
		expect(split.interest.toFixed(2)).toBe("60.00");
	});

	it("rounds the MSCI interest to cents and keeps principal + interest = mensualidad", () => {
		// 1000 / 3 = 333.333… → interest = 350.00 - 333.333… = 16.666… → 16.67
		const split = splitInstallment({
			type: "MSCI",
			monthlyAmount: new Decimal(350),
			purchaseAmount: new Decimal(1000),
			totalMonths: 3,
		});

		expect(split.interest.toFixed(2)).toBe("16.67");
		expect(split.principal.toFixed(2)).toBe("333.33");
		expect(split.principal.add(split.interest).toFixed(2)).toBe("350.00");
	});

	it("never reports a negative MSCI interest", () => {
		const split = splitInstallment({
			type: "MSCI",
			monthlyAmount: new Decimal("333.33"),
			purchaseAmount: new Decimal(1000),
			totalMonths: 3,
		});

		expect(split.interest.toFixed(2)).toBe("0.00");
		expect(split.principal.toFixed(2)).toBe("333.33");
	});
});

describe("installmentCharge", () => {
	const msci = {
		type: "MSCI" as const,
		monthlyAmount: new Decimal("2142.31"),
		interestRate: new Decimal("0.24"),
		purchaseAmount: new Decimal(12000),
		totalMonths: 6,
	};

	it("FRENCH: bills the schedule row with IVA on top", () => {
		const charge = installmentCharge({ ...msci, amortization: "FRENCH" }, 1);

		expect(charge.amount.toFixed(2)).toBe("2142.31");
		expect(charge.principal.toFixed(2)).toBe("1902.31");
		expect(charge.interest.toFixed(2)).toBe("240.00");
		expect(charge.iva.toFixed(2)).toBe("38.40");
	});

	it("LEGACY_FLAT: keeps the flat split of the stored mensualidad and no IVA", () => {
		const legacy = { ...msci, monthlyAmount: new Decimal(560), purchaseAmount: new Decimal(6000) };
		const charge = installmentCharge(
			{ ...legacy, totalMonths: 12, amortization: "LEGACY_FLAT" },
			3,
		);

		expect(charge.amount.toFixed(2)).toBe("560.00");
		expect(charge.interest.toFixed(2)).toBe("60.00");
		expect(charge.iva.toFixed(2)).toBe("0.00");
	});

	it("bills as LEGACY_FLAT when the amortization is unknown", () => {
		const charge = installmentCharge(msci, 1);

		expect(charge.amount.toFixed(2)).toBe("2142.31");
		expect(charge.iva.toFixed(2)).toBe("0.00");
	});

	it("MSI: the whole mensualidad is principal, even with FRENCH amortization", () => {
		const charge = installmentCharge(
			{ ...msci, type: "MSI", interestRate: null, amortization: "FRENCH" },
			1,
		);

		expect(charge.principal.toFixed(2)).toBe("2142.31");
		expect(charge.interest.toFixed(2)).toBe("0.00");
		expect(charge.iva.toFixed(2)).toBe("0.00");
	});
});

describe("planRemainingPrincipal", () => {
	const msci = {
		type: "MSCI" as const,
		monthlyAmount: new Decimal("2142.31"),
		interestRate: new Decimal("0.24"),
		purchaseAmount: new Decimal(12000),
		totalMonths: 6,
	};

	it("FRENCH: the schedule balance", () => {
		expect(planRemainingPrincipal({ ...msci, amortization: "FRENCH" }, 1).toFixed(2)).toBe(
			"10097.69",
		);
	});

	it("MSI and LEGACY_FLAT: purchase × remaining / total", () => {
		expect(planRemainingPrincipal({ ...msci, amortization: "LEGACY_FLAT" }, 1).toFixed(2)).toBe(
			"10000.00",
		);
		expect(planRemainingPrincipal({ ...msci, type: "MSI" }, 3).toFixed(2)).toBe("6000.00");
	});
});

describe("formatInstallmentDescription", () => {
	it("appends n/total to the purchase description", () => {
		expect(formatInstallmentDescription("Laptop", 2, 12)).toBe("Laptop (2/12)");
	});

	it("falls back to a generic label when the purchase has no description", () => {
		expect(formatInstallmentDescription(null, 1, 3)).toBe("Installment purchase (1/3)");
	});
});

describe("buildInstallmentDetail", () => {
	const purchase = {
		id: "tx-purchase",
		description: "Laptop",
		amount: new Decimal(3000),
		date: new Date(2026, 9, 5),
	};

	function plan(overrides: Partial<InstallmentPlanForDetail> = {}): InstallmentPlanForDetail {
		return {
			type: "MSI",
			status: "ACTIVE",
			totalMonths: 3,
			monthlyAmount: new Decimal(1000),
			transaction: purchase,
			installments: [{ statement: { isPaid: true } }, { statement: { isPaid: false } }],
			...overrides,
		};
	}

	it("summarizes billed, paid and remaining installments of an MSI plan", () => {
		const detail = buildInstallmentDetail(2, plan());

		expect(detail).toEqual({
			number: 2,
			totalInstallments: 3,
			billedInstallments: 2,
			paidInstallments: 1,
			remainingInstallments: 2,
			monthlyAmount: 1000,
			principalAmount: 1000,
			interestAmount: 0,
			ivaAmount: 0,
			remainingAmount: 2000,
			type: "MSI",
			status: "ACTIVE",
			purchase: {
				id: "tx-purchase",
				description: "Laptop",
				amount: 3000,
				date: purchase.date,
			},
		});
	});

	it("splits LEGACY_FLAT MSCI installments into principal and interest, no IVA", () => {
		const detail = buildInstallmentDetail(
			1,
			plan({
				type: "MSCI",
				totalMonths: 12,
				monthlyAmount: new Decimal(560),
				transaction: { ...purchase, amount: new Decimal(6000) },
				installments: [{ statement: { isPaid: false } }],
			}),
		);

		expect(detail.principalAmount).toBe(500);
		expect(detail.interestAmount).toBe(60);
		expect(detail.ivaAmount).toBe(0);
		expect(detail.paidInstallments).toBe(0);
		expect(detail.remainingInstallments).toBe(12);
		expect(detail.remainingAmount).toBe(6000);
	});

	// 12,000 at 24% annual over 6 months, French: payment 2,142.31
	const french = (installments: InstallmentPlanForDetail["installments"]) =>
		plan({
			type: "MSCI",
			amortization: "FRENCH",
			interestRate: new Decimal("0.24"),
			totalMonths: 6,
			monthlyAmount: new Decimal("2142.31"),
			transaction: { ...purchase, amount: new Decimal(12000) },
			installments,
		});

	it("FRENCH MSCI: reads the split and IVA stored on the row", () => {
		const detail = buildInstallmentDetail(
			2,
			french([{ statement: { isPaid: true } }, { statement: { isPaid: false } }]),
			{
				amount: new Decimal("2142.31"),
				installmentInterest: new Decimal("201.95"),
				installmentIva: new Decimal("32.31"),
			},
		);

		expect(detail.monthlyAmount).toBe(2142.31);
		expect(detail.principalAmount).toBe(1940.36);
		expect(detail.interestAmount).toBe(201.95);
		expect(detail.ivaAmount).toBe(32.31);
		// French balance after 1 paid installment, not 12,000 × 5 / 6
		expect(detail.remainingAmount).toBe(10097.69);
	});

	it("FRENCH MSCI: recomputes the schedule row when the row has no stored split", () => {
		const detail = buildInstallmentDetail(1, french([{ statement: { isPaid: false } }]), {
			amount: new Decimal("2142.31"),
			installmentInterest: null,
			installmentIva: null,
		});

		expect(detail.interestAmount).toBe(240);
		expect(detail.ivaAmount).toBe(38.4);
		expect(detail.remainingAmount).toBe(12000);
	});

	it("counts every installment as paid when the plan was PAID_OFF", () => {
		const detail = buildInstallmentDetail(1, plan({ status: "PAID_OFF" }));

		expect(detail.paidInstallments).toBe(3);
		expect(detail.remainingInstallments).toBe(0);
		expect(detail.remainingAmount).toBe(0);
		expect(detail.billedInstallments).toBe(2);
	});

	it("ignores installment rows whose statement link was removed", () => {
		const detail = buildInstallmentDetail(
			1,
			plan({ installments: [{ statement: null }, { statement: { isPaid: true } }] }),
		);

		expect(detail.billedInstallments).toBe(2);
		expect(detail.paidInstallments).toBe(1);
	});

	it.each([
		[true, 4],
		[false, 3],
	])("counts imported installments (imported statement paid: %s)", (isPaid, paid) => {
		const detail = buildInstallmentDetail(
			5,
			plan({
				totalMonths: 12,
				importedMonths: 4,
				transaction: { ...purchase, amount: new Decimal(12000), statement: { isPaid } },
				installments: [{ statement: { isPaid: false } }],
			}),
		);

		expect(detail.billedInstallments).toBe(5);
		expect(detail.paidInstallments).toBe(paid);
		expect(detail.remainingAmount).toBe(((12 - paid) * 12000) / 12);
	});
});
