import { describe, expect, it } from 'vitest'
import { buildHomeClubDetailQuery } from './homeClubDetailQuery.ts'

describe('buildHomeClubDetailQuery', () => {
  it('preserves sport, city, date, and normalized time-of-day for suggested club cards', () => {
    expect(
      buildHomeClubDetailQuery({
        sport: 'tennis',
        city: 'تهران',
        date: '2026-12-10',
        tod: 'afternoon',
      }),
    ).toEqual({
      sport: 'tennis',
      city: 'تهران',
      date: '2026-12-10',
      tod: 'afternoon',
    })
  })

  it('omits empty filters', () => {
    expect(buildHomeClubDetailQuery({ sport: '', city: '', date: '', tod: '' })).toEqual({})
    expect(buildHomeClubDetailQuery({ date: '2026-12-10', tod: '' })).toEqual({ date: '2026-12-10' })
  })

  it('does not drop sport/city when only date was present on old clubHref (regression)', () => {
    const full = buildHomeClubDetailQuery({ sport: 'padel', city: 'شیراز', date: '2026-01-01', tod: 'evening' })
    expect(full.sport).toBe('padel')
    expect(full.city).toBe('شیراز')
    expect(full.date).toBe('2026-01-01')
    expect(full.tod).toBe('evening')
  })
})