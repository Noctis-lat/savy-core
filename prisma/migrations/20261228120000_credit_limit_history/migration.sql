-- CreateTable
CREATE TABLE "credit_limit_changes" (
    "id" TEXT NOT NULL,
    "credit_card_id" TEXT NOT NULL,
    "credit_limit" DECIMAL(12,2) NOT NULL,
    "effective_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_limit_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "credit_limit_changes_credit_card_id_effective_at_idx" ON "credit_limit_changes"("credit_card_id", "effective_at");

-- AddForeignKey
ALTER TABLE "credit_limit_changes" ADD CONSTRAINT "credit_limit_changes_credit_card_id_fkey" FOREIGN KEY ("credit_card_id") REFERENCES "credit_cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed: every existing card starts its history with its current limit, effective at
-- the card's creation (the past limit is unknown, so the current one is assumed).
INSERT INTO "credit_limit_changes" ("id", "credit_card_id", "credit_limit", "effective_at")
SELECT gen_random_uuid()::text, "id", "credit_limit", "created_at"
FROM "credit_cards";
