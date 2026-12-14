import { isSlotStartInPast } from './localDate.ts'

export const REVIEW_RATING_MIN = 1
export const REVIEW_RATING_MAX = 5
export const REVIEW_BODY_MAX = 2000
export const REVIEW_OWNER_REPLY_MAX = 2000
export const REVIEW_PAGE_SIZE_DEFAULT = 10
export const REVIEW_PAGE_SIZE_MAX = 30

export type ClubReviewEligibilityCode =
  | 'eligible'
  | 'not_athlete'
  | 'no_past_visit'
  | 'already_reviewed'
  | 'booking_not_eligible'
  | 'wrong_club'

export type ClubReviewEligibilityBooking = {
  status: string
  noShowAt?: Date | string | null
  review?: { id: string } | null
  slot: { date: string; startTime: string }
}

export function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim()
}

export function normalizeReviewText(raw: unknown, max = REVIEW_BODY_MAX): string {
  if (raw == null || raw === '') return ''
  if (typeof raw !== 'string') return ''
  return stripHtmlTags(raw).slice(0, max)
}

export function normalizeReviewRating(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null
  if (n < REVIEW_RATING_MIN || n > REVIEW_RATING_MAX) return null
  return n
}

/** Past attended court booking eligible for exactly one club review (linked by bookingId). */
export function isBookingEligibleForClubReview(
  booking: ClubReviewEligibilityBooking,
  now = new Date(),
): boolean {
  if (booking.status === 'CANCELLED' || booking.status === 'PENDING') return false
  if (booking.noShowAt) return false
  if (booking.review?.id) return false
  const startTime = booking.slot.startTime || '00:00'
  return isSlotStartInPast(booking.slot.date, startTime, now)
}

export function clubReviewPublicWhere(clubId: string) {
  return {
    clubId,
    targetType: 'CLUB' as const,
    hiddenAt: null,
  }
}