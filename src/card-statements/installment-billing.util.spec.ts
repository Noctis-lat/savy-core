import { Prisma } from "../generated/prisma/client";
import {
	buildInstallmentDetail,
	formatInstallmentDescription,
	type InstallmentPlanForDetail,
	installmentCharge,
	isPayoffDue,
	payoffCharge,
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

	it("rounds the MSCI interest to whole cents and keeps principal + interest = mensualidad", () => {
		// Cents: 100000 / 3 = 33333.33… → interest = 35000 - 33333.33… = 1666.66… → 1667
		const split = splitInstallment({
			type: "MSCI",
			monthlyAmount: new Decimal(35000),
			purchaseAmount: new Decimal(100000),
			totalMonths: 3,
		});

		expect(split.interest.toNumber()).toBe(1667);
		expect(split.principal.toNumber()).toBe(33333);
		expect(split.principal.add(split.interest).toNumber()).toBe(35000);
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
		monthlyAmount: new Decimal(214231),
		interestRate: new Decimal("0.24"),
		purchaseAmount: new Decimal(1200000),
		totalMonths: 6,
	};

	it("FRENCH: bills the schedule row with IVA on top", () => {
		const charge = installmentCharge({ ...msci, amortization: "FRENCH" }, 1);

		expect(charge.amount.toFixed(2)).toBe("214231.00");
		expect(charge.principal.toFixed(2)).toBe("190231.00");
		expect(charge.interest.toFixed(2)).toBe("24000.00");
		expect(charge.iva.toFixed(2)).toBe("3840.00");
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

		expect(charge.amount.toFixed(2)).toBe("214231.00");
		expect(charge.iva.toFixed(2)).toBe("0.00");
	});

	it("MSI: the whole mensualidad is principal, even with FRENCH amortization", () => {
		const charge = installmentCharge(
			{ ...msci, type: "MSI", interestRate: null, amortization: "FRENCH" },
			1,
		);

		expect(charge.principal.toFixed(2)).toBe("214231.00");
		expect(charge.interest.toFixed(2)).toBe("0.00");
		expect(charge.iva.toFixed(2)).toBe("0.00");
	});
});

describe("planRemainingPrincipal", () => {
	const msci = {
		type: "MSCI" as const,
		monthlyAmount: new Decimal(214231),
		interestRate: new Decimal("0.24"),
		purchaseAmount: new Decimal(1200000),
		totalMonths: 6,
	};

	it("FRENCH: the schedule balance", () => {
		expect(planRemainingPrincipal({ ...msci, amortization: "FRENCH" }, 1).toFixed(2)).toBe(
			"1009769.00",
		);
	});

	it("MSI and LEGACY_FLAT: purchase × remaining / total", () => {
		expect(planRemainingPrincipal({ ...msci, amortization: "LEGACY_FLAT" }, 1).toFixed(2)).toBe(
			"1000000.00",
		);
		expect(planRemainingPrincipal({ ...msci, type: "MSI" }, 3).toFixed(2)).toBe("600000.00");
	});
});

describe("payoffCharge", () => {
	const msci = {
		type: "MSCI" as const,
		monthlyAmount: new Decimal(214231),
		interestRate: new Decimal("0.24"),
		purchaseAmount: new Decimal(1200000),
		totalMonths: 6,
	};

	function expectPrincipalOnly(charge: ReturnType<typeof payoffCharge>, principal: string) {
		expect(charge.amount.toFixed(2)).toBe(principal);
		expect(charge.principal.toFixed(2)).toBe(principal);
		expect(charge.interest.toFixed(2)).toBe("0.00");
		expect(charge.iva.toFixed(2)).toBe("0.00");
	}

	it("MSI: the principal not billed yet", () => {
		const charge = payoffCharge(
			{ ...msci, type: "MSI", interestRate: null, monthlyAmount: new Decimal(1000) },
			2,
		);
		expectPrincipalOnly(charge, "800000.00");
	});

	it("LEGACY_FLAT MSCI: the linear remaining principal, no flat interest", () => {
		const charge = payoffCharge({ ...msci, amortization: "LEGACY_FLAT" }, 3);
		expectPrincipalOnly(charge, "600000.00");
	});

	it("FRENCH MSCI: the schedule balance, unaccrued interest and IVA not charged", () => {
		const charge = payoffCharge({ ...msci, amortization: "FRENCH" }, 1);
		expectPrincipalOnly(charge, "1009769.00");
	});

	it("imported plan: counts the installments billed before registration", () => {
		// 12 months of 1,000, 4 imported + 2 billed here = 6 billed
		const charge = payoffCharge(
			{
				type: "MSI",
				monthlyAmount: new Decimal(1000),
				purchaseAmount: new Decimal(12000),
				totalMonths: 12,
			},
			6,
		);
		expectPrincipalOnly(charge, "6000.00");
	});

	it("rounds the linear remaining principal to whole cents", () => {
		// Cents: 100000 × 2 / 3 = 66666.66… → 66667
		const charge = payoffCharge(
			{
				type: "MSI",
				monthlyAmount: new Decimal(33333),
				purchaseAmount: new Decimal(100000),
				totalMonths: 3,
			},
			1,
		);
		expectPrincipalOnly(charge, "66667.00");
	});
});

