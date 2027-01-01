-- IB-132 money audit (READ ONLY): club cancels INB-6679732 / INB-8201339 — wallet refund vs payment status.
-- Booking ids from tracking-code lookup (one-off ops; not merged with display PR).

SELECT
  1000000 + (
    ('x' || lpad(substr(encode(sha256(('track:' || b.id)::bytea), 'hex'), 1, 8), 16, '0'))::bit(64)::bigint % 9000000
  ) AS tracking_code,
  b.id AS booking_id,
  b.status AS booking_status,
  b."cancellationReason",
  (b."cancelledAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS cancelled_tehran,
  p.id AS payment_id,
  p.amount AS payment_amount,
  p.method,
  p.status AS payment_status,
  COALESCE(p."metadataJson"::jsonb ->> 'refundChannel', '') AS refund_channel,
  COALESCE((p."metadataJson"::jsonb ->> 'refundCreditAmount')::bigint, 0) AS refund_credit_meta,
  COALESCE((p."metadataJson"::jsonb ->> 'refundedAmount')::bigint, 0) AS refunded_amount_meta,
  COALESCE(p."metadataJson"::jsonb ->> 'groupPrimaryBookingId', '') AS group_primary_booking_id,
  (
    SELECT COALESCE(SUM(CASE WHEN wt.type = 'REFUND_CREDIT' THEN wt.amount ELSE 0 END), 0)::bigint
    FROM "WalletTransaction" wt
    WHERE wt."paymentId" = p.id OR wt."bookingId" = b.id
  ) AS wallet_refund_credit_sum,
  (
    SELECT COALESCE(SUM(CASE WHEN wt.type IN ('PAYMENT_DEBIT', 'IPG_BOOKING_DEBIT') THEN ABS(wt.amount) ELSE 0 END), 0)::bigint
    FROM "WalletTransaction" wt
    WHERE wt."paymentId" = p.id OR wt."bookingId" = b.id
  ) AS wallet_debit_abs,
  (
    SELECT count(*)::int FROM "WalletTransaction" wt
    WHERE (wt."paymentId" = p.id OR wt."bookingId" = b.id) AND wt.type = 'REFUND_CREDIT'
  ) AS refund_credit_tx_count,
  RIGHT(COALESCE(u.phone, ''), 4) AS user_phone_last4
FROM "Booking" b
LEFT JOIN "User" u ON u.id = b."userId"
LEFT JOIN LATERAL (
  SELECT p.*
  FROM "Payment" p
  WHERE p."bookingId" = b.id AND COALESCE(p.purpose, 'booking') <> 'topup'
  ORDER BY p."createdAt" DESC
  LIMIT 1
) p ON true
WHERE b.id IN ('cmy8up4k10025o94eyvtsz5ol', 'cmy8up4ko002co94eoa4ben8k')
ORDER BY tracking_code;

SELECT
  wt.id,
  wt.type,
  wt.amount,
  left(wt.note, 120) AS note_prefix,
  (wt."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran') AS created_tehran,
  wt."paymentId",
  wt."bookingId"
FROM "WalletTransaction" wt
WHERE wt."bookingId" IN ('cmy8up4k10025o94eyvtsz5ol', 'cmy8up4ko002co94eoa4ben8k')
   OR wt."paymentId" IN (
     SELECT p.id FROM "Payment" p
     WHERE p."bookingId" IN ('cmy8up4k10025o94eyvtsz5ol', 'cmy8up4ko002co94eoa4ben8k')
   )
ORDER BY wt."createdAt";