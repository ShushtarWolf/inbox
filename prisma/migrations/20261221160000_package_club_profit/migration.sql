-- Fixed per-session club profit on class packages. Existing rows stay 0 so old seat prices do not change.
ALTER TABLE "PackageDraft" ADD COLUMN "clubProfit" INTEGER NOT NULL DEFAULT 0;
