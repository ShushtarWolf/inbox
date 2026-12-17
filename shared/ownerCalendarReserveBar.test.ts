import { describe, expect, it } from 'vitest'
import { ownerCalendarReserveBarKind } from './ownerCalendarReserveBar.ts'

describe('ownerCalendarReserveBarKind', () => {
  it('uses club burgundy for desk / owner-made reserves', () => {
    expect(ownerCalendarReserveBarKind({ source: 'CLUB' })).toBe('club')
  })

  it('keeps Inbox / PLATFORM as cash crimson', () => {
    expect(ownerCalendarReserveBarKind({ source: 'PLATFORM' })).toBe('cash')
    expect(ownerCalendarReserveBarKind({})).toBe('cash')
  })

  it('lets season and coach win over club', () => {
    expect(ownerCalendarReserveBarKind({ source: 'CLUB', recurring: true })).toBe('recurring')
    expect(ownerCalendarReserveBarKind({ source: 'CLUB', coachId: 'c1' })).toBe('coach')
  })

  it('prefers club over unpaid / IPG for desk reserves', () => {
    expect(ownerCalendarReserveBarKind({ source: 'CLUB', unpaid: true })).toBe('club')
    expect(ownerCalendarReserveBarKind({ source: 'CLUB', ipg: true })).toBe('club')
  })

  it('uses unpaid / IPG for platform when not club', () => {
    expect(ownerCalendarReserveBarKind({ source: 'PLATFORM', unpaid: true })).toBe('unpaid')
    expect(ownerCalendarReserveBarKind({ source: 'PLATFORM', ipg: true })).toBe('ipg')
  })

  it('keeps online IPG distinct from desk club and cash', () => {
    expect(ownerCalendarReserveBarKind({ source: 'PLATFORM', ipg: true })).toBe('ipg')
    expect(ownerCalendarReserveBarKind({ source: 'CLUB', ipg: true })).toBe('club')
    expect(ownerCalendarReserveBarKind({ source: 'PLATFORM' })).toBe('cash')
  })

  it('ignores coach when pilotNoCoach', () => {
    expect(ownerCalendarReserveBarKind({ source: 'CLUB', coachId: 'c1', pilotNoCoach: true })).toBe('club')
  })
})
