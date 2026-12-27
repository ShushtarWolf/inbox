-- IB-118: IUST / club-73e479 owner-session investigation (READ ONLY).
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