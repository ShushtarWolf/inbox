import type { OwnerPackagePlayerInput } from '#shared/packageSeatPayment.ts'
import { assertPackagesEnabled } from '../../../../../utils/packagesGate'
import { createOwnerPackageSeats } from '../../../../../utils/packages'

/**
 * Add one desk seat with per-person price and payment (IPG link / cash).
 * Prefer POST /api/owner/packages/:id/seats with a `players` array for bulk adds.
 */
export default defineEventHandler(async (event) => {
  assertPackagesEnabled(event)
  const { club } = await requireOwnerClub(event, 'calendar')
  const packageId = getRouterParam(event, 'id')
  if (!packageId) throw createError({ statusCode: 400, statusMessage: 'id required' })

  const body = await readBody<OwnerPackagePlayerInput>(event)
  if (!body.guestName?.trim()) {
    throw createError({ statusCode: 400, statusMessage: 'guestName required' })
  }
  if (!String(body.guestMobile || '').trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'guestMobile required for package seat payment',
    })
  }

  const [seat] = await createOwnerPackageSeats({
    packageId,
    clubId: club.id,
    players: [body],
  })
  return seat
})