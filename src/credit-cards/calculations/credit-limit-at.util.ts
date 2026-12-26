import { Prisma } from "../../generated/prisma/client";

/** One entry of a card's credit limit history (see the CreditLimitChange model). */
export interface CreditLimitPoint {
	creditLimit: Prisma.Decimal | number;
	effectiveAt: Date;
}

/**
 * Credit limit in force at `instant`: the latest change with effectiveAt <= instant.
 * An instant before the first change uses the earliest one (the history starts at the
 * card's creation, so only a cut generated before it lands there). Without history
 * (defensive) it is `fallback`, the card's current limit. Rows sharing an instant keep
 * the last one in input order, so callers pass them ordered by createdAt.
 */
export function creditLimitAt(
	changes: readonly CreditLimitPoint[] | null | undefined,
	instant: Date,
	fallback: Prisma.Decimal,
): Prisma.Decimal {
	if (!changes || changes.length === 0) {
		return fallback;
	}
	// Stable sort: rows with the same effectiveAt keep their input order
	const ordered = [...changes].sort((a, b) => a.effectiveAt.getTime() - b.effectiveAt.getTime());
	const inForce = ordered.filter((c) => c.effectiveAt.getTime() <= instant.getTime()).at(-1);
	return new Prisma.Decimal((inForce ?? ordered[0]).creditLimit);
}
