-- IB-128: Behnaz / iust-tennis — tracking 6679732, cancel SMS before «سفارش جدید»
-- Slot 1405/10/11 08:00–09:00 (Gregorian 2027-01-01 per formatSmsJalaliDate). READ ONLY.

-- Club
SELECT cl.id, cl.slug, cl."nameFa"
FROM "Club" cl
WHERE cl.slug = 'iust-tennis';

-- Bookings for محمد مهدی فشکی / mobile ***6645 on 2027-01-01 morning at iust-tennis
SELECT
  b.id AS booking_id,
  b.source,
  b.status,
  b."paymentStatus",
  b."paymentMethod",
  b."cancellationReason",
  (b."createdAt" AT TIME ZONE 'Asia/Tehran') AS created_tehran,
  (b."cancelledAt" AT TIME ZONE 'Asia/Tehran') AS cancelled_tehran,
  s.date AS slot_date,
  s."startTime",
  s."endTime",
  c."nameFa" AS court,
  u.name,
  u."nameFamily",
  CASE
    WHEN COALESCE(u.phone, b."guestMobile", '') = '' THEN '(no mobile)'
    ELSE left(COALESCE(u.phone, b."guestMobile"), 4) || '***'
      || right(COALESCE(u.phone, b."guestMobile"), 4)
  END AS phone_masked,
  p.id AS payment_id,
  p.status AS pay_status,
  p.method AS pay_method,
  p.amount,
  (p."createdAt" AT TIME ZONE 'Asia/Tehran') AS pay_created_tehran,
  (p."updatedAt" AT TIME ZONE 'Asia/Tehran') AS pay_updated_tehran,
  left(COALESCE(p."metadataJson", ''), 120) AS pay_meta_prefix
FROM "Booking" b
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" c ON c.id = s."courtId"
JOIN "Club" cl ON cl.id = c."clubId"
LEFT JOIN "User" u ON u.id = b."userId"
LEFT JOIN "Payment" p ON p."bookingId" = b.id
WHERE cl.slug = 'iust-tennis'
  AND (
    (s.date = '2027-01-01' AND s."startTime" < '10:00')
    OR (
      b."createdAt" >= TIMESTAMPTZ '2026-12-29 18:00:00+03:30'
      AND b."createdAt" < TIMESTAMPTZ '2026-12-29 20:30:00+03:30'
    )
  )
  AND (
    right(COALESCE(u.phone, ''), 4) = '6645'
    OR right(COALESCE(b."guestMobile", ''), 4) = '6645'
    OR COALESCE(u."nameFamily", b."guestFamily", '') LIKE '%فشکی%'
    OR COALESCE(u.name, b."guestName", '') LIKE '%مهدی%'
  )
ORDER BY b."createdAt", s."startTime";

-- Reservation events for those bookings
SELECT
  e."bookingId",
  e.type,
  (e."createdAt" AT TIME ZONE 'Asia/Tehran') AS event_tehran,
  left(COALESCE(e."metadataJson", ''), 160) AS meta_prefix
FROM "ReservationEvent" e
WHERE e."bookingId" IN (
  SELECT b.id
  FROM "Booking" b
  JOIN "Slot" s ON s.id = b."slotId"
  JOIN "Court" c ON c.id = s."courtId"
  JOIN "Club" cl ON cl.id = c."clubId"
  LEFT JOIN "User" u ON u.id = b."userId"
  WHERE cl.slug = 'iust-tennis'
    AND b."createdAt" >= TIMESTAMPTZ '2026-12-29 17:00:00+03:30'
    AND b."createdAt" < TIMESTAMPTZ '2026-12-29 21:00:00+03:30'
    AND (
      right(COALESCE(u.phone, ''), 4) = '6645'
      OR right(COALESCE(b."guestMobile", ''), 4) = '6645'
    )
)
ORDER BY e."createdAt";

-- SmsLog around report time (2026-12-29 ~18:56 Tehran) for iust-tennis cancel + order templates
SELECT
  l."createdAt" AT TIME ZONE 'Asia/Tehran' AS sent_tehran,
  l."campaignName",
  left(l.recipient, 4) || '***' || right(l.recipient, 4) AS recipient_masked,
  left(l.message, 140) AS message_prefix
FROM "SmsLog" l
WHERE l."clubId" = (SELECT id FROM "Club" WHERE slug = 'iust-tennis' LIMIT 1)
  AND l."createdAt" >= TIMESTAMPTZ '2026-12-29 18:30:00+03:30'
  AND l."createdAt" < TIMESTAMPTZ '2026-12-29 19:30:00+03:30'
  AND (
    l.message LIKE '%لغو رزرو%'
    OR l.message LIKE '%سفارش جدید%'
    OR l."campaignName" IN ('OWNER_BOOKING_CANCELLED', 'OWNER_BOOKING_CONFIRMED', 'BOOKING_CANCELLED', 'BOOKING_PAID')
  )
ORDER BY l."createdAt";

-- Fallback: every iust-tennis court booking created on 2026-12-29 (Tehran calendar day)
SELECT
  b.id AS booking_id,
  b.source,
  b.status,
  b."paymentStatus",
  (b."createdAt" AT TIME ZONE 'Asia/Tehran') AS created_tehran,
  (b."cancelledAt" AT TIME ZONE 'Asia/Tehran') AS cancelled_tehran,
  s.date,
  s."startTime",
  c."nameFa" AS court,
  left(COALESCE(u.phone, b."guestMobile", ''), 4) || '***'
    || right(COALESCE(u.phone, b."guestMobile", ''), 4) AS phone_masked,
  p.status AS pay_status
FROM "Booking" b
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" c ON c.id = s."courtId"
JOIN "Club" cl ON cl.id = c."clubId"
LEFT JOIN "User" u ON u.id = b."userId"
LEFT JOIN "Payment" p ON p."bookingId" = b.id
WHERE cl.slug = 'iust-tennis'
  AND (b."createdAt" AT TIME ZONE 'Asia/Tehran')::date = DATE '2026-12-29'
ORDER BY b."createdAt"
LIMIT 40;

-- Fallback: owner booking SMS window whole day (log provider may omit SmsLog rows)
SELECT
  l."createdAt" AT TIME ZONE 'Asia/Tehran' AS sent_tehran,
  l."campaignName",
  left(l.recipient, 4) || '***' || right(l.recipient, 4) AS recipient_masked,
  left(l.message, 100) AS message_prefix
FROM "SmsLog" l
WHERE l."clubId" = (SELECT id FROM "Club" WHERE slug = 'iust-tennis' LIMIT 1)
  AND (l."createdAt" AT TIME ZONE 'Asia/Tehran')::date = DATE '2026-12-29'
  AND (
    l.message LIKE '%لغو رزرو%'
    OR l.message LIKE '%سفارش جدید%'
    OR l.message LIKE '%6679732%'
  )
ORDER BY l."createdAt"
LIMIT 30;