-- IB-95: Radman Nasiri partial series cancel @ Behnaz club (iust-tennis) — READ ONLY.
-- Search bookings, payments, wallet ledger around 25 Azar and ±300k flows.

SELECT 'USER_MATCH' AS section,
       u.id AS user_id,
       u.name,
       u."nameFamily",
       CASE WHEN u.phone IS NULL THEN '(no phone)'
            ELSE '***' || right(regexp_replace(u.phone, '[^0-9]', '', 'g'), 4) END AS phone_last4
FROM "User" u
WHERE u.name LIKE '%رادمان%'
   OR u."nameFamily" LIKE '%نصیری%'
   OR replace(replace(u.name, 'ي', 'ی'), 'ك', 'ک') LIKE '%رادمان%'
ORDER BY u."createdAt" DESC
LIMIT 20;

WITH club AS (
  SELECT id FROM "Club" WHERE slug = 'iust-tennis' LIMIT 1
)
SELECT 'BOOKING_GUEST_NAME' AS section,
       b.id AS booking_id,
       b.status,
       b."guestName",
       b."guestFamily",
       b."userId",
       s.date,
       s."startTime",
       s.price AS slot_price,
       co."nameFa" AS court,
       pay.amount,
       pay.method,
       pay.status AS pay_status,
       left(pay."metadataJson", 280) AS pay_meta
FROM "Booking" b
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" co ON co.id = s."courtId"
JOIN club c ON co."clubId" = c.id
LEFT JOIN "Payment" pay ON pay."bookingId" = b.id
WHERE b."guestName" LIKE '%رادمان%'
   OR b."guestFamily" LIKE '%نصیری%'
   OR b."guestName" LIKE '%نصیری%'
ORDER BY s.date DESC, s."startTime" DESC
LIMIT 40;

WITH club AS (
  SELECT id FROM "Club" WHERE slug = 'iust-tennis' LIMIT 1
),
athlete AS (
  SELECT u.id
  FROM "User" u
  WHERE u.name LIKE '%رادمان%' OR u."nameFamily" LIKE '%نصیری%'
  ORDER BY u."createdAt" DESC
  LIMIT 1
)
SELECT 'ATHLETE_BOOKINGS' AS section,
       b.id AS booking_id,
       b.status,
       s.date,
       s."startTime",
       s.price,
       pay.amount,
       pay.method,
       pay.status AS pay_status,
       left(pay."metadataJson", 280) AS pay_meta
FROM athlete a
JOIN "Booking" b ON b."userId" = a.id
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" co ON co.id = s."courtId"
JOIN club c ON co."clubId" = c.id
LEFT JOIN "Payment" pay ON pay."bookingId" = b.id
ORDER BY s.date DESC, s."startTime" DESC
LIMIT 40;

-- d) Wallet-linked bookings (from recent ledger)
SELECT 'WALLET_LINKED_BOOKINGS' AS section,
       b.id AS booking_id,
       b.status,
       b."userId",
       s.date,
       s."startTime",
       s."endTime",
       s.price AS slot_price,
       co."nameFa" AS court,
       c.slug AS club_slug,
       pay.id AS payment_id,
       pay.amount,
       pay.method,
       pay.status AS pay_status,
       left(pay."metadataJson", 400) AS pay_meta
FROM "Booking" b
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" co ON co.id = s."courtId"
JOIN "Club" c ON c.id = co."clubId"
LEFT JOIN "Payment" pay ON pay."bookingId" = b.id
WHERE b.id IN (
  'cmxne4jzh0001oy49k05f59tx',
  'cmxnee3b00025oy496667uztu'
)
ORDER BY s.date, s."startTime";

WITH athlete AS (
  SELECT u.id FROM "User" u
  WHERE u.name LIKE '%رادمان%' OR u."nameFamily" LIKE '%نصیری%'
  ORDER BY u."createdAt" DESC LIMIT 1
)
SELECT 'WALLET_RECENT' AS section,
       wt.id,
       wt.type,
       wt.amount,
       wt."bookingId",
       wt."paymentId",
       left(wt.note, 120) AS note,
       (wt."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran
FROM athlete a
JOIN "Wallet" w ON w."userId" = a.id
JOIN "WalletTransaction" wt ON wt."walletId" = w.id
WHERE wt."createdAt" >= (now() - interval '30 days')
ORDER BY wt."createdAt" DESC
LIMIT 30;