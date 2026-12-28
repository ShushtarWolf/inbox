import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const prisma = {
  slot: { findFirst: vi.fn(), update: vi.fn() },
  $transaction: vi.fn(),
  booking: { delete: vi.fn() },
}

vi.mock('./prisma', () => ({ prisma }))
vi.mock('./cancellations', () => ({ cancelCourtBooking: vi.fn() }))
vi.mock('./slots', () => ({
  ensureSlotsForDate: vi.fn(),
  formatHour: (h: number) => `${String(h).padStart(2, '0')}:00:00`,
}))

vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string; data?: unknown }) => {
  const err = new Error(input.statusMessage) as Error & typeof input
  err.statusCode = input.statusCode
  err.statusMessage = input.statusMessage
  if (input.data !== undefined) err.data = input.data
  return err
})

describe('unblock desk hold (IB-17)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => fn(prisma))
  })

  it('deletes CLUB hold without payment instead of cancel+phantom finance row', async () => {
    prisma.slot.findFirst.mockResolvedValue({
      id: 'slot-1',
      displayStatus: 'BLOCKED',
      bookings: [{
        id: 'b1',
        source: 'CLUB',
        status: 'CONFIRMED',
        userId: null,
        packageDraftId: null,
        coachId: null,
        payment: null,
      }],
    })

    const { applyUnblockSlotIds } = await import('./blockWeekly')
    await applyUnblockSlotIds({ clubId: 'club-1', slotIds: ['slot-1'] })

    expect(prisma.booking.delete).toHaveBeenCalledWith({ where: { id: 'b1' } })
    expect(prisma.slot.update).toHaveBeenCalledWith({
      where: { id: 'slot-1' },
      data: { displayStatus: 'FREE' },
    })
    const { cancelCourtBooking } = await import('./cancellations')
    expect(cancelCourtBooking).not.toHaveBeenCalled()
  })
})

describe('weekly unblock series (IB-77)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => fn(prisma))
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-04T10:00:00+03:30'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function clubBlockedSlot(id: string, date: string, startTime = '14:00:00') {
    return {
      id,
      displayStatus: 'BLOCKED',
      bookings: [{
        id: `b-${id}`,
        source: 'CLUB',
        status: 'CONFIRMED',
        userId: null,
        packageDraftId: null,
        coachId: null,
        payment: null,
      }],
      court: { clubId: 'club-1' },
      date,
      startTime,
    }
  }

  it('previewWeeklyUnblock lists today plus future weekly occurrences (skips past)', async () => {
    const findFirst = vi.fn()
      .mockResolvedValueOnce(clubBlockedSlot('s0', '2026-12-04'))
      .mockResolvedValueOnce(clubBlockedSlot('s1', '2026-12-11'))
      .mockResolvedValueOnce(clubBlockedSlot('s2', '2026-12-18'))
    prisma.slot.findFirst = findFirst

    const { previewWeeklyUnblock, applyWeeklyUnblock } = await import('./blockWeekly')
    const preview = await previewWeeklyUnblock({
      clubId: 'club-1',
      anchors: [{ courtId: 'court-1', anchorDate: '2026-12-04', startTime: '14:00:00' }],
      weeks: 3,
    })

    expect(preview.willUnblockCount).toBe(3)
    expect(preview.willUnblock.map((r) => r.date)).toEqual(['2026-12-04', '2026-12-11', '2026-12-18'])

    const dateToSlotId: Record<string, string> = {
      '2026-12-04': 's0',
      '2026-12-11': 's1',
      '2026-12-18': 's2',
    }
    prisma.slot.findFirst.mockImplementation((args: { where: { id?: string; date?: string } }) => {
      const date = args.where.date
        || (args.where.id
          ? Object.entries(dateToSlotId).find(([, id]) => id === args.where.id)?.[0]
          : undefined)
      if (!date) return Promise.resolve(null)
      const slotId = dateToSlotId[date] || `s-${date}`
      return Promise.resolve(clubBlockedSlot(slotId, date))
    })

    const result = await applyWeeklyUnblock({
      clubId: 'club-1',
      anchors: [{ courtId: 'court-1', anchorDate: '2026-12-04', startTime: '14:00:00' }],
      weeks: 3,
      acceptSkips: true,
    })

    expect(result.count).toBe(3)
    expect(prisma.booking.delete).toHaveBeenCalledTimes(3)
  })

  it('applyUnblockSlotIds only touches the explicit anchor (single day)', async () => {
    prisma.slot.findFirst.mockResolvedValue(clubBlockedSlot('only', '2026-12-04'))

    const { applyUnblockSlotIds } = await import('./blockWeekly')
    await applyUnblockSlotIds({ clubId: 'club-1', slotIds: ['only'] })

    expect(prisma.booking.delete).toHaveBeenCalledTimes(1)
  })

  it('previewWeeklyUnblock skips past weeks in the anchor window', async () => {
    prisma.slot.findFirst = vi.fn()
      .mockResolvedValueOnce(clubBlockedSlot('s1', '2026-12-11'))
      .mockResolvedValueOnce(clubBlockedSlot('s2', '2026-12-18'))

    const { previewWeeklyUnblock } = await import('./blockWeekly')
    const preview = await previewWeeklyUnblock({
      clubId: 'club-1',
      anchors: [{ courtId: 'court-1', anchorDate: '2026-11-20', startTime: '14:00:00' }],
      weeks: 4,
    })

    expect(preview.willUnblock.map((r) => r.date)).toEqual(['2026-12-04', '2026-12-11'])
    expect(preview.willUnblockCount).toBe(2)
  })
})