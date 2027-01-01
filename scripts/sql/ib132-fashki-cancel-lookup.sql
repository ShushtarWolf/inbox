-- IB-132 (READ ONLY): Fashki cancelled IPG rows @ iust-tennis — 2027-01-01 / 2027-01-02 slots.
-- Tracking codes: 6679732, 3999586, 8201339, 5043184
-- gh workflow run readonly-sql-reports.yml --ref <branch> -f report=ib132-fashki-cancel-lookup

WITH tracked AS (
  SELECT
    b.*,
    1000000 + (
      ('x' || lpad(substr(encode(sha256(('track:' || b.id)::bytea), 'hex'), 1, 8), 16, '0'))::bit(64)::bigint % 9000000
    ) AS tracking_code
  FROM "Booking" b
),
targets AS (
  SELECT *
  FROM tracked t
  WHERE t.tracking_code IN (6679732, 3999586, 8201339, 5043184)
     OR (
       t.id IN (
         SELECT b2.id
         FROM "Booking" b2
         JOIN "Slot" s2 ON s2.id = b2."slotId"
         JOIN "Court" ct2 ON ct2.id = s2."courtId"
         JOIN "Club" cl2 ON cl2.id = ct2."clubId"
         LEFT JOIN "User" u2 ON u2.id = b2."userId"
         WHERE cl2.slug = 'iust-tennis'
           AND b2.status = 'CANCELLED'
           AND s2.date IN ('2027-01-01', '2027-01-02')
           AND (
             COALESCE(u2."nameFamily", b2."guestFamily", '') LIKE '%فشکی%'
             OR COALESCE(u2.name, b2."guestName", '') LIKE '%فشکی%'
             OR COALESCE(u2."nameFamily", b2."guestFamily", '') LIKE '%Fashki%'
           )
       )
     )
)
SELECT
  t.tracking_code,
  b.id AS booking_id,
  b.status,
  b."cancellationReason",
  (b."cancelledAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS cancelled_tehran,
  (b."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
  b."paymentStatus" AS booking_payment_status,
  b.source,
  s.date AS slot_date,
  s."startTime",
  s."endTime",
  ct."nameFa" AS court,
  TRIM(COALESCE(u.name, b."guestName", '') || ' ' || COALESCE(u."nameFamily", b."guestFamily", '')) AS guest_name,
  RIGHT(COALESCE(u.phone, b."guestMobile", ''), 4) AS phone_last4,
  p.id AS payment_id,
  p.status AS payment_status,
  p.method AS payment_method,
  COALESCE(p."metadataJson"::jsonb ->> 'failReason', '') AS pay_fail_reason,
  p."supersededByPaymentId",
  re."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran' AS cancel_event_tehran,
  re."actorUserId",
  actor.role AS actor_role,
  COALESCE(re."metadataJson"::jsonb ->> 'expiredOnlineHold', 'false') AS event_expired_hold,
  (
    SELECT count(*)::int
    FROM "Payment" sp
    WHERE sp."bookingId" = b.id AND sp.status = 'SUPERSEDED'
  ) AS superseded_pay_rows,
  (
    SELECT count(*)::int
    FROM "Payment" sp
    WHERE sp."supersededByPaymentId" IN (
      SELECT p2.id FROM "Payment" p2 WHERE p2."bookingId" = b.id
    )
  ) AS has_superseded_chain
FROM targets t
JOIN "Booking" b ON b.id = t.id
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" ct ON ct.id = s."courtId"
JOIN "Club" cl ON cl.id = ct."clubId"
LEFT JOIN "User" u ON u.id = b."userId"
LEFT JOIN LATERAL (
  SELECT p.*
  FROM "Payment" p
  WHERE p."bookingId" = b.id AND COALESCE(p.purpose, 'booking') <> 'topup'
  ORDER BY p."createdAt" DESC
  LIMIT 1
) p ON true
LEFT JOIN LATERAL (
  SELECT re.*
  FROM "ReservationEvent" re
  WHERE re."bookingId" = b.id AND re.type = 'CANCELLED'
  ORDER BY re."createdAt" DESC
  LIMIT 1
) re ON true
LEFT JOIN "User" actor ON actor.id = re."actorUserId"
ORDER BY s.date, s."startTime", b."createdAt";