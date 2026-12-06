import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const prisma = {
  slot: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
  },
}

vi.mock('./prisma', () => ({ prisma }))
vi.mock('./blockWeekly', () => ({
  applyUnblockSlotIds: vi.fn(async () => ({ ok: true, count: 2 })),
}))

function deskBlockSlot(id: string, date: string, guestMobile = '09121234567') {
  return {
    id,
    courtId: 'court-1',
    date,
    startTime: '14:00:00',
    displayStatus: 'BLOCKED',
    booking: {
      status: 'CONFIRMED',
      source: 'CLUB',
      packageDraftId: null,
      coachId: null,
      guestName: 'Test',
      guestFamily: 'Guest',
      guestMobile,
      payment: null,
    },
  }
}

describe('blockSeries', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-04T10:00:00+03:30'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('groups weekly club blocks on same court and guest', async () => {
    const anchor = deskBlockSlot('s0', '2026-12-04')
    prisma.slot.findFirst.mockResolvedValue(anchor)
    prisma.slot.findMany.mockResolvedValue([
      anchor,
      deskBlockSlot('s1', '2026-12-11'),
      deskBlockSlot('s2', '2026-12-18'),
    ])

    const { loadBlockSeriesSlotRefs } = await import('./blockSeries')
    const res = await loadBlockSeriesSlotRefs('club-1', 's0')
    expect(res.slots).toHaveLength(3)
    expect(res.slots.map((row) => row.date)).toEqual(['2026-12-04', '2026-12-11', '2026-12-18'])
  })

  it('future scope skips occurrences before anchor date', async () => {
    const anchor = deskBlockSlot('s1', '2026-12-11')
    prisma.slot.findFirst.mockResolvedValue(anchor)
    prisma.slot.findMany.mockResolvedValue([
      deskBlockSlot('s0', '2026-12-04'),
      anchor,
      deskBlockSlot('s2', '2026-12-18'),
    ])

    const { applyBlockSeriesUnblock } = await import('./blockSeries')
    const { applyUnblockSlotIds } = await import('./blockWeekly')
    await applyBlockSeriesUnblock({ clubId: 'club-1', anchorSlotId: 's1', scope: 'future' })
    expect(applyUnblockSlotIds).toHaveBeenCalledWith({
      clubId: 'club-1',
      slotIds: ['s1', 's2'],
    })
  })
})