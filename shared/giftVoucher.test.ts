import { describe, expect, it } from 'vitest'
import {
  applyGiftVoucherToSubtotal,
  deriveGiftVoucherDisplayStatus,
  evaluateGiftVoucherUsable,
  evaluateVanityGiftVoucherCode,
  normalizeVanityGiftVoucherCode,
  settlementGrossWithGiftVoucher,
} from './giftVoucher.ts'

describe('normalizeVanityGiftVoucherCode', () => {
  it('strips spaces and uppercases Latin', () => {
    expect(normalizeVanityGiftVoucherCode('  golzan  ')).toBe('GOLZAN')
  })

  it('normalizes Persian digits', () => {
    expect(normalizeVanityGiftVoucherCode('گل۱۲')).toBe('گل12')
  })
})

describe('evaluateVanityGiftVoucherCode', () => {
  it('accepts cute Latin names', () => {
    expect(evaluateVanityGiftVoucherCode('TOPTALA').ok).toBe(true)
  })

  it('rejects too-short codes', () => {
    expect(evaluateVanityGiftVoucherCode('AB').ok).toBe(false)
  })
})

describe('applyGiftVoucherToSubtotal', () => {
  it('caps gift at subtotal for full coverage', () => {
    expect(applyGiftVoucherToSubtotal(500_000, 800_000)).toEqual({
      subtotalBeforeGift: 500_000,
      giftAmount: 500_000,
      total: 0,
    })
  })

  it('supports partial coverage', () => {
    expect(applyGiftVoucherToSubtotal(800_000, 200_000)).toEqual({
      subtotalBeforeGift: 800_000,
      giftAmount: 200_000,
      total: 600_000,
    })
  })
})

describe('evaluateGiftVoucherUsable', () => {
  const future = new Date(Date.now() + 86_400_000)
  it('rejects revoked, redeemed, and reserved', () => {
    expect(evaluateGiftVoucherUsable({ status: 'REVOKED', expiresAt: future }).ok).toBe(false)
    expect(evaluateGiftVoucherUsable({ status: 'REDEEMED', expiresAt: future }).ok).toBe(false)
    expect(evaluateGiftVoucherUsable({ status: 'RESERVED', expiresAt: future }).ok).toBe(false)
  })
})

describe('deriveGiftVoucherDisplayStatus', () => {
  it('marks ACTIVE past expiry as EXPIRED', () => {
    const past = new Date(Date.now() - 1000)
    expect(deriveGiftVoucherDisplayStatus({ status: 'ACTIVE', expiresAt: past })).toBe('EXPIRED')
  })
})

describe('settlementGrossWithGiftVoucher', () => {
  it('adds gift metadata to athlete-paid amount', () => {
    expect(settlementGrossWithGiftVoucher(300_000, { giftVoucherAmount: 200_000 })).toBe(500_000)
  })
})