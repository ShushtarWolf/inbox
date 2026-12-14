import { describe, expect, it } from 'vitest'
import { formatCoachCardMeta } from './coachDisplay.ts'

describe('formatCoachCardMeta', () => {
  it('omits city when unset (no Tehran fallback)', () => {
    expect(formatCoachCardMeta({
      city: null,
      reviewCount: 0,
      noReviewsLabel: 'بدون نظر',
    })).toBe('بدون نظر')
  })

  it('shows city and rating when both exist', () => {
    expect(formatCoachCardMeta({
      city: 'مشهد',
      rating: 4.5,
      reviewCount: 3,
      noReviewsLabel: 'بدون نظر',
    })).toBe('مشهد · 4.5 ★')
  })

  it('shows city with no-reviews label when there are no reviews', () => {
    expect(formatCoachCardMeta({
      city: 'اصفهان',
      noReviewsLabel: 'بدون نظر',
    })).toBe('اصفهان · بدون نظر')
  })
})