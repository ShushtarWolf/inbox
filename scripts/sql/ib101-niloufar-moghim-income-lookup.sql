-- IB-101: Niloufar Moghimi — owner calendar income 0 while paid (Behnaz / iust-tennis).
-- Slot hints: 1404-09-27 (27 Azar), court زمین ۳, 14:00–16:00 two-hour checkout. READ ONLY.

SELECT 'CLUB' AS section, c.id, c.slug, c."nameFa"
FROM "Club" c
WHERE c.slug = 'iust-tennis' OR c."nameFa" LIKE '%علم%صنعت%'
LIMIT 5;

SELECT 'USER_MATCH' AS section,
       u.id AS user_id,
       u.name,
       u."nameFamily",
       CASE WHEN u.phone IS NULL THEN '(no phone)'
            ELSE '***' || right(regexp_replace(u.phone, '[^0-9]', '', 'g'), 4) END AS phone_last4
FROM "User" u
WHERE u."nameFamily" LIKE '%مقیمی%'
   OR u.name LIKE '%نیلوفر%'
   OR replace(replace(u."nameFamily", 'ي', 'ی'), 'ك', 'ک') LIKE '%مقیمی%'
ORDER BY u."createdAt" DESC
LIMIT 20;

WITH club AS (
  SELECT id FROM "Club" WHERE slug IN ('club-73e479', 'iust-tennis') ORDER BY CASE slug WHEN 'club-73e479' THEN 0 ELSE 1 END LIMIT 1
)
SELECT 'SLOT_DAY_GUEST' AS section,
       b.id AS booking_id,
       b.status,
       b.source,
       b."guestName",
       b."guestFamily",
       b."paymentStatus",
       b."userId",
       s.date,
       s."startTime",
       s."endTime",
       s.price AS slot_price,
       co."nameFa" AS court,
       pay.id AS payment_id,
       pay.amount,
       pay.method,
       pay.status AS pay_status,
       left(pay."metadataJson", 400) AS pay_meta
FROM "Booking" b
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" co ON co.id = s."courtId"
JOIN club c ON co."clubId" = c.id
LEFT JOIN "Payment" pay ON pay."bookingId" = b.id
WHERE s.date IN ('2026-12-18', '2025-12-09')
  AND (
    b."guestFamily" LIKE '%مقیمی%'
    OR b."guestName" LIKE '%نیلوفر%'
    OR co."nameFa" LIKE '%۳%' OR co."nameFa" LIKE '%3%'
  )
ORDER BY s.date, s."startTime", b."createdAt"
LIMIT 80;

WITH club AS (
  SELECT id FROM "Club" WHERE slug IN ('club-73e479', 'iust-tennis') ORDER BY CASE slug WHEN 'club-73e479' THEN 0 ELSE 1 END LIMIT 1
),
target_bookings AS (
  SELECT b.id
  FROM "Booking" b
  JOIN "Slot" s ON s.id = b."slotId"
  JOIN "Court" co ON co.id = s."courtId"
  JOIN club c ON co."clubId" = c.id
  WHERE (b."guestFamily" LIKE '%مقیمی%' OR b."guestName" LIKE '%نیلوفر%')
    AND s.date >= '2026-12-15'
    AND s.date <= '2026-12-22'
)
SELECT 'WALLET_TX' AS section,
       wt.id,
       wt.type,
       wt.amount,
       wt."bookingId",
       left(wt.note, 120) AS note,
       (wt."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran
FROM "WalletTransaction" wt
WHERE wt."bookingId" IN (SELECT id FROM target_bookings)
ORDER BY wt."createdAt"
LIMIT 40;