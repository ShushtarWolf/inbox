-- trace-recent-cancel-ipg-refund.sql
-- READ ONLY. Tehran 2026-12-14: most recent cancelled online (IPG) booking — refund audit.
-- Workflow: gh workflow run readonly-sql-reports.yml -f report=trace-recent-cancel-ipg-refund

-- (1) Last 3 IPG-cancelled bookings cancelled today (Tehran)
WITH day AS (
  SELECT
    ('2026-12-14 00:00:00'::timestamp AT TIME ZONE 'Asia/Tehran') AS start_utc,
    ('2026-12-15 00:00:00'::timestamp AT TIME ZONE 'Asia/Tehran') AS end_utc
),
candidates AS (
  SELECT
    b.id AS booking_id,
    b."cancelledAt",
    ROW_NUMBER() OVER (ORDER BY b."cancelledAt" DESC NULLS LAST) AS rn
  FROM "Booking" b
  JOIN day d ON true
  JOIN LATERAL (
    SELECT p.*
    FROM "Payment" p
    WHERE p."bookingId" = b.id
      AND COALESCE(p.purpose, 'booking') <> 'topup'
    ORDER BY
      CASE WHEN p.method = 'IPG' THEN 0 WHEN p.method = 'PAID' THEN 1 ELSE 2 END,
      p."createdAt" DESC
    LIMIT 1
  ) p ON true
  WHERE b.status = 'CANCELLED'
    AND b."cancelledAt" IS NOT NULL
    AND b."cancelledAt" >= d.start_utc
    AND b."cancelledAt" < d.end_utc
    AND (
      p.method = 'IPG'
      OR (
        p.method = 'PAID'
        AND COALESCE(p.provider, '') NOT IN ('pay_at_club', '')
        AND p."gatewayRef" IS NOT NULL
      )
      OR COALESCE(p."metadataJson"::jsonb ->> 'refundChannel', '') = 'wallet_closed_loop'
    )
    AND p.method <> 'CASH'
    AND p.method <> 'NOT_PAID'
)
SELECT
  c.rn,
  b.id AS booking_id,
  cl."nameFa" AS club,
  ct."nameFa" AS court,
  s.date AS slot_date,
  s."startTime" AS slot_start,
  TRIM(COALESCE(u.name, b."guestName", '') || ' ' || COALESCE(u."nameFamily", b."guestFamily", '')) AS athlete_name,
  RIGHT(COALESCE(u.phone, b."guestMobile", ''), 4) AS phone_last4,
  b."cancellationReason",
  re_cancel.actor_user_id,
  TRIM(COALESCE(actor.name, '') || ' ' || COALESCE(actor."nameFamily", '')) AS cancelled_by_name,
  actor.role AS cancelled_by_role,
  (b."cancelledAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS cancelled_tehran,
  b."paymentMethod" AS booking_payment_method,
  b."paymentStatus" AS booking_payment_status,
  p.id AS payment_id,
  p.method AS payment_method,
  p.status AS payment_status,
  p.amount AS paid_amount,
  p.provider,
  p."gatewayRef" IS NOT NULL AS has_gateway_ref,
  COALESCE(p."metadataJson"::jsonb ->> 'refundChannel', '') AS refund_channel_meta,
  COALESCE((p."metadataJson"::jsonb ->> 'refundBps')::int, 10000) AS refund_bps_meta,
  COALESCE((p."metadataJson"::jsonb ->> 'refundCreditAmount')::int, (p."metadataJson"::jsonb ->> 'refundedAmount')::int) AS refund_credit_meta,
  cl."cancellationWindowHours",
  cl."insideWindowRefundBps"
FROM candidates c
JOIN "Booking" b ON b.id = c.booking_id
JOIN "Slot" s ON s.id = b."slotId"
JOIN "Court" ct ON ct.id = s."courtId"
JOIN "Club" cl ON cl.id = ct."clubId"
LEFT JOIN "User" u ON u.id = b."userId"
LEFT JOIN LATERAL (
  SELECT p.*
  FROM "Payment" p
  WHERE p."bookingId" = b.id AND COALESCE(p.purpose, 'booking') <> 'topup'
  ORDER BY CASE WHEN p.method = 'IPG' THEN 0 WHEN p.method = 'PAID' THEN 1 ELSE 2 END, p."createdAt" DESC
  LIMIT 1
) p ON true
LEFT JOIN LATERAL (
  SELECT re."actorUserId" AS actor_user_id
  FROM "ReservationEvent" re
  WHERE re."bookingId" = b.id AND re.type = 'CANCELLED'
  ORDER BY re."createdAt" DESC
  LIMIT 1
) re_cancel ON true
LEFT JOIN "User" actor ON actor.id = re_cancel.actor_user_id
ORDER BY c.rn;

-- (2) Payment rows for primary target (rn=1)
WITH day AS (
  SELECT
    ('2026-12-14 00:00:00'::timestamp AT TIME ZONE 'Asia/Tehran') AS start_utc,
    ('2026-12-15 00:00:00'::timestamp AT TIME ZONE 'Asia/Tehran') AS end_utc
),
candidates AS (
  SELECT
    b.id AS booking_id,
    ROW_NUMBER() OVER (ORDER BY b."cancelledAt" DESC NULLS LAST) AS rn
  FROM "Booking" b
  JOIN day d ON true
  JOIN LATERAL (
    SELECT p.*
    FROM "Payment" p
    WHERE p."bookingId" = b.id
      AND COALESCE(p.purpose, 'booking') <> 'topup'
    ORDER BY
      CASE WHEN p.method = 'IPG' THEN 0 WHEN p.method = 'PAID' THEN 1 ELSE 2 END,
      p."createdAt" DESC
    LIMIT 1
  ) p ON true
  WHERE b.status = 'CANCELLED'
    AND b."cancelledAt" >= d.start_utc
    AND b."cancelledAt" < d.end_utc
    AND (
      p.method = 'IPG'
      OR (
        p.method = 'PAID'
        AND COALESCE(p.provider, '') NOT IN ('pay_at_club', '')
        AND p."gatewayRef" IS NOT NULL
      )
      OR COALESCE(p."metadataJson"::jsonb ->> 'refundChannel', '') = 'wallet_closed_loop'
    )
    AND p.method <> 'CASH'
    AND p.method <> 'NOT_PAID'
),
target AS (
  SELECT booking_id FROM candidates WHERE rn = 1
)
SELECT
  p.id,
  p."bookingId",
  p.amount,
  p.method,
  p.status,
  p.provider,
  p."supersededByPaymentId",
  (p."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
  (p."updatedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS updated_tehran,
  p."metadataJson"
FROM "Payment" p
WHERE p."bookingId" IN (SELECT booking_id FROM target)
   OR p."supersededByPaymentId" IN (
     SELECT p2.id FROM "Payment" p2 WHERE p2."bookingId" IN (SELECT booking_id FROM target)
   )
ORDER BY p."createdAt";

-- (3) Wallet transactions for primary target
WITH day AS (
  SELECT
    ('2026-12-14 00:00:00'::timestamp AT TIME ZONE 'Asia/Tehran') AS start_utc,
    ('2026-12-15 00:00:00'::timestamp AT TIME ZONE 'Asia/Tehran') AS end_utc
),
candidates AS (
  SELECT
    b.id AS booking_id,
    ROW_NUMBER() OVER (ORDER BY b."cancelledAt" DESC NULLS LAST) AS rn
  FROM "Booking" b
  JOIN day d ON true
  JOIN LATERAL (
    SELECT p.*
    FROM "Payment" p
    WHERE p."bookingId" = b.id
      AND COALESCE(p.purpose, 'booking') <> 'topup'
    ORDER BY
      CASE WHEN p.method = 'IPG' THEN 0 WHEN p.method = 'PAID' THEN 1 ELSE 2 END,
      p."createdAt" DESC
    LIMIT 1
  ) p ON true
  WHERE b.status = 'CANCELLED'
    AND b."cancelledAt" >= d.start_utc
    AND b."cancelledAt" < d.end_utc
    AND (
      p.method = 'IPG'
      OR (
        p.method = 'PAID'
        AND COALESCE(p.provider, '') NOT IN ('pay_at_club', '')
        AND p."gatewayRef" IS NOT NULL
      )
      OR COALESCE(p."metadataJson"::jsonb ->> 'refundChannel', '') = 'wallet_closed_loop'
    )
    AND p.method <> 'CASH'
    AND p.method <> 'NOT_PAID'
),
target AS (
  SELECT booking_id FROM candidates WHERE rn = 1
),
pay AS (
  SELECT id FROM "Payment" p
  WHERE p."bookingId" IN (SELECT booking_id FROM target)
)
SELECT
  wt.id,
  wt.type,
  wt.amount,
  wt.note,
  (wt."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
  wt."paymentId",
  wt."bookingId",
  w."userId" AS wallet_user_id,
  RIGHT(COALESCE(wu.phone, ''), 4) AS wallet_phone_last4
FROM "WalletTransaction" wt
JOIN "Wallet" w ON w.id = wt."walletId"
LEFT JOIN "User" wu ON wu.id = w."userId"
WHERE wt."bookingId" IN (SELECT booking_id FROM target)
   OR wt."paymentId" IN (SELECT id FROM pay)
ORDER BY wt."createdAt";

-- (4) IPG refund audit — primary target
WITH day AS (
  SELECT
    ('2026-12-14 00:00:00'::timestamp AT TIME ZONE 'Asia/Tehran') AS start_utc,
    ('2026-12-15 00:00:00'::timestamp AT TIME ZONE 'Asia/Tehran') AS end_utc
),
candidates AS (
  SELECT
    b.id AS booking_id,
    ROW_NUMBER() OVER (ORDER BY b."cancelledAt" DESC NULLS LAST) AS rn
  FROM "Booking" b
  JOIN day d ON true
  JOIN LATERAL (
    SELECT p.*
    FROM "Payment" p
    WHERE p."bookingId" = b.id
      AND COALESCE(p.purpose, 'booking') <> 'topup'
    ORDER BY
      CASE WHEN p.method = 'IPG' THEN 0 WHEN p.method = 'PAID' THEN 1 ELSE 2 END,
      p."createdAt" DESC
    LIMIT 1
  ) p ON true
  WHERE b.status = 'CANCELLED'
    AND b."cancelledAt" >= d.start_utc
    AND b."cancelledAt" < d.end_utc
    AND (
      p.method = 'IPG'
      OR (
        p.method = 'PAID'
        AND COALESCE(p.provider, '') NOT IN ('pay_at_club', '')
        AND p."gatewayRef" IS NOT NULL
      )
      OR COALESCE(p."metadataJson"::jsonb ->> 'refundChannel', '') = 'wallet_closed_loop'
    )
    AND p.method <> 'CASH'
    AND p.method <> 'NOT_PAID'
),
target AS (
  SELECT booking_id FROM candidates WHERE rn = 1
),
pay AS (
  SELECT p.*
  FROM "Payment" p
  WHERE p."bookingId" IN (SELECT booking_id FROM target)
    AND COALESCE(p.purpose, 'booking') <> 'topup'
  ORDER BY CASE WHEN p.method = 'IPG' THEN 0 ELSE 1 END, p."createdAt" DESC
  LIMIT 1
),
book AS (
  SELECT b.*
  FROM "Booking" b
  WHERE b.id IN (SELECT booking_id FROM target)
),
debit_wallet AS (
  SELECT DISTINCT wt."walletId", w."userId" AS payer_user_id
  FROM "WalletTransaction" wt
  JOIN "Wallet" w ON w.id = wt."walletId"
  JOIN pay ON pay.id = wt."paymentId"
  WHERE wt.type IN ('PAYMENT_DEBIT', 'IPG_BOOKING_DEBIT')
),
refund_agg AS (
  SELECT
    COUNT(*)::int AS refund_credit_count,
    COUNT(*) FILTER (WHERE COALESCE(wt.note, '') LIKE 'recon:%')::int AS recon_refund_count,
    COALESCE(SUM(wt.amount), 0)::bigint AS refund_credit_sum,
    MIN(wt."createdAt") AS first_refund_at,
    MAX(wt."createdAt") AS last_refund_at
  FROM "WalletTransaction" wt
  JOIN debit_wallet dw ON dw."walletId" = wt."walletId"
  JOIN pay ON pay.id = wt."paymentId"
  WHERE wt.type = 'REFUND_CREDIT'
),
rail AS (
  SELECT
    COALESCE(SUM(wt.amount) FILTER (WHERE wt.type IN ('PAYMENT_DEBIT', 'IPG_BOOKING_DEBIT')), 0)::bigint AS debited,
    COALESCE(SUM(wt.amount) FILTER (
      WHERE wt.type IN ('PAYMENT_DEBIT', 'IPG_BOOKING_DEBIT', 'REFUND_CREDIT', 'IPG_BOOKING_CREDIT', 'IPG_BOOKING_DEBIT', 'ADJUSTMENT')
    ), 0)::bigint AS net_on_payment_wallet
  FROM "WalletTransaction" wt
  JOIN debit_wallet dw ON dw."walletId" = wt."walletId"
  JOIN pay ON pay.id = wt."paymentId"
),
bal AS (
  SELECT
    dw.payer_user_id,
    dw."walletId",
    book."cancelledAt",
    (
      SELECT COALESCE(SUM(wt2.amount), 0)
      FROM "WalletTransaction" wt2
      WHERE wt2."walletId" = dw."walletId"
        AND wt2."createdAt" <= book."cancelledAt"
    )::bigint AS wallet_tx_sum_at_cancel,
    (
      SELECT COALESCE(SUM(wt2.amount), 0)
      FROM "WalletTransaction" wt2
      WHERE wt2."walletId" = dw."walletId"
    )::bigint AS wallet_tx_sum_now,
    w.balance AS wallet_balance_now,
    w."availableBalance" AS wallet_available_now
  FROM debit_wallet dw
  JOIN book ON true
  JOIN "Wallet" w ON w.id = dw."walletId"
  LIMIT 1
)
SELECT
  (SELECT booking_id FROM target) AS booking_id,
  pay.id AS payment_id,
  pay.method,
  pay.status AS payment_status,
  pay.amount AS paid_amount,
  COALESCE((pay."metadataJson"::jsonb ->> 'refundCreditAmount')::int, (pay."metadataJson"::jsonb ->> 'refundedAmount')::int) AS metadata_refund_amount,
  COALESCE((pay."metadataJson"::jsonb ->> 'refundBps')::int, 10000) AS metadata_refund_bps,
  ra.refund_credit_count,
  ra.recon_refund_count,
  (ra.refund_credit_count - ra.recon_refund_count) AS live_refund_credit_count,
  ra.refund_credit_sum,
  (ra.first_refund_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS first_refund_tehran,
  (ra.last_refund_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS last_refund_tehran,
  r.debited,
  r.net_on_payment_wallet,
  bal.wallet_tx_sum_at_cancel AS athlete_wallet_sum_through_cancel,
  bal.wallet_tx_sum_now AS athlete_wallet_sum_now,
  bal.wallet_balance_now,
  bal.wallet_available_now,
  (bal.wallet_tx_sum_now - bal.wallet_tx_sum_at_cancel) AS wallet_delta_since_cancel_tx_sum,
  CASE
    WHEN pay.method = 'CASH' OR book."paymentMethod" = 'CASH' THEN 'not_applicable_cash'
    WHEN ra.refund_credit_count = 0 AND COALESCE(r.debited, 0) = 0 AND pay.method = 'IPG'
      THEN 'check_ipg_pair_only'
    WHEN (ra.refund_credit_count - ra.recon_refund_count) = 1
      AND ra.refund_credit_sum = COALESCE((pay."metadataJson"::jsonb ->> 'refundCreditAmount')::int, pay.amount)
      AND COALESCE((pay."metadataJson"::jsonb ->> 'refundBps')::int, 10000) = 10000
      THEN 'refunded_correctly_full'
    WHEN (ra.refund_credit_count - ra.recon_refund_count) = 1
      AND ra.refund_credit_sum = COALESCE((pay."metadataJson"::jsonb ->> 'refundCreditAmount')::int, -1)
      THEN 'refunded_correctly_partial_or_policy'
    WHEN (ra.refund_credit_count - ra.recon_refund_count) > 1 THEN 'anomaly_double_refund'
    WHEN (ra.refund_credit_count - ra.recon_refund_count) = 0 AND COALESCE(r.debited, 0) < 0 THEN 'anomaly_not_refunded'
    ELSE 'review_manual'
  END AS verdict_code
FROM pay
CROSS JOIN book
CROSS JOIN refund_agg ra
CROSS JOIN rail r
LEFT JOIN bal ON true;

-- (5) Reservation events — primary target
WITH day AS (
  SELECT
    ('2026-12-14 00:00:00'::timestamp AT TIME ZONE 'Asia/Tehran') AS start_utc,
    ('2026-12-15 00:00:00'::timestamp AT TIME ZONE 'Asia/Tehran') AS end_utc
),
candidates AS (
  SELECT
    b.id AS booking_id,
    ROW_NUMBER() OVER (ORDER BY b."cancelledAt" DESC NULLS LAST) AS rn
  FROM "Booking" b
  JOIN day d ON true
  JOIN LATERAL (
    SELECT p.*
    FROM "Payment" p
    WHERE p."bookingId" = b.id
      AND COALESCE(p.purpose, 'booking') <> 'topup'
    ORDER BY
      CASE WHEN p.method = 'IPG' THEN 0 WHEN p.method = 'PAID' THEN 1 ELSE 2 END,
      p."createdAt" DESC
    LIMIT 1
  ) p ON true
  WHERE b.status = 'CANCELLED'
    AND b."cancelledAt" >= d.start_utc
    AND b."cancelledAt" < d.end_utc
    AND (
      p.method = 'IPG'
      OR (
        p.method = 'PAID'
        AND COALESCE(p.provider, '') NOT IN ('pay_at_club', '')
        AND p."gatewayRef" IS NOT NULL
      )
      OR COALESCE(p."metadataJson"::jsonb ->> 'refundChannel', '') = 'wallet_closed_loop'
    )
    AND p.method <> 'CASH'
    AND p.method <> 'NOT_PAID'
),
target AS (
  SELECT booking_id FROM candidates WHERE rn = 1
)
SELECT
  re.type,
  re."actorUserId",
  (re."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS at_tehran,
  re."metadataJson"
FROM "ReservationEvent" re
WHERE re."bookingId" IN (SELECT booking_id FROM target)
ORDER BY re."createdAt";