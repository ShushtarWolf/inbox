-- IB-90: coach city is optional; avoid defaulting every coach to Tehran in the product layer.
ALTER TABLE "Coach" ALTER COLUMN "city" DROP NOT NULL;