-- CreateEnum
CREATE TYPE "GiftVoucherCodeStatus" AS ENUM ('ACTIVE', 'REDEEMED', 'EXPIRED', 'REVOKED');

-- CreateTable
CREATE TABLE "GiftVoucherCampaign" (
    "id" TEXT NOT NULL,
    "nameFa" TEXT NOT NULL,
    "noteFa" TEXT,
    "budgetCapToman" INTEGER NOT NULL,
    "issuedAmountToman" INTEGER NOT NULL DEFAULT 0,
    "redeemedAmountToman" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GiftVoucherCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GiftVoucherCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "amountToman" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "GiftVoucherCodeStatus" NOT NULL DEFAULT 'ACTIVE',
    "revokedAt" TIMESTAMP(3),
    "redeemedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "campaignId" TEXT NOT NULL,
    "redeemedByUserId" TEXT,
    "redeemedBookingId" TEXT,
    "redeemedPaymentId" TEXT,

    CONSTRAINT "GiftVoucherCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformMarketingLedgerEntry" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'GIFT_VOUCHER',
    "amountToman" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "giftVoucherCodeId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "campaignId" TEXT,

    CONSTRAINT "PlatformMarketingLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GiftVoucherCode_code_key" ON "GiftVoucherCode"("code");

-- CreateIndex
CREATE UNIQUE INDEX "GiftVoucherCode_redeemedPaymentId_key" ON "GiftVoucherCode"("redeemedPaymentId");

-- CreateIndex
CREATE INDEX "GiftVoucherCode_status_expiresAt_idx" ON "GiftVoucherCode"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "GiftVoucherCode_campaignId_status_idx" ON "GiftVoucherCode"("campaignId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "GiftVoucherCode_redeemedBookingId_key" ON "GiftVoucherCode"("redeemedBookingId");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformMarketingLedgerEntry_giftVoucherCodeId_key" ON "PlatformMarketingLedgerEntry"("giftVoucherCodeId");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformMarketingLedgerEntry_paymentId_key" ON "PlatformMarketingLedgerEntry"("paymentId");

-- CreateIndex
CREATE INDEX "PlatformMarketingLedgerEntry_campaignId_createdAt_idx" ON "PlatformMarketingLedgerEntry"("campaignId", "createdAt");

-- CreateIndex
CREATE INDEX "GiftVoucherCampaign_createdAt_idx" ON "GiftVoucherCampaign"("createdAt");

-- AddForeignKey
ALTER TABLE "GiftVoucherCode" ADD CONSTRAINT "GiftVoucherCode_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "GiftVoucherCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftVoucherCode" ADD CONSTRAINT "GiftVoucherCode_redeemedByUserId_fkey" FOREIGN KEY ("redeemedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftVoucherCode" ADD CONSTRAINT "GiftVoucherCode_redeemedBookingId_fkey" FOREIGN KEY ("redeemedBookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftVoucherCode" ADD CONSTRAINT "GiftVoucherCode_redeemedPaymentId_fkey" FOREIGN KEY ("redeemedPaymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformMarketingLedgerEntry" ADD CONSTRAINT "PlatformMarketingLedgerEntry_giftVoucherCodeId_fkey" FOREIGN KEY ("giftVoucherCodeId") REFERENCES "GiftVoucherCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformMarketingLedgerEntry" ADD CONSTRAINT "PlatformMarketingLedgerEntry_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformMarketingLedgerEntry" ADD CONSTRAINT "PlatformMarketingLedgerEntry_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "GiftVoucherCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;