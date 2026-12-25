-- AlterTable
ALTER TABLE "credit_cards" ADD COLUMN     "auto_pay_off_plans" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "installment_plans" ADD COLUMN     "missed_installments" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "paid_off_at" TIMESTAMP(3);

-- Backfill: automatic payoffs take effect on the date of the PAYMENT that stamped them
UPDATE "installment_plans" p
SET "paid_off_at" = t."date"
FROM "transactions" t
WHERE p."status" = 'PAID_OFF'
  AND p."paid_off_by_transaction_id" = t."id";

-- Backfill: requested payoffs take effect at the cut that billed them, the date of their
-- final INSTALLMENT row (numbered total_months, dated on the cut). A payoff closed without
-- a row (nothing left to bill) keeps paid_off_at null: its remaining principal is 0, so the
-- updated_at fallback never releases anything.
UPDATE "installment_plans" p
SET "paid_off_at" = (
  SELECT MAX(t."date")
  FROM "transactions" t
  WHERE t."installment_plan_id" = p."id"
    AND t."type" = 'INSTALLMENT'
    AND t."installment_number" = p."total_months"
)
WHERE p."status" = 'PAID_OFF'
  AND p."paid_off_by_transaction_id" IS NULL
  AND p."payoff_requested_at" IS NOT NULL;
