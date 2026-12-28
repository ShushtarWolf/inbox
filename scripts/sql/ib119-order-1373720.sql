-- READ ONLY — order 1373720 (tracking code) SMS audit for IB-119.
-- Tracking code is derived from booking id (not stored). This finds the booking, then SmsLog rows.
-- Phones masked. Run: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/sql/ib119-order-1373720.sql
BEGIN TRANSACTION READ ONLY;

-- Brute-force booking id match for tracking code 1373720 is impractical in SQL without the id.
-- If you have the booking id from admin/receipt, set it here:
-- \set booking_id '''<uuid>'''

-- Lookup by club + buyer name + slot time (Tehran report 1405/10/10 08:00, زمین ۲, علم و صنعت)
SELECT b.id AS booking_id,
       b.source,
       b.status,
       b."paymentStatus",
       b."guestName",
       b."guestFamily",
       CASE
         WHEN b."guestMobile" IS NULL OR b."guestMobile" = '' THEN '(no mobile)'
         ELSE left(b."guestMobile", 4) || '***' || right(b."guestMobile", 4)
       END AS guest_mobile_masked,
       p.method AS pay_method,
       p.status AS pay_status,
       sl.date,
       sl."startTime",
       sl."endTime",
       c."nameFa" AS court,
       cl."nameFa" AS club,
       b."createdAt" AT TIME ZONE 'Asia/Tehran' AS created_tehran
FROM "Booking" b
JOIN "Slot" sl ON sl.id = b."slotId"
JOIN "Court" c ON c.id = sl."courtId"
JOIN "Club" cl ON cl.id = c."clubId"
LEFT JOIN "Payment" p ON p."bookingId" = b.id
WHERE cl.slug = 'club-73e479'
  AND b."guestName" LIKE '%امیر%'
  AND sl.date >= '2026-12-28'
  AND sl."startTime" = '08:00'
ORDER BY b."createdAt" DESC
LIMIT 5;

-- SmsLog near create for those bookings (masked recipient)
SELECT l.id,
       l."createdAt" AT TIME ZONE 'Asia/Tehran' AS sent_tehran,
       l.template,
       l."campaignName",
       l.sent,
       l."providerRef",
       left(l.recipient, 4) || '***' || right(l.recipient, 4) AS recipient_masked,
       left(l.body, 80) AS body_prefix
FROM "SmsLog" l
WHERE l."clubId" = (SELECT id FROM "Club" WHERE slug = 'club-73e479' LIMIT 1)
  AND l."createdAt" >= TIMESTAMPTZ '2026-12-28 11:00+03:30'
  AND l."createdAt" < TIMESTAMPTZ '2026-12-28 12:00+03:30'
ORDER BY l."createdAt";

ROLLBACK;