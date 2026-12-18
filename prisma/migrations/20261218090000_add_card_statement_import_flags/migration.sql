-- AlterTable
ALTER TABLE "card_statements" ADD COLUMN     "is_estimated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_imported" BOOLEAN NOT NULL DEFAULT false;
