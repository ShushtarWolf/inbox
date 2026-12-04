import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  coachTimeIntervalsOverlap,
  findCoachAvailabilityForSession,
  findCoachTimeConflict,
} from './coachTimeConflict'

const coachSessionFindFirst = vi.fn()
const bookingFindFirst = vi.fn()
const queryRaw = vi.fn()

vi.stubGlobal('prisma', {
  coachSession: { findFirst: coachSessionFindFirst },
  booking: { findFirst: bookingFindFirst },
})

describe('coachTimeIntervalsOverlap', () => {
  it('detects partial overlap when existing ends after requested start', () => {
    expect(coachTimeIntervalsOverlap('18:00', '19:00', '18:30', '19:30')).toBe(true)
  })

  it('returns false for adjacent non-overlapping intervals', () => {
    expect(coachTimeIntervalsOverlap('18:00', '19:00', '19:00', '20:00')).toBe(false)
  })
})

describe('findCoachAvailabilityForSession', () => {
  const availability = [
    { dayOfWeek: 1, startTime: '09:00', endTime: '19:00' },
  ]

  it('rejects session that extends past availability end (regression)', () => {
    expect(findCoachAvailabilityForSession(availability, 1, '18:30', '19:30')).toBeUndefined()
  })

  it('accepts fully contained session', () => {
    expect(findCoachAvailabilityForSession(availability, 1, '18:00', '19:00')).toEqual(availability[0])
  })
})

describe('findCoachTimeConflict (interval overlap)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    coachSessionFindFirst.mockResolvedValue(null)
    bookingFindFirst.mockResolvedValue(null)
  })

  it('queries marketplace sessions with interval overlap (not exact start)', async () => {
    await findCoachTimeConflict('coach-1', '2099-01-01', '18:30', '19:30')
    expect(coachSessionFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          startTime: { lt: '19:30' },
          endTime: { gt: '18:30' },
        }),
      }),
    )
  })

  it('detects active marketplace coach session', async () => {
    coachSessionFindFirst.mockResolvedValue({ id: 's1' })
    const conflict = await findCoachTimeConflict('coach-1', '2099-01-01', '18:00', '19:00')
    expect(conflict).toEqual({ kind: 'coach_session', sessionId: 's1' })
    expect(bookingFindFirst).not.toHaveBeenCalled()
  })

  it('detects court booking tagged with coach at overlapping slot', async () => {
    bookingFindFirst.mockResolvedValue({ id: 'b1' })
    const conflict = await findCoachTimeConflict('coach-1', '2099-01-01', '18:30', '19:30')
    expect(conflict).toEqual({ kind: 'court_booking', bookingId: 'b1' })
    expect(bookingFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          slot: expect.objectContaining({
            startTime: { lt: '19:30' },
            endTime: { gt: '18:30' },
          }),
        }),
      }),
    )
  })

  it('returns null when coach is free', async () => {
    expect(await findCoachTimeConflict('coach-1', '2099-01-01', '18:00', '19:00')).toBeNull()
  })
})

describe('assertCoachTimeAvailable coach row lock', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    coachSessionFindFirst.mockResolvedValue(null)
    bookingFindFirst.mockResolvedValue(null)
    queryRaw.mockResolvedValue([])
  })

  it('locks coach row inside a transaction client', async () => {
    const tx = {
      coachSession: { findFirst: coachSessionFindFirst },
      booking: { findFirst: bookingFindFirst },
      $queryRaw: queryRaw,
    }
    const { assertCoachTimeAvailable } = await import('./coachTimeConflict')
    await assertCoachTimeAvailable('coach-1', '2099-01-01', '18:00', tx as never, '19:00')
    expect(queryRaw).toHaveBeenCalled()
  })
})