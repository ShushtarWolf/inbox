-- IB-92 / owner request: read-only inventory for «الهع ربیعی» and name variants (incl. الهه ربیعی, Arabic ي/ك).
-- Phones: last 4 digits only in output. READ-ONLY.

-- a) Coach rows (name variants)
SELECT c.id AS coach_id,
       c."nameFa",
       c."nameEn",
       c."approvalStatus",
       c."isBookable",
       c."userId",
       c."clubId",
       c."sessionPrice",
       c."verifiedAt"
FROM "Coach" c
WHERE c."nameFa" LIKE '%ربیعی%'
   OR c."nameFa" LIKE '%ربيعي%'
   OR c."nameEn" LIKE '%ربیعی%'
   OR c."nameEn" LIKE '%ربيعي%'
   OR replace(replace(c."nameFa", 'ي', 'ی'), 'ك', 'ک') LIKE '%ربیعی%'
   OR c."nameFa" LIKE '%الهع%'
   OR c."nameFa" LIKE '%الهه%'
ORDER BY c.id;

-- b) User rows: linked to matching coaches OR name contains Rabiei / Elahe variants
SELECT u.id AS user_id,
       u.role,
       u."secondaryRole",
       u."tertiaryRole",
       u.name,
       u."nameFamily",
       u.email,
       u."createdAt",
       u."disabledAt",
       u."lastLoginAt",
       CASE WHEN u.phone IS NULL THEN '(no phone)'
            ELSE '***' || right(regexp_replace(u.phone, '[^0-9]', '', 'g'), 4) END AS phone_last4,
       cp.id AS linked_coach_id,
       cp."nameFa" AS linked_coach_name_fa
FROM "User" u
LEFT JOIN "Coach" cp ON cp."userId" = u.id
WHERE u.id IN (SELECT c."userId" FROM "Coach" c
               WHERE c."nameFa" LIKE '%ربیعی%' OR c."nameFa" LIKE '%ربيعي%'
                  OR c."nameEn" LIKE '%ربیعی%' OR replace(replace(c."nameFa", 'ي', 'ی'), 'ك', 'ک') LIKE '%ربیعی%'
                  OR c."nameFa" LIKE '%الهع%' OR c."nameFa" LIKE '%الهه%'
                  AND c."userId" IS NOT NULL)
   OR u.name LIKE '%الهع%'
   OR u.name LIKE '%الهه%'
   OR u."nameFamily" LIKE '%ربیعی%'
   OR u."nameFamily" LIKE '%ربيعي%'
   OR (u.name LIKE '%اله%' AND (u."nameFamily" LIKE '%ربیعی%' OR u.name LIKE '%ربیعی%'))
ORDER BY u."createdAt";

-- c) Per-coach activity summary (matching coaches)
SELECT c.id AS coach_id,
       c."nameFa",
       (SELECT COUNT(*) FROM "CoachAvailability" ca WHERE ca."coachId" = c.id) AS availability_rows,
       (SELECT COUNT(*) FROM "CoachSession" cs WHERE cs."coachId" = c.id) AS coach_sessions_total,
       (SELECT COUNT(*) FROM "CoachSession" cs
        WHERE cs."coachId" = c.id AND cs.date >= to_char((now() AT TIME ZONE 'Asia/Tehran')::date, 'YYYY-MM-DD')
          AND cs.status NOT IN ('CANCELLED')) AS coach_sessions_future,
       (SELECT COUNT(*) FROM "Booking" b WHERE b."coachId" = c.id) AS court_bookings_tagged,
       (SELECT COUNT(*) FROM "Booking" b
        JOIN "Slot" s ON s.id = b."slotId"
        WHERE b."coachId" = c.id
          AND s.date >= to_char((now() AT TIME ZONE 'Asia/Tehran')::date, 'YYYY-MM-DD')
          AND b.status NOT IN ('CANCELLED')) AS court_bookings_future,
       (SELECT COUNT(*) FROM "PackageDraft" pd WHERE pd."coachId" = c.id) AS package_drafts,
       (SELECT COUNT(*) FROM "Review" r WHERE r."coachId" = c.id) AS reviews,
       (SELECT COUNT(*) FROM "CoachMedia" m WHERE m."coachId" = c.id) AS media_rows,
       (SELECT COUNT(*) FROM "StaffMembership" sm WHERE sm."coachId" = c.id) AS staff_memberships_as_coach,
       (SELECT COUNT(*) FROM "WaitlistEntry" w WHERE w."coachId" = c.id) AS waitlist_rows
