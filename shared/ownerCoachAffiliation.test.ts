import { describe, expect, it } from 'vitest'
import {
  affiliationStatus,
  parseClubSessionPrice,
} from './ownerCoachAffiliation.ts'

describe('parseClubSessionPrice', () => {
  it('parses integers and ignores invalid', () => {
    expect(parseClubSessionPrice(450_000)).toBe(450_000)
    expect(parseClubSessionPrice('1,200,000')).toBe(1_200_000)
    expect(parseClubSessionPrice('')).toBeNull()
    expect(parseClubSessionPrice(-1)).toBeNull()
    expect(parseClubSessionPrice('abc')).toBeNull()
  })
})

describe('affiliationStatus', () => {
  it('maps active flag', () => {
    expect(affiliationStatus(true)).toBe('ACTIVE')
    expect(affiliationStatus(false)).toBe('PENDING')
  })
})