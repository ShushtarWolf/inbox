-- CreateEnum
CREATE TYPE "PackageSeatKind" AS ENUM ('OPEN', 'STUDENT');

-- AlterTable
ALTER TABLE "PackageBooking" ADD COLUMN "seatKind" "PackageSeatKind" NOT NULL DEFAULT 'OPEN';

-- CreateIndex
CREATE INDEX "PackageBooking_packageId_seatKind_idx" ON "PackageBooking"("packageId", "seatKind");
