-- Owner desk: coach affiliation on StaffMembership (multi-club, optional club session price)
ALTER TABLE "StaffMembership" ADD COLUMN "clubSessionPrice" INTEGER;
ALTER TABLE "StaffMembership" ADD COLUMN "invitedAt" TIMESTAMP(3);
ALTER TABLE "StaffMembership" ADD COLUMN "acceptedAt" TIMESTAMP(3);