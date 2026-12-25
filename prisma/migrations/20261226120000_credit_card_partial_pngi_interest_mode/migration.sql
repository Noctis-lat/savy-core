-- CreateEnum
CREATE TYPE "PartialPngiInterestMode" AS ENUM ('WHOLE_BALANCE', 'UNPAID_PORTION');

-- AlterTable
ALTER TABLE "credit_cards" ADD COLUMN     "partial_pngi_interest_mode" "PartialPngiInterestMode" NOT NULL DEFAULT 'WHOLE_BALANCE';
