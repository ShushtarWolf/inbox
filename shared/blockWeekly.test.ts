import { describe, expect, it } from 'vitest'
import {
  classifyBlockCandidate,
  classifyUnblockCandidate,
  compareSlotRefsByDateTime,
  expandWeeklyAnchorOccurrences,
  sortSlotRefsByDateTime,
} from './blockWeekly.ts'

describe('classifyBlockCandidate', () => {
  it('allows FREE and club BLOCKED; rejects occupied', () => {
    expect(classifyBlockCandidate({ displayStatus: 'FREE' })).toBe('BLOCKABLE')
    expect(classifyBlockCandidate({ displayStatus: 'BLOCKED' })).toBe('BLOCKABLE')
    expect(classifyBlockCandidate({
      displayStatus: 'BLOCKED',
      bookingStatus: 'CONFIRMED',
      bookingSource: 'CLUB',
    })).toBe('BLOCKABLE')
    expect(classifyBlockCandidate({
      displayStatus: 'BLOCKED',
      bookingStatus: 'CONFIRMED',
      bookingSource: 'APP',
    })).toBe('OCCUPIED')
    expect(classifyBlockCandidate({ displayStatus: 'RESERVED' })).toBe('OCCUPIED')
  })
})

describe('classifyUnblockCandidate', () => {
  it('allows club BLOCKED only', () => {
    expect(classifyUnblockCandidate({ displayStatus: 'FREE' })).toBe('NOT_BLOCKED')
    expect(classifyUnblockCandidate({ displayStatus: 'BLOCKED' })).toBe('UNBLOCKABLE')
    expect(classifyUnblockCandidate({
      displayStatus: 'BLOCKED',
      bookingStatus: 'CONFIRMED',
      bookingSource: 'CLUB',
    })).toBe('UNBLOCKABLE')
    expect(classifyUnblockCandidate({
      displayStatus: 'BLOCKED',
      bookingStatus: 'CONFIRMED',
      bookingSource: 'APP',
    })).toBe('NOT_CLUB')
  })
})

describe('expandWeeklyAnchorOccurrences', () => {
  it('expands multiple anchors across weeks without duplicate keys', () => {
    const rows = expandWeeklyAnchorOccurrences([
      { courtId: 'c1', anchorDate: '2026-09-23', startTime: '10:00:00' },
      { courtId: 'c1', anchorDate: '2026-09-23', startTime: '11:00:00' },
    ], 2)
    expect(rows).toHaveLength(4)
    expect(rows.filter((r) => r.startTime === '10:00')).toHaveLength(2)
    expect(rows.filter((r) => r.startTime === '11:00')).toHaveLength(2)
  })

  it('IB-93: orders by date then time (not time then date across weeks)', () => {
    const rows = expandWeeklyAnchorOccurrences([
      { courtId: 'c1', anchorDate: '2026-11-18', startTime: '09:00:00' },
      { courtId: 'c1', anchorDate: '2026-11-18', startTime: '10:00:00' },
      { courtId: 'c1', anchorDate: '2026-11-18', startTime: '11:00:00' },
    ], 3)
    expect(rows).toHaveLength(9)
    const keys = rows.map((r) => `${r.date} ${r.startTime}`)
    expect(keys).toEqual([
      '2026-11-18 09:00',
      '2026-11-18 10:00',
      '2026-11-18 11:00',
      '2026-11-25 09:00',
      '2026-11-25 10:00',
      '2026-11-25 11:00',
      '2026-12-02 09:00',
      '2026-12-02 10:00',
      '2026-12-02 11:00',
    ])
    for (let i = 1; i < rows.length; i += 1) {
      expect(compareSlotRefsByDateTime(rows[i - 1]!, rows[i]!)).toBeLessThanOrEqual(0)
    }
  })
})

describe('sortSlotRefsByDateTime', () => {
  it('sorts mixed rows by ISO datetime', () => {
    const shuffled = [
      { date: '2026-12-02', startTime: '09:00', courtId: 'a' },
      { date: '2026-11-18', startTime: '11:00', courtId: 'a' },
      { date: '2026-11-25', startTime: '10:00', courtId: 'a' },
      { date: '2026-11-18', startTime: '09:00', courtId: 'a' },
    ]
    expect(sortSlotRefsByDateTime(shuffled).map((r) => `${r.date} ${r.startTime}`)).toEqual([
      '2026-11-18 09:00',
      '2026-11-18 11:00',
      '2026-11-25 10:00',
      '2026-12-02 09:00',
    ])
  })
})
