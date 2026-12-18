-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "applied_commissions" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "applied_installments" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "applied_interest" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "applied_principal" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "applied_statement_id" TEXT;

-- AlterTable
ALTER TABLE "installment_plans" ADD COLUMN     "paid_off_by_transaction_id" TEXT;

-- CreateIndex
CREATE INDEX "transactions_applied_statement_id_idx" ON "transactions"("applied_statement_id");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_applied_statement_id_fkey" FOREIGN KEY ("applied_statement_id") REFERENCES "card_statements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_paid_off_by_transaction_id_fkey" FOREIGN KEY ("paid_off_by_transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