describe("isPayoffDue", () => {
	const cut = new Date(2026, 10, 15, 23, 59, 59, 999);

	it("is due for an ACTIVE plan requested on or before the cut", () => {
		expect(isPayoffDue({ status: "ACTIVE", payoffRequestedAt: new Date(2026, 10, 3) }, cut)).toBe(
			true,
		);
		expect(isPayoffDue({ status: "ACTIVE", payoffRequestedAt: cut }, cut)).toBe(true);
	});

	it("is not due for a request placed after the cut, none, or a plan no longer ACTIVE", () => {
		const after = new Date(cut.getTime() + 1);
		expect(isPayoffDue({ status: "ACTIVE", payoffRequestedAt: after }, cut)).toBe(false);
		expect(isPayoffDue({ status: "ACTIVE", payoffRequestedAt: null }, cut)).toBe(false);
		expect(isPayoffDue({ status: "ACTIVE" }, cut)).toBe(false);
		expect(isPayoffDue({ status: "PAID_OFF", payoffRequestedAt: new Date(2026, 10, 3) }, cut)).toBe(
			false,
		);
	});
});

describe("formatInstallmentDescription", () => {
	it("appends n/total to the purchase description", () => {
		expect(formatInstallmentDescription("Laptop", 2, 12)).toBe("Laptop (2/12)");
	});

	it("marks the final installment of an early payoff", () => {
		expect(formatInstallmentDescription("Laptop", 12, 12, true)).toBe("Laptop (12/12, payoff)");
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

	it("describes each row of a catch-up cut that billed several installments of one plan", () => {
		// 1/6 paid; 2/6, 3/6 and 4/6 billed together on one unpaid statement after a reopen
		const unpaid = { statement: { isPaid: false } };
		const caughtUp = plan({
			totalMonths: 6,
			transaction: { ...purchase, amount: new Decimal(6000) },
			installments: [
				{ statement: { isPaid: true }, installmentNumber: 1 },
				{ ...unpaid, installmentNumber: 2 },
				{ ...unpaid, installmentNumber: 3 },
				{ ...unpaid, installmentNumber: 4 },
			],
		});

		const details = [2, 3, 4].map((n) => buildInstallmentDetail(n, caughtUp));

		expect(details.map((d) => d.number)).toEqual([2, 3, 4]);
		for (const d of details) {
			expect(d).toMatchObject({
				billedInstallments: 4,
				paidInstallments: 1,
				remainingInstallments: 5,
				monthlyAmount: 1000,
				remainingAmount: 5000,
			});
		}
		// Once that statement is paid, every row it billed counts as paid
		const paid = plan({
			...caughtUp,
			installments: caughtUp.installments.map((i) => ({ ...i, statement: { isPaid: true } })),
		});
		expect(buildInstallmentDetail(4, paid)).toMatchObject({
			paidInstallments: 4,
			remainingInstallments: 2,
			remainingAmount: 2000,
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

	// 1,200,000 cents at 24% annual over 6 months, French: payment 214,231 cents
	const french = (installments: InstallmentPlanForDetail["installments"]) =>
		plan({
			type: "MSCI",
			amortization: "FRENCH",
			interestRate: new Decimal("0.24"),
			totalMonths: 6,
			monthlyAmount: new Decimal(214231),
			transaction: { ...purchase, amount: new Decimal(1200000) },
			installments,
		});

	it("FRENCH MSCI: reads the split and IVA stored on the row", () => {
		const detail = buildInstallmentDetail(
			2,
			french([{ statement: { isPaid: true } }, { statement: { isPaid: false } }]),
			{
				amount: new Decimal(214231),
				installmentInterest: new Decimal(20195),
				installmentIva: new Decimal(3231),
			},
		);

		expect(detail.monthlyAmount).toBe(214231);
		expect(detail.principalAmount).toBe(194036);
		expect(detail.interestAmount).toBe(20195);
		expect(detail.ivaAmount).toBe(3231);
		// French balance after 1 paid installment, not 1,200,000 × 5 / 6
		expect(detail.remainingAmount).toBe(1009769);
	});

	it("FRENCH MSCI: recomputes the schedule row when the row has no stored split", () => {
		const detail = buildInstallmentDetail(1, french([{ statement: { isPaid: false } }]), {
			amount: new Decimal(214231),
			installmentInterest: null,
			installmentIva: null,
		});

		expect(detail.interestAmount).toBe(24000);
		expect(detail.ivaAmount).toBe(3840);
		expect(detail.remainingAmount).toBe(1200000);
	});

	it("counts every installment as paid when the plan was PAID_OFF", () => {
		const detail = buildInstallmentDetail(1, plan({ status: "PAID_OFF" }));

		expect(detail.paidInstallments).toBe(3);
		expect(detail.remainingInstallments).toBe(0);
		expect(detail.remainingAmount).toBe(0);
		expect(detail.billedInstallments).toBe(2);
	});

	it("CANCELLED plan: keeps the billed and paid counts and owes nothing more", () => {
		const detail = buildInstallmentDetail(2, plan({ status: "CANCELLED" }));

		expect(detail).toMatchObject({
			billedInstallments: 2,
			paidInstallments: 1,
			remainingInstallments: 0,
			remainingAmount: 0,
			monthlyAmount: 1000,
			status: "CANCELLED",
		});
	});

	it("early payoff row: bills the rest as principal and closes every installment left", () => {
		// 12 × 1,000: installments 1-3 billed and paid, then the payoff row (12/12) of 9,000
		const installments = [1, 2, 3].map((n) => ({
			installmentNumber: n,
			statement: { isPaid: true },
		}));
		const payoffRow = { installmentNumber: 12, statement: { isPaid: false } };
		const paidOff = plan({
			status: "PAID_OFF",
			totalMonths: 12,
			transaction: { ...purchase, amount: new Decimal(12000) },
			installments: [...installments, payoffRow],
		});
		const row = {
			amount: new Decimal(9000),
			installmentInterest: new Decimal(0),
			installmentIva: new Decimal(0),
		};

		const unpaid = buildInstallmentDetail(12, paidOff, row);
		expect(unpaid).toMatchObject({
			number: 12,
			totalInstallments: 12,
			billedInstallments: 12,
			paidInstallments: 3,
			remainingInstallments: 9,
			monthlyAmount: 9000,
			principalAmount: 9000,
			interestAmount: 0,
			ivaAmount: 0,
			remainingAmount: 9000,
			status: "PAID_OFF",
		});

		const paid = buildInstallmentDetail(
			12,
			{
				...paidOff,
				installments: [...installments, { ...payoffRow, statement: { isPaid: true } }],
			},
			row,
		);
		expect(paid.paidInstallments).toBe(12);
		expect(paid.remainingInstallments).toBe(0);
		expect(paid.remainingAmount).toBe(0);
	});

	it("early payoff row of an imported plan closes the installments left after the imported ones", () => {
		const detail = buildInstallmentDetail(
			12,
			plan({
				status: "PAID_OFF",
				totalMonths: 12,
				importedMonths: 4,
				transaction: { ...purchase, amount: new Decimal(12000), statement: { isPaid: true } },
				installments: [
					{ installmentNumber: 5, statement: { isPaid: true } },
					{ installmentNumber: 12, statement: { isPaid: true } },
				],
			}),
			{
				amount: new Decimal(7000),
				installmentInterest: new Decimal(0),
				installmentIva: new Decimal(0),
			},
		);

		expect(detail.billedInstallments).toBe(12);
		expect(detail.paidInstallments).toBe(12);
		expect(detail.remainingAmount).toBe(0);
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
