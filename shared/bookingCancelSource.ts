import {
  ONLINE_HOLD_EXPIRED_FAIL_REASON,
  readPaymentFailReason,
} from './onlinePaymentHold.ts'

export type BookingCancelSourceKind =
  | 'owner'
  | 'athlete'
  | 'admin'
  | 'system_unpaid_hold'
  | 'system_other'
  | 'unknown'

export type BookingCancelSourceInput = {
  status?: string | null
  cancelledAt?: Date | string | null
  cancellationReason?: string | null
  payment?: {
    status?: string | null
    method?: string | null
    metadataJson?: string | null
  } | null
  paymentStatus?: string | null
  /** Latest CANCELLED reservation event for this booking (if any). */
  cancelEvent?: {
    actorUserId?: string | null
    actorRole?: string | null
    metadataJson?: string | null
  } | null
}

const OWNER_REASON_PREFIXES = ['owner-cancel'] as const
const ATHLETE_REASON_PREFIXES = ['athlete-cancel', 'coach-cancel'] as const
const ADMIN_REASON_PREFIXES = ['admin-cancel'] as const

/** Set only via owner calendar cancel sheet (`owner/calendar.vue`) — actor is the club, not the athlete. */
export const OWNER_DESK_CANCEL_REASONS = new Set(['CUSTOMER_REQUEST', 'SCHEDULE_CONFLICT', 'NO_PAYMENT'])

export function isOwnerDeskCancellationReason(reason?: string | null): boolean {
  return OWNER_DESK_CANCEL_REASONS.has(String(reason || '').trim())
}

function parseEventMeta(metadataJson?: string | null): Record<string, unknown> {
  if (!metadataJson) return {}
  try {
    const parsed = JSON.parse(metadataJson) as Record<string, unknown>
    return parsed && typeof parsed === 'object' ? parsed : {}
  }
  catch {
    return {}
  }
}

function reasonLower(reason?: string | null): string {
  return String(reason || '').trim().toLowerCase()
}

function startsWithAny(value: string, prefixes: readonly string[]) {
  return prefixes.some((p) => value === p || value.startsWith(`${p}-`) || value.startsWith(`${p}_`))
}

export function cancelEventExpiredOnlineHold(cancelEvent?: BookingCancelSourceInput['cancelEvent']): boolean {
  const meta = parseEventMeta(cancelEvent?.metadataJson)
  return meta.expiredOnlineHold === true
}

/**
 * Classify who cancelled a court booking for owner/coach history copy.
 * Display-only — does not affect refunds or wallet logic.
 */
export function deriveBookingCancelSource(input: BookingCancelSourceInput): BookingCancelSourceKind {
  const effectiveCancelled = input.status === 'CANCELLED' || Boolean(input.cancelledAt)
  if (!effectiveCancelled) return 'unknown'

  const reason = input.cancellationReason || ''
  const reasonLc = reasonLower(reason)
  const payStatus = input.payment?.status || input.paymentStatus || ''
  const failReason = readPaymentFailReason(input.payment?.metadataJson)

  const neverSettledPaid = payStatus !== 'PAID'
    && payStatus !== 'REFUNDED'
    && payStatus !== 'PARTIALLY_REFUNDED'
  const holdFailure = neverSettledPaid && (
    cancelEventExpiredOnlineHold(input.cancelEvent)
    || failReason === ONLINE_HOLD_EXPIRED_FAIL_REASON
    || failReason === 'pending_online_expired'
  )

  if (holdFailure) {
    return 'system_unpaid_hold'
  }

  const actorRole = input.cancelEvent?.actorRole
  if (actorRole === 'ATHLETE' || actorRole === 'COACH') {
    if (isOwnerDeskCancellationReason(reason)) return 'unknown'
    if (startsWithAny(reasonLc, ATHLETE_REASON_PREFIXES) || !reason.trim()) return 'athlete'
  }
  if (actorRole === 'CLUB_ADMIN') return 'owner'
  if (actorRole === 'ADMIN') return 'admin'

  if (isOwnerDeskCancellationReason(reason) || startsWithAny(reasonLc, OWNER_REASON_PREFIXES)) {
    return 'owner'
  }

  if (startsWithAny(reasonLc, ATHLETE_REASON_PREFIXES)) {
    return 'athlete'
  }

  if (startsWithAny(reasonLc, ADMIN_REASON_PREFIXES)) {
    return 'admin'
  }

  if (reason === 'package-cancelled' || reasonLc.includes('expire') || reasonLc.includes('timeout')) {
    return 'system_other'
  }

  if (reason.trim()) return 'system_other'

  return 'unknown'
}

export function bookingCancelSourceLabelKey(kind: BookingCancelSourceKind): string {
  switch (kind) {
    case 'owner':
      return 'booking.cancelSource.owner'
    case 'athlete':
      return 'booking.cancelSource.athlete'
    case 'admin':
      return 'booking.cancelSource.admin'
    case 'system_unpaid_hold':
      return 'booking.cancelSource.systemUnpaidHold'
    case 'system_other':
      return 'booking.cancelSource.systemOther'
    default:
      return 'booking.cancelSource.unknown'
  }
}

/** Distinct badge when an abandoned online hold is not a deliberate club/customer cancel. */
export function bookingCancelSourceHistoryBadgeKey(kind: BookingCancelSourceKind): string | null {
  if (kind === 'system_unpaid_hold') return 'booking.cancelSource.historyBadgeUnpaidHold'
  return null
}