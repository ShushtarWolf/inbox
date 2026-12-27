-- IB-118: IUST / club-73e479 owner-session investigation (READ ONLY).
-- Chrome + Safari: client «خطایی رخ داد» on live main is not browser-specific; this report
-- checks whether club-manager APIs could 500 from bad club-73e479 rows (nulls, overlaps).
-- Wrap: BEGIN TRANSACTION READ ONLY; \i scripts/sql/ib118-iust-owner-investigation.sql ; ROLLBACK;

SELECT 'club rows' AS section;
SELECT id, slug, status, "isUnlisted", "openHour", "closeHour", "sessionDurationsJson"
FROM "Club"
WHERE slug IN ('club-73e479', 'iust-tennis')
   OR "nameFa" LIKE '%علم%صنعت%'
ORDER BY slug;

SELECT 'listed staff (owner desk)' AS section;
SELECT u.id,
       left(u.email, 36) AS email,
       u.role,
       sm.role AS staff_role,
       c.slug,
       c."isUnlisted"
FROM "StaffMembership" sm
JOIN "User" u ON u.id = sm."userId"
JOIN "Club" c ON c.id = sm."clubId"
WHERE c.slug = 'club-73e479' AND sm.active
ORDER BY sm.role;

SELECT 'duplicate slot keys' AS section;
SELECT s.date, s."courtId", s."startTime", count(*) AS n
FROM "Slot" s
JOIN "Court" co ON co.id = s."courtId"
JOIN "Club" c ON c.id = co."clubId"
WHERE c.slug = 'club-73e479'
  AND s.date >= (current_date)::text
GROUP BY s.date, s."courtId", s."startTime"
HAVING count(*) > 1
ORDER BY s.date, s."startTime"
LIMIT 20;

-- Active bookings tomorrow (Tehran calendar date from server: align with prod ops).
SELECT 'bookings tomorrow listed IUST club' AS section;
SELECT b.id,
       b.status,
       s.date,
       s."startTime",
       s."endTime",
       co.name AS court,
       b."guestName",
       b.source
FROM "Booking" b
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" co ON co.id = s."courtId"
JOIN "Club" c ON c.id = co."clubId"
WHERE c.slug = 'club-73e479'
  AND s.date = (current_date + interval '1 day')::date::text
  AND b.status NOT IN ('CANCELLED', 'REJECTED')
ORDER BY s."startTime", co.name;

-- Pairwise overlapping confirmed bookings (separate from slotActiveBooking UI bug).
SELECT 'overlapping booking pairs (future)' AS section;
SELECT b1.id AS booking_a,
       b2.id AS booking_b,
       co.name AS court,
       s1.date,
       s1."startTime" AS a_start,
       s1."endTime" AS a_end,
       s2."startTime" AS b_start,
       s2."endTime" AS b_end
FROM "Booking" b1
JOIN "Slot" s1 ON s1.id = b1."slotId"
JOIN "Booking" b2 ON b2.id <> b1.id
JOIN "Slot" s2 ON s2.id = b2."slotId"
JOIN "Court" co ON co.id = s1."courtId"
JOIN "Club" c ON c.id = co."clubId"
WHERE c.slug = 'club-73e479'
  AND s1."courtId" = s2."courtId"
  AND s1.date = s2.date
  AND b1.id < b2.id
  AND b1.status NOT IN ('CANCELLED', 'REJECTED')
  AND b2.status NOT IN ('CANCELLED', 'REJECTED')
  AND s1.date >= (current_date)::text
  AND s1."startTime" < s2."endTime"
  AND s2."startTime" < s1."endTime"
ORDER BY s1.date, s1."startTime"
LIMIT 30;

SELECT 'club-73e479 null / shape audit' AS section;
SELECT id,
       slug,
       status,
       "openHour",
       "closeHour",
       "defaultSessionDurationMinutes",
       "sessionDurationsJson" IS NULL AS session_durations_null,
       "pricingJson" IS NULL AS pricing_null,
       "amenitiesJson" IS NULL AS amenities_null
FROM "Club"
WHERE slug = 'club-73e479';

SELECT 'all listed desk staff on club-73e479' AS section;
SELECT u.id,
       u.phone,
       left(u.email, 40) AS email,
       u.role,
       u."secondaryRole",
       u."tertiaryRole",
       sm.role AS staff_role,
       sm."permissionsJson",
       sm."isPrimary",
       sm.active
FROM "StaffMembership" sm
JOIN "User" u ON u.id = sm."userId"
JOIN "Club" c ON c.id = sm."clubId"
WHERE c.slug = 'club-73e479'
  AND sm.active
ORDER BY sm."isPrimary" DESC, sm.role;

SELECT 'behnaz / IUST manager name matches' AS section;
SELECT u.id,
       u.phone,
       left(u.email, 40) AS email,
       u.role,
       u.name,
       c.slug,
       sm.role AS staff_role,
       c."isUnlisted"
FROM "StaffMembership" sm
JOIN "User" u ON u.id = sm."userId"
JOIN "Club" c ON c.id = sm."clubId"
WHERE sm.active
  AND (
    u.name ILIKE '%بهناز%'
    OR u."nameEn" ILIKE '%behnaz%'
    OR c.slug IN ('club-73e479', 'iust-tennis')
  )
ORDER BY c.slug, sm.role
LIMIT 40;

SELECT 'slots with multiple active bookings (same slot row)' AS section;
SELECT s.id AS slot_id,
       s.date,
       s."startTime",
       co.name AS court,
       count(b.id) AS active_bookings
FROM "Slot" s
JOIN "Court" co ON co.id = s."courtId"
JOIN "Club" c ON c.id = co."clubId"
JOIN "Booking" b ON b."slotId" = s.id AND b.status NOT IN ('CANCELLED', 'REJECTED')
WHERE c.slug = 'club-73e479'
  AND s.date >= (current_date)::text
GROUP BY s.id, s.date, s."startTime", co.name
HAVING count(b.id) > 1
ORDER BY s.date, s."startTime"
LIMIT 20;