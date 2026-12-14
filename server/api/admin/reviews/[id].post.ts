import { requireAdminSecret } from '../../../utils/adminAuth'
import { syncClubReviewAggregate } from '../../../utils/clubReviewSync'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing review id' })

  const body = await readBody<{ action?: string }>(event)
  const action = String(body?.action || '').toLowerCase()
  if (action !== 'hide' && action !== 'unhide') {
    throw createError({ statusCode: 400, statusMessage: 'action must be hide or unhide' })
  }

  const review = await prisma.review.findUnique({
    where: { id },
    select: { id: true, clubId: true, targetType: true, hiddenAt: true },
  })
  if (!review || review.targetType !== 'CLUB' || !review.clubId) {
    throw createError({ statusCode: 404, statusMessage: 'Review not found' })
  }

  const hiddenAt = action === 'hide' ? new Date() : null
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.review.update({
      where: { id: review.id },
      data: { hiddenAt },
      select: { id: true, hiddenAt: true },
    })
    await syncClubReviewAggregate(tx, review.clubId!)
    return row
  })

  return { ok: true, review: updated }
})