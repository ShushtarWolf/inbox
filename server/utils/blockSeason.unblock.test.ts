import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const prisma = {
  court: { findFirst: vi.fn() },
  slot: { findFirst: vi.fn() },
  booking: { delete: vi.fn() },
  $transaction: vi.fn(),
}

vi.mock('./prisma', () => ({ prisma }))
vi.mock('./cancellations', () => ({ cancelCourtBooking: vi.fn() }))
vi.mock('./slots', () => ({
  ensureSlotsForDate: vi.fn(),
  formatHour: (h: number) => `${String(h).padStart(2, '0')}:00:00`,
}))
vi.mock('./seasonSlots', () => ({
  hourFromTime: (t: string) => Number.parseInt(String(t).slice(0, 2), 10),
}))

vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string; data?: unknown }) => {
  const err = new Error(input.statusMessage) as Error & typeof input
  err.statusCode = input.statusCode
  err.statusMessage = input.statusMessage
  if (input.data !== undefined) err.data = input.data
  return err
})

describe('season unblock', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => fn(prisma))
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-04T10:00:00+03:30'))
    prisma.court.findFirst.mockResolvedValue({
      id: 'court-1',
      openHour: 8,
      closeHour: 23,
      club: { openHour: 8, closeHour: 23 },
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('previews club-blocked sessions as unblockable and free as NOT_BLOCKED', async () => {
    prisma.slot.findFirst
      .mockResolvedValueOnce({
        id: 'slot-blocked',
        displayStatus: 'BLOCKED',
        booking: { source: 'CLUB', status: 'CONFIRMED' },
      })
      .mockResolvedValueOnce({
        id: 'slot-free',
        displayStatus: 'FREE',
        booking: null,
      })

    const { previewSeasonUnblock } = await import('./blockSeason')
    const result = await previewSeasonUnblock({
      clubId: 'club-1',
      sessions: [
        { courtId: 'court-1', date: '2026-12-05', startTime: '14:00' },
        { courtId: 'court-1', date: '2026-12-12', startTime: '14:00' },
      ],
    })

    expect(result.willUnblockCount).toBe(1)
    expect(result.willUnblock[0]?.slotId).toBe('slot-blocked')
    expect(result.skippedCount).toBe(1)
    expect(result.conflicts[0]?.reason).toBe('NOT_BLOCKED')
  })

  it('silently skips past sessions', async () => {
    const { previewSeasonUnblock } = await import('./blockSeason')
    const result = await previewSeasonUnblock({
      clubId: 'club-1',
      sessions: [{ courtId: 'court-1', date: '2026-12-01', startTime: '14:00' }],
    })
    expect(result.willUnblockCount).toBe(0)
    expect(result.skippedCount).toBe(0)
    expect(prisma.slot.findFirst).not.toHaveBeenCalled()
  })

  it('requires acceptSkips when conflicts remain', async () => {
    prisma.slot.findFirst
      .mockResolvedValueOnce({
        id: 'slot-blocked',
        displayStatus: 'BLOCKED',
        booking: { source: 'CLUB', status: 'CONFIRMED' },
      })
      .mockResolvedValueOnce({
        id: 'slot-free',
        displayStatus: 'FREE',
        booking: null,
      })

    const { applySeasonUnblock } = await import('./blockSeason')
    await expect(applySeasonUnblock({
      clubId: 'club-1',
      sessions: [
        { courtId: 'court-1', date: '2026-12-05', startTime: '14:00' },
        { courtId: 'court-1', date: '2026-12-12', startTime: '14:00' },
      ],
      acceptSkips: false,
    })).rejects.toMatchObject({ statusMessage: 'UNBLOCK_CONFLICTS_NEED_CONFIRM' })
  })
})
