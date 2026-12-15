-- IB-100: IUST / Behnaz club discount programs + pending student applications (2026-12-15 Tehran)
-- READ-ONLY. Phones masked. Run inside BEGIN TRANSACTION READ ONLY ... ROLLBACK.

SELECT cl.id AS club_id,
       cl.slug,
       cl."nameFa"
FROM "Club" cl
WHERE cl.slug = 'iust-tennis'
   OR cl."nameFa" LIKE '%علم و صنعت%'
ORDER BY cl.slug;

SELECT dp.id AS program_id,
       dp."titleFa",
       dp.percent,
       dp."verificationKind",
       dp."studentCardTier",
       dp.active,
       dp."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran' AS created_tehran,
       cl.slug AS club_slug
FROM "DiscountProgram" dp
JOIN "Club" cl ON cl.id = dp."clubId"
WHERE cl.slug = 'iust-tennis'
ORDER BY dp."studentCardTier" NULLS LAST, dp."createdAt";

SELECT da.id AS application_id,
       da.status,
       da."fullName",
       right(da."studentNumber", 4) AS student_no_last4,
       (da."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
       dp."titleFa" AS program_title,
       dp.percent AS program_percent,
       dp."studentCardTier",
       CASE WHEN u.phone ~ '^(\+98|0098|98|0)?9[0-9]{9}$'
            THEN left(u.phone, 4) || '***' || right(u.phone, 4) ELSE '(no mobile)' END AS athlete_mobile
FROM "DiscountApplication" da
JOIN "Club" cl ON cl.id = da."clubId"
JOIN "DiscountProgram" dp ON dp.id = da."programId"
JOIN "User" u ON u.id = da."userId"
WHERE cl.slug = 'iust-tennis'
  AND da.status = 'PENDING'
ORDER BY da."createdAt" DESC;