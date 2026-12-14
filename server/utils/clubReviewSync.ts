import type { Prisma } from '@prisma/client'
import { reviewSummary } from './catalog'
import { clubReviewPublicWhere } from '#shared/clubReview.ts'

type Db = Prisma.TransactionClient | typeof prisma

export async function syncClubReviewAggregate(db: Db, clubId: string) {
  const reviews = await db.review.findMany({
    where: clubReviewPublicWhere(clubId),
    select: { rating: true, isVerified: true },
  })
  const summary = reviewSummary(reviews)
  await db.club.update({
    where: { id: clubId },
    data: { rating: summary.count > 0 ? summary.average : 4.5 },
  })
  return summary
}