import { describe, expect, it } from 'vitest'
import {
  isBookingEligibleForClubReview,
  normalizeReviewRating,
  normalizeReviewText,
  stripHtmlTags,
} from './clubReview.ts'

describe('clubReview text', () => {
  it('strips HTML tags', () => {
    expect(stripHtmlTags('<b>سلام</b> <script>x</script>')).toBe('سلام x')
  })

  it('normalizes optional body', () => {
    expect(normalizeReviewText('  ok  ')).toBe('ok')
    expect(normalizeReviewText('<i>hi</i>')).toBe('hi')
    expect(normalizeReviewText(null)).toBe('')
  })

  it('validates rating', () => {
    expect(normalizeReviewRating(3)).toBe(3)
    expect(normalizeReviewRating(0)).toBeNull()
    expect(normalizeReviewRating(6)).toBeNull()
    expect(normalizeReviewRating('4')).toBe(4)
  })
})

describe('isBookingEligibleForClubReview', () => {
  const slot = { date: '2020-01-01', startTime: '10:00' }

  it('rejects cancelled and future', () => {
    expect(isBookingEligibleForClubReview({ status: 'CANCELLED', slot })).toBe(false)
    expect(isBookingEligibleForClubReview({
      status: 'CONFIRMED',
      slot: { date: '2099-01-01', startTime: '10:00' },
    })).toBe(false)
  })

  it('accepts past confirmed without review', () => {
    expect(isBookingEligibleForClubReview({ status: 'CONFIRMED', slot })).toBe(true)
  })

  it('rejects when review exists or no-show', () => {
    expect(isBookingEligibleForClubReview({
      status: 'CONFIRMED',
      slot,
      review: { id: 'r1' },
    })).toBe(false)
    expect(isBookingEligibleForClubReview({
      status: 'CONFIRMED',
      slot,
      noShowAt: new Date(),
    })).toBe(false)
  })
})