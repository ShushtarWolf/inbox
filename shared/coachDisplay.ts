import { normalizeCoachCity } from '#shared/iranCityOptions.ts'

export function formatCoachCardMeta(opts: {
  city?: string | null
  rating?: number | null
  reviewCount?: number
  formatRating?: (rating: number) => string
  noReviewsLabel: string
}): string {
  const city = normalizeCoachCity(opts.city)
  const parts: string[] = []
  if (city) parts.push(city)
  if (opts.reviewCount && opts.rating != null) {
    const ratingText = opts.formatRating
      ? opts.formatRating(opts.rating)
      : opts.rating.toFixed(1)
    parts.push(`${ratingText} ★`)
  } else {
    parts.push(opts.noReviewsLabel)
  }
  return parts.join(' · ')
}