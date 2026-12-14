-- Additive: trackable club marketing links and optional booking attribution.

ALTER TABLE "Booking" ADD COLUMN "clubMarketingLinkId" TEXT;

CREATE TABLE "ClubMarketingLink" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClubMarketingLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClubMarketingLinkDayStat" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "uniqueVisitors" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ClubMarketingLinkDayStat_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClubMarketingLinkDayVisitor" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "visitorKey" TEXT NOT NULL,

    CONSTRAINT "ClubMarketingLinkDayVisitor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClubMarketingLink_code_key" ON "ClubMarketingLink"("code");
CREATE INDEX "ClubMarketingLink_clubId_idx" ON "ClubMarketingLink"("clubId");
CREATE UNIQUE INDEX "ClubMarketingLinkDayStat_linkId_day_key" ON "ClubMarketingLinkDayStat"("linkId", "day");
CREATE INDEX "ClubMarketingLinkDayStat_day_idx" ON "ClubMarketingLinkDayStat"("day");
CREATE UNIQUE INDEX "ClubMarketingLinkDayVisitor_linkId_day_visitorKey_key" ON "ClubMarketingLinkDayVisitor"("linkId", "day", "visitorKey");
CREATE INDEX "ClubMarketingLinkDayVisitor_linkId_day_idx" ON "ClubMarketingLinkDayVisitor"("linkId", "day");
CREATE INDEX "Booking_clubMarketingLinkId_idx" ON "Booking"("clubMarketingLinkId");

ALTER TABLE "Booking" ADD CONSTRAINT "Booking_clubMarketingLinkId_fkey" FOREIGN KEY ("clubMarketingLinkId") REFERENCES "ClubMarketingLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClubMarketingLink" ADD CONSTRAINT "ClubMarketingLink_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClubMarketingLinkDayStat" ADD CONSTRAINT "ClubMarketingLinkDayStat_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "ClubMarketingLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClubMarketingLinkDayVisitor" ADD CONSTRAINT "ClubMarketingLinkDayVisitor_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "ClubMarketingLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;