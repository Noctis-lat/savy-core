-- AlterTable
ALTER TABLE "installment_plans" ADD COLUMN     "cancelled_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "refunded_plan_id" TEXT;

-- CreateIndex
CREATE INDEX "transactions_refunded_plan_id_idx" ON "transactions"("refunded_plan_id");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_refunded_plan_id_fkey" FOREIGN KEY ("refunded_plan_id") REFERENCES "installment_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
