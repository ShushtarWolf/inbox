-- Reserve gift codes until payment settles; ledger reversals without cascade delete.

ALTER TYPE "GiftVoucherCodeStatus" ADD VALUE IF NOT EXISTS 'RESERVED';

ALTER TABLE "PlatformMarketingLedgerEntry" ADD COLUMN IF NOT EXISTS "reversedAt" TIMESTAMP(3);

ALTER TABLE "PlatformMarketingLedgerEntry" DROP CONSTRAINT IF EXISTS "PlatformMarketingLedgerEntry_paymentId_fkey";
ALTER TABLE "PlatformMarketingLedgerEntry"
  ADD CONSTRAINT "PlatformMarketingLedgerEntry_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PlatformMarketingLedgerEntry" DROP CONSTRAINT IF EXISTS "PlatformMarketingLedgerEntry_giftVoucherCodeId_fkey";
ALTER TABLE "PlatformMarketingLedgerEntry"
  ADD CONSTRAINT "PlatformMarketingLedgerEntry_giftVoucherCodeId_fkey"
  FOREIGN KEY ("giftVoucherCodeId") REFERENCES "GiftVoucherCode"("id") ON DELETE RESTRICT ON UPDATE CASCADE;