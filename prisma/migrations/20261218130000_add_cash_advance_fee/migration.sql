-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "parent_transaction_id" TEXT;

-- AlterTable
ALTER TABLE "credit_cards" ADD COLUMN     "cash_advance_fee_rate" DECIMAL(5,4) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "transactions_parent_transaction_id_idx" ON "transactions"("parent_transaction_id");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_parent_transaction_id_fkey" FOREIGN KEY ("parent_transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

