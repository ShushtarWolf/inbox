import { listOwnerPackageCoaches } from '../../utils/ownerPackageCoach'

/**
 * Coaches for owner desk pickers (packages, calendar reserve).
 * Includes marketplace-approved coaches and coaches this club has affiliated,
 * even when that coach is not yet approved for the public marketplace.
 *
 * Always returns the list when the owner can open the desk: package create must
 * keep the coach picker usable even while PILOT_NO_COACH hides athlete coach product.
 * Calendar UI still gates coach session type with pilotNoCoach on the client.
 */
export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'calendar')
  return listOwnerPackageCoaches(club.id)
})
