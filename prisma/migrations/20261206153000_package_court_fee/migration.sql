-- Per-session court rental (cost + athlete price component). Discount applies to court only.
ALTER TABLE "PackageDraft" ADD COLUMN "courtFee" INTEGER NOT NULL DEFAULT 0;