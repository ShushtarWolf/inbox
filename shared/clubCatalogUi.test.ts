import { describe, expect, it } from 'vitest'
import {
  bookableClubsFirst,
  compareClubsBookableFirst,
  isBookableClubListing,
  pickBookableHomeRailClubs,
} from './clubCatalogUi.ts'

describe('clubCatalogUi', () => {
  it('treats listOnly as non-bookable', () => {
    expect(isBookableClubListing({ listOnly: true })).toBe(false)
    expect(isBookableClubListing({})).toBe(true)
  })

  it('sorts bookable clubs before list-only', () => {
    const ordered = bookableClubsFirst([
      { id: 'a', listOnly: true },
      { id: 'b' },
      { id: 'c', listOnly: true },
    ])
    expect(ordered.map((c) => c.id)).toEqual(['b', 'a', 'c'])
    expect(compareClubsBookableFirst({ listOnly: true }, {})).toBeGreaterThan(0)
  })

  it('picks only bookable clubs for home rails', () => {
    const clubs = [
      { id: '1', listOnly: true, sports: ['tennis'] },
      { id: '2', sports: ['tennis'] },
      { id: '3', sports: ['padel'] },
      { id: '4', sports: ['tennis'] },
    ]
    expect(pickBookableHomeRailClubs(clubs, { sportSlug: 'tennis', limit: 2 }).map((c) => c.id)).toEqual([
      '2',
      '4',
    ])
    expect(
      pickBookableHomeRailClubs(clubs, { sportSlug: 'tennis', excludeIds: new Set(['2']), limit: 1 }).map(
        (c) => c.id,
      ),
    ).toEqual(['4'])
  })
})