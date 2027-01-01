import { Prisma } from "../../generated/prisma/client";

type DecimalLike = Prisma.Decimal | number | string;

const MXN_FORMATTER = new Intl.NumberFormat("en-US", {
	style: "currency",
	currency: "MXN",
	currencyDisplay: "narrowSymbol",
});

/**
 * Round a money amount to whole cents. Money is stored and exchanged as an
 * integer amount of cents, so it never carries decimals (ROUND_HALF_UP).
 */
export const roundMoney = (value: DecimalLike): Prisma.Decimal =>
	new Prisma.Decimal(value).toDecimalPlaces(0);

/** Format an amount of cents for user-facing messages, e.g. 123456 -> "$1,234.56". */
export const formatMoney = (cents: DecimalLike): string =>
	MXN_FORMATTER.format(new Prisma.Decimal(cents).div(100).toNumber());
