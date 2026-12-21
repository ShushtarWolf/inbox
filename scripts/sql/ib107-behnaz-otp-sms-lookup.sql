-- IB-107: Behnaz login OTP + reservation SMS (2026-12-19 / 2026-12-21 Tehran)
-- READ ONLY. Phones masked (last 4 only in SELECT aliases; mask-report-output.pl on export).

-- 1) User lookup (Behnaz / Taabodi)
SELECT u.id AS user_id,
       u.role,
       u.name,
       u."nameFamily",
       RIGHT(COALESCE(u.phone, ''), 4) AS phone_last4,
       (u."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran
FROM "User" u
WHERE LOWER(COALESCE(u.name, '')) LIKE '%behnaz%'
   OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%behnaz%'
   OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%tabodi%'
   OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%taabodi%'
   OR LOWER(COALESCE(u.name, '')) LIKE '%tabodi%'
ORDER BY u."createdAt" DESC;

-- 2) PhoneOtp rows last 3 hours (all login purpose) for Behnaz-matched phones
WITH behnaz_phones AS (
  SELECT DISTINCT u.phone
  FROM "User" u
  WHERE LOWER(COALESCE(u.name, '')) LIKE '%behnaz%'
     OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%behnaz%'
     OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%tabodi%'
     OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%taabodi%'
)
SELECT po.id,
       po.purpose,
       po.role,
       po.attempts,
       po."consumedAt" IS NOT NULL AS consumed,
       (po."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
       (po."expiresAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS expires_tehran,
       RIGHT(po.phone, 4) AS phone_last4
FROM "PhoneOtp" po
WHERE po."createdAt" > now() - interval '3 hours'
  AND (po.phone IN (SELECT phone FROM behnaz_phones WHERE phone IS NOT NULL AND phone <> '')
       OR po.purpose = 'login')
ORDER BY po."createdAt" DESC
LIMIT 80;

-- 3) PhoneOtp login around 2026-12-21 16:40–17:10 Tehran (13:10–13:40 UTC)
SELECT po.id,
       po.purpose,
       po.attempts,
       po."consumedAt" IS NOT NULL AS consumed,
       (po."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
       RIGHT(po.phone, 4) AS phone_last4
FROM "PhoneOtp" po
WHERE po.purpose = 'login'
  AND po."createdAt" >= timestamptz '2026-12-21 13:05:00+00'
  AND po."createdAt" <  timestamptz '2026-12-21 13:45:00+00'
ORDER BY po."createdAt" DESC;

-- 4) SmsLog for clubs linked to Behnaz (athlete bookings) — last 4 days
WITH behnaz AS (
  SELECT u.id AS user_id, u.phone
  FROM "User" u
  WHERE LOWER(COALESCE(u.name, '')) LIKE '%behnaz%'
     OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%behnaz%'
     OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%tabodi%'
     OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%taabodi%'
  LIMIT 5
),
club_ids AS (
  SELECT DISTINCT c."clubId"
  FROM "Booking" b
  JOIN "Slot" s ON s.id = b."slotId"
  JOIN "Court" c ON c.id = s."courtId"
  WHERE b."userId" IN (SELECT user_id FROM behnaz)
)
SELECT s.id,
       s."campaignName",
       RIGHT(s.recipient, 4) AS recipient_last4,
       LEFT(s.message, 80) AS message_prefix,
       (s."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
       cl.slug AS club_slug
FROM "SmsLog" s
JOIN "Club" cl ON cl.id = s."clubId"
WHERE s."clubId" IN (SELECT "clubId" FROM club_ids)
  AND s."createdAt" > now() - interval '4 days'
ORDER BY s."createdAt" DESC
LIMIT 40;

-- 5) Bookings for Behnaz on 2026-12-19 Tehran (IB-107 reservation SMS)
WITH behnaz AS (
  SELECT u.id AS user_id
  FROM "User" u
  WHERE LOWER(COALESCE(u.name, '')) LIKE '%behnaz%'
     OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%behnaz%'
     OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%tabodi%'
     OR LOWER(COALESCE(u."nameFamily", '')) LIKE '%taabodi%'
)
SELECT b.id AS booking_id,
       b.status,
       b.source,
       b."paymentStatus",
       (b."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
       (b."cancelledAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS cancelled_tehran,
       s.date AS slot_date,
       s."startTime",
       cl.slug,
       cl."nameFa" AS club_name,
       RIGHT(COALESCE(u.phone, b."guestMobile", ''), 4) AS phone_last4
FROM "Booking" b
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" c ON c.id = s."courtId"
JOIN "Club" cl ON cl.id = c."clubId"
LEFT JOIN "User" u ON u.id = b."userId"
WHERE b."userId" IN (SELECT user_id FROM behnaz)
  AND s.date >= '2026-12-18'
  AND s.date <= '2026-12-20'
ORDER BY s.date, s."startTime", b."createdAt";

-- 5b) Bookings where Behnaz phone (last4 0854) is guest mobile, Dec 18–20
SELECT b.id AS booking_id,
       b.status,
       b."guestName",
       (b."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
       s.date AS slot_date,
       s."startTime",
       cl.slug,
       RIGHT(COALESCE(b."guestMobile", ''), 4) AS guest_mobile_last4
FROM "Booking" b
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" c ON c.id = s."courtId"
JOIN "Club" cl ON cl.id = c."clubId"
WHERE s.date >= '2026-12-18'
  AND s.date <= '2026-12-20'
  AND RIGHT(COALESCE(b."guestMobile", ''), 4) = '0854'
ORDER BY b."createdAt" DESC;

-- 5c) SmsLog rows to guest/athlete last4 0854 (any template), last 7 days
SELECT s."campaignName",
       (s."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
       cl.slug
FROM "SmsLog" s
JOIN "Club" cl ON cl.id = s."clubId"
WHERE s."createdAt" > now() - interval '7 days'
  AND RIGHT(s.recipient, 4) = '0854'
ORDER BY s."createdAt" DESC;

-- 6) Global login PhoneOtp volume today (Tehran date)
SELECT (po."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran')::date AS day_tehran,
       po.purpose,
       COUNT(*) AS otp_rows
FROM "PhoneOtp" po
WHERE po."createdAt" > now() - interval '48 hours'
GROUP BY 1, 2
ORDER BY 1 DESC, 2;