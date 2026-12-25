import { Prisma } from "../generated/prisma/client";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

/** One signed debt movement of the average daily balance walk (positive = more debt). */
export interface WalkMovement {
	date: Date;
	delta: Decimal;
	/**
	 * Set when the movement is the refund of an installment plan: it never moves (see
	 * shiftOnTimeCredits).
	 */
	refundedPlanId?: string | null;
}

export interface OnTimeCreditShift {
	/** First instant of the period: shifted credits are re-dated here (day 0 of the walk). */
	periodStart: Date;
	/** Previous cut (exclusive): on-time credits are dated after it. */
	after: Date;
	/** End of the previous statement's due day (inclusive). */
	until: Date;
	/** Opening revolving balance of the walk; the total shift never exceeds it (floored at 0). */
	openingRevolving: Decimal;
}

/**
 * UNPAID_PORTION interest mode (see PartialPngiInterestMode): the credits ("pagos y
 * abonos") dated after the previous cut and up to the end of its due day, the same set
 * the interest trigger sums, are re-dated to the first day of the period, so the walk
 * only accrues interest on the part of the previous balance left unpaid plus the new
 * charges from their own day.
 *
 * Only movements inside the period can move (a due day after the next cut leaves its
 * later credits in the next period's walk). The shifted total is capped at the opening
 * revolving balance: credits are taken oldest first and the one crossing the cap is
 * split, its remainder kept on its own date. Everything else is returned unchanged.
 * The order of the result does not matter: the walk buckets movements by local day.
 *
 * Installment plan refunds (`refundedPlanId` set) are never shifted: the release of the
 * plan's financed principal stays on the refund date, so moving the credit alone would
 * lower the revolving balance without any revolving payment. They keep their own date
 * (the interest trigger still counts them as on time). Ordinary refunds (an INCOME to the
 * card without `refundedPlanId`) are paid back to revolving debt and are shifted like any
 * payment.
 */
export function shiftOnTimeCredits(
	movements: WalkMovement[],
	shift: OnTimeCreditShift,
): WalkMovement[] {
	const isOnTimeCredit = (m: WalkMovement) =>
		m.delta.lt(0) &&
		!m.refundedPlanId &&
		m.date.getTime() > shift.after.getTime() &&
		m.date.getTime() <= shift.until.getTime() &&
		m.date.getTime() >= shift.periodStart.getTime();

	// Shift per movement, oldest credit first, until the cap is used up
	const shifted = new Map<WalkMovement, Decimal>();
	let room = Decimal.max(shift.openingRevolving, 0);
	const credits = movements
		.filter(isOnTimeCredit)
		.sort((a, b) => a.date.getTime() - b.date.getTime());
	for (const credit of credits) {
		const amount = Decimal.min(credit.delta.neg(), room);
		if (amount.lte(0)) {
			break;
		}
		shifted.set(credit, amount);
		room = room.sub(amount);
	}

	return movements.flatMap((m): WalkMovement[] => {
		const amount = shifted.get(m);
		if (!amount) {
			return [m];
		}
		const rest = m.delta.add(amount);
		const moved = { date: shift.periodStart, delta: amount.neg() };
		return rest.isZero() ? [moved] : [moved, { date: m.date, delta: rest }];
	});
}
