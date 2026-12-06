import { assertPackagesEnabled } from '../../../../../utils/packagesGate'
import { createOwnerPackageSeats } from '../../../../../utils/packages'

/**
 * Legacy path: add one unpaid CASH / OPEN seat as a PackageBooking (+ Payment).
 * Does not create free PackagePlayer rows.
 * Prefer POST /api/owner/packages/:id/seats with a `players` array for bulk /
 * per-person price + IPG/cash desk seats.
 */
export default defineEventHandler(async (event) => {
  assertPackagesEnabled(event)
  const { club } = await requireOwnerClub(event, 'calendar')
  const packageId = getRouterParam(event, 'id')
  if (!packageId) throw createError({ statusCode: 400, statusMessage: 'id required' })

  const body = await readBody<{
    guestName?: string
    guestMobile?: string
    level?: number
    athleteId?: string
  }>(event)

  if (!body.guestName?.trim()) {
    throw createError({ statusCode: 400, statusMessage: 'guestName required' })
  }
  if (!body.guestMobile?.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'guestMobile required for package seat payment',
    })
  }

  const seats = await createOwnerPackageSeats({
    packageId,
    clubId: club.id,
    players: [{
      guestName: body.guestName.trim(),
      guestMobile: body.guestMobile.trim(),
      paymentMethod: 'CASH',
      paymentStatus: 'PAY_AT_CLUB',
      seatKind: 'OPEN',
    }],
  })

  return seats[0] || null
})
