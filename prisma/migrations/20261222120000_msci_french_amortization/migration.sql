-- CreateEnum
CREATE TYPE "InstallmentAmortization" AS ENUM ('FRENCH', 'LEGACY_FLAT');

-- AlterTable
ALTER TABLE "installment_plans" ADD COLUMN     "amortization" "InstallmentAmortization" NOT NULL DEFAULT 'FRENCH';

-- Existing MSCI plans keep the flat formula they were created and billed with
UPDATE "installment_plans" SET "amortization" = 'LEGACY_FLAT' WHERE "type" = 'MSCI';

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "installment_interest" DECIMAL(12,2),
ADD COLUMN     "installment_iva" DECIMAL(12,2);
