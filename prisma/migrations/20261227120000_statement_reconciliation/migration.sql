-- CreateTable
CREATE TABLE "statement_reconciliations" (
    "id" TEXT NOT NULL,
    "statement_id" TEXT NOT NULL,
    "bank_balance" DECIMAL(12,2) NOT NULL,
    "bank_no_interest_payment" DECIMAL(12,2) NOT NULL,
    "bank_min_payment" DECIMAL(12,2) NOT NULL,
    "bank_payment_due_date" TIMESTAMP(3) NOT NULL,
    "bank_interest_amount" DECIMAL(12,2),
    "bank_interest_iva" DECIMAL(12,2),
    "bank_fees" DECIMAL(12,2),
    "notes" TEXT,
    "computed_balance" DECIMAL(12,2) NOT NULL,
    "computed_no_interest_payment" DECIMAL(12,2) NOT NULL,
    "computed_min_payment" DECIMAL(12,2) NOT NULL,
    "computed_payment_due_date" TIMESTAMP(3),
    "computed_interest_amount" DECIMAL(12,2) NOT NULL,
    "adopted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "statement_reconciliations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "statement_reconciliations_statement_id_key" ON "statement_reconciliations"("statement_id");

-- AddForeignKey
ALTER TABLE "statement_reconciliations" ADD CONSTRAINT "statement_reconciliations_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "card_statements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

