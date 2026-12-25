import { formatGuestDisplayName } from '#shared/guestName.ts'
import { slotActiveBooking } from '#shared/slotActiveBooking.ts'
import { loadBlockSeriesSlotRefs } from '../../utils/blockSeries'

/** Summary of the recurring club-block series for a blocked calendar slot. */
export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'calendar')
  const query = getQuery(event)
  const slotId = typeof query.slotId === 'string' ? query.slotId.trim() : ''
  if (!slotId) throw createError({ statusCode: 400, statusMessage: 'slotId required' })

  const loaded = await loadBlockSeriesSlotRefs(club.id, slotId)
  if (!loaded.slots.length) {
    return {
      ok: true,
      count: 0,
      startDate: null,
      finishDate: null,
      guestName: '',
    }
  }

  const anchorRow = await prisma.slot.findFirst({
    where: { id: slotId, court: { clubId: club.id } },
    include: {
      bookings: {
        where: { status: { not: 'CANCELLED' } },
        select: { guestName: true, guestFamily: true, status: true },
        take: 1,
      },
    },
  })

  const startDate = loaded.slots[0]?.date || null
  const finishDate = loaded.slots[loaded.slots.length - 1]?.date || null
  const anchorBooking = anchorRow ? slotActiveBooking(anchorRow) : null
  const guestName = formatGuestDisplayName(
    anchorBooking?.guestName,
    anchorBooking?.guestFamily,
  )

  return {
    ok: true,
    count: loaded.slots.length,
    startDate,
    finishDate,
    guestName,
  }
})