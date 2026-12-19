-- AlterTable
ALTER TABLE "credit_cards" ADD COLUMN     "annual_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "annual_fee_month" INTEGER,
ADD COLUMN     "late_fee" DECIMAL(12,2) NOT NULL DEFAULT 0;