FROM "Coach" c
WHERE c."nameFa" LIKE '%ربیعی%'
   OR c."nameFa" LIKE '%ربيعي%'
   OR c."nameEn" LIKE '%ربیعی%'
   OR replace(replace(c."nameFa", 'ي', 'ی'), 'ك', 'ک') LIKE '%ربیعی%'
   OR c."nameFa" LIKE '%الهع%'
   OR c."nameFa" LIKE '%الهه%'
ORDER BY c.id;

-- d) Per-user wallet / payments / withdrawals (users from section b)
SELECT u.id AS user_id,
       u.name,
       w.id AS wallet_id,
       w.balance,
       w."availableBalance",
       w."lockedBalance",
       (SELECT COUNT(*) FROM "WalletTransaction" wt WHERE wt."walletId" = w.id) AS wallet_tx_count,
       (SELECT COUNT(*) FROM "Payment" p WHERE p."userId" = u.id) AS payments_as_user,
       (SELECT COUNT(*) FROM "Payment" p WHERE p."userId" = u.id AND p.status = 'PAID') AS payments_paid,
       (SELECT COUNT(*) FROM "UserWithdrawRequest" uwr WHERE uwr."userId" = u.id) AS withdraw_requests,
       (SELECT COUNT(*) FROM "UserWithdrawRequest" uwr WHERE uwr."userId" = u.id AND uwr.status = 'PENDING') AS withdraw_pending
FROM "User" u
LEFT JOIN "Wallet" w ON w."userId" = u.id
WHERE u.id IN (
  SELECT DISTINCT x.uid FROM (
    SELECT c."userId" AS uid FROM "Coach" c
    WHERE (c."nameFa" LIKE '%ربیعی%' OR c."nameFa" LIKE '%ربيعي%' OR c."nameFa" LIKE '%الهع%' OR c."nameFa" LIKE '%الهه%')
      AND c."userId" IS NOT NULL
    UNION
    SELECT u2.id FROM "User" u2
    WHERE u2.name LIKE '%الهع%' OR u2.name LIKE '%الهه%'
       OR u2."nameFamily" LIKE '%ربیعی%' OR u2."nameFamily" LIKE '%ربيعي%'
  ) x WHERE x.uid IS NOT NULL
)
ORDER BY u.id;

-- e) User bookings & package enrollments (athlete side)
SELECT u.id AS user_id,
       u.name,
       (SELECT COUNT(*) FROM "Booking" b WHERE b."userId" = u.id) AS athlete_bookings,
       (SELECT COUNT(*) FROM "Booking" b
        JOIN "Slot" s ON s.id = b."slotId"
        WHERE b."userId" = u.id
          AND s.date >= to_char((now() AT TIME ZONE 'Asia/Tehran')::date, 'YYYY-MM-DD')
          AND b.status NOT IN ('CANCELLED')) AS athlete_bookings_future,
       (SELECT COUNT(*) FROM "PackageBooking" pb WHERE pb."athleteId" = u.id) AS package_bookings,
       (SELECT COUNT(*) FROM "PackagePlayer" pp WHERE pp."athleteId" = u.id) AS package_players,
       (SELECT COUNT(*) FROM "CoachSession" cs WHERE cs."athleteId" = u.id) AS athlete_coach_sessions
FROM "User" u
WHERE u.id IN (
  SELECT DISTINCT x.uid FROM (
    SELECT c."userId" AS uid FROM "Coach" c
    WHERE (c."nameFa" LIKE '%ربیعی%' OR c."nameFa" LIKE '%ربيعي%' OR c."nameFa" LIKE '%الهع%' OR c."nameFa" LIKE '%الهه%')
      AND c."userId" IS NOT NULL
    UNION
    SELECT u2.id FROM "User" u2
    WHERE u2.name LIKE '%الهع%' OR u2.name LIKE '%الهه%'
       OR u2."nameFamily" LIKE '%ربیعی%' OR u2."nameFamily" LIKE '%ربيعي%'
  ) x WHERE x.uid IS NOT NULL
)
ORDER BY u.id;

