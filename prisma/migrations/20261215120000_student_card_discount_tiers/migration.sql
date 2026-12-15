-- CreateEnum
CREATE TYPE "StudentCardTier" AS ENUM ('CLUB_UNIVERSITY', 'OTHER_UNIVERSITIES');

-- AlterTable
ALTER TABLE "DiscountProgram" ADD COLUMN "studentCardTier" "StudentCardTier";

-- Backfill legacy single student program as club-university tier.
UPDATE "DiscountProgram"
SET "studentCardTier" = 'CLUB_UNIVERSITY'
WHERE "verificationKind" = 'STUDENT' AND "studentCardTier" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "DiscountProgram_clubId_studentCardTier_key" ON "DiscountProgram"("clubId", "studentCardTier");