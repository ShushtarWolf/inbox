-- Drop 1:1 slot occupancy; allow multiple CANCELLED history rows per slot.
DROP INDEX IF EXISTS "Booking_slotId_key";

CREATE UNIQUE INDEX "Booking_slotId_active_key" ON "Booking"("slotId") WHERE "status" <> 'CANCELLED';

CREATE INDEX IF NOT EXISTS "Booking_slotId_idx" ON "Booking"("slotId");