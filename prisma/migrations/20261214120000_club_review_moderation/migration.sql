-- Club review moderation and owner replies (additive).
ALTER TABLE "Review" ADD COLUMN "hiddenAt" TIMESTAMP(3);
ALTER TABLE "Review" ADD COLUMN "ownerReply" TEXT;
ALTER TABLE "Review" ADD COLUMN "ownerRepliedAt" TIMESTAMP(3);

CREATE INDEX "Review_clubId_hiddenAt_publishedAt_idx" ON "Review"("clubId", "hiddenAt", "publishedAt" DESC);