-- f) Club ownership & staff memberships (user)
SELECT u.id AS user_id,
       u.name,
       (SELECT COUNT(*) FROM "Club" cl WHERE cl."ownerId" = u.id) AS clubs_owned,
       (SELECT string_agg(cl.slug, ', ' ORDER BY cl.slug) FROM "Club" cl WHERE cl."ownerId" = u.id) AS owned_club_slugs,
       (SELECT COUNT(*) FROM "StaffMembership" sm WHERE sm."userId" = u.id) AS staff_memberships
FROM "User" u
WHERE u.id IN (
  SELECT DISTINCT x.uid FROM (
    SELECT c."userId" AS uid FROM "Coach" c
    WHERE (c."nameFa" LIKE '%ربیعی%' OR c."nameFa" LIKE '%ربيعي%' OR c."nameFa" LIKE '%الهع%' OR c."nameFa" LIKE '%الهه%')
      AND c."userId" IS NOT NULL
    UNION
    SELECT u2.id FROM "User" u2
    WHERE u2.name LIKE '%الهع%' OR u2.name LIKE '%الهه%'
       OR u2."nameFamily" LIKE '%ربیعی%' OR u2."nameFamily" LIKE '%ربيعي%'
  ) x WHERE x.uid IS NOT NULL
)
ORDER BY u.id;

-- g) Paid payments touching matching coaches (via booking / coach session)
SELECT c.id AS coach_id,
       c."nameFa",
       (SELECT COUNT(*) FROM "Payment" p
        JOIN "Booking" b ON b.id = p."bookingId"
        WHERE b."coachId" = c.id AND p.status = 'PAID') AS paid_payments_on_coach_bookings,
       (SELECT COUNT(*) FROM "Payment" p
        JOIN "CoachSession" cs ON cs.id = p."coachSessionId"
        WHERE cs."coachId" = c.id AND p.status = 'PAID') AS paid_payments_on_coach_sessions
FROM "Coach" c
WHERE c."nameFa" LIKE '%ربیعی%'
   OR c."nameFa" LIKE '%ربيعي%'
   OR c."nameEn" LIKE '%ربیعی%'
   OR replace(replace(c."nameFa", 'ي', 'ی'), 'ك', 'ک') LIKE '%ربیعی%'
   OR c."nameFa" LIKE '%الهع%'
   OR c."nameFa" LIKE '%الهه%'
ORDER BY c.id;

-- h) FK inventory: tables still referencing each matching coach id (counts)
SELECT c.id AS coach_id,
       c."nameFa",
       'CoachSession' AS ref_table,
       COUNT(*)::bigint AS ref_count
FROM "Coach" c
JOIN "CoachSession" t ON t."coachId" = c.id
WHERE c."nameFa" LIKE '%ربیعی%' OR c."nameFa" LIKE '%الهع%' OR c."nameFa" LIKE '%الهه%'
   OR c."nameFa" LIKE '%ربيعي%'
GROUP BY c.id, c."nameFa"
UNION ALL
SELECT c.id, c."nameFa", 'Booking.coachId', COUNT(*)
FROM "Coach" c JOIN "Booking" t ON t."coachId" = c.id
WHERE c."nameFa" LIKE '%ربیعی%' OR c."nameFa" LIKE '%الهع%' OR c."nameFa" LIKE '%الهه%' OR c."nameFa" LIKE '%ربيعي%'
GROUP BY c.id, c."nameFa"
UNION ALL
SELECT c.id, c."nameFa", 'PackageDraft', COUNT(*)
FROM "Coach" c JOIN "PackageDraft" t ON t."coachId" = c.id
WHERE c."nameFa" LIKE '%ربیعی%' OR c."nameFa" LIKE '%الهع%' OR c."nameFa" LIKE '%الهه%' OR c."nameFa" LIKE '%ربيعي%'
GROUP BY c.id, c."nameFa"
ORDER BY coach_id, ref_table;