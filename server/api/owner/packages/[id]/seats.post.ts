import type { OwnerPackagePlayerInput } from '#shared/packageSeatPayment.ts'
import { assertPackagesEnabled } from '../../../../utils/packagesGate'
import { createOwnerPackageSeats } from '../../../../utils/packages'

/** Add named seats to an existing class package (per-person price + pay link / cash). */
export default defineEventHandler(async (event) => {
  assertPackagesEnabled(event)
  const { club } = await requireOwnerClub(event, 'calendar')
  const packageId = getRouterParam(event, 'id')
  if (!packageId) throw createError({ statusCode: 400, statusMessage: 'id required' })

  const body = await readBody<{ players?: OwnerPackagePlayerInput[] }>(event)
  const players = Array.isArray(body.players) ? body.players : []
  if (!players.length) {
    throw createError({ statusCode: 400, statusMessage: 'players required' })
  }

  return createOwnerPackageSeats({
    packageId,
    clubId: club.id,
    players,
  })
})