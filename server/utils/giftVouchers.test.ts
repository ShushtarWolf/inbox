import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { GiftVoucherCode } from '@prisma/client'
import {
  assertGiftVoucherUsable,
  assertCampaignBudgetForIssue,
  planGiftVoucherCodesForIssue,
  redeemGiftVoucherCode,
} from './giftVouchers'

const giftVoucherCodeFindUnique = vi.fn()

const giftVoucherCodeUpdateMany = vi.fn()
const giftVoucherCodeFindUniqueOrThrow = vi.fn()
const giftVoucherCampaignUpdate = vi.fn()
const giftVoucherCampaignFindUniqueOrThrow = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {},
}))

function baseRow(overrides: Partial<GiftVoucherCode> = {}): GiftVoucherCode {
  return {
    id: 'gv-1',
    code: 'GVTEST',
    amountToman: 100_000,
    expiresAt: new Date(Date.now() + 86_400_000),
    status: 'ACTIVE',
    revokedAt: null,
    redeemedAt: null,
    createdAt: new Date(),
    campaignId: 'camp-1',
    redeemedByUserId: null,
    redeemedBookingId: null,
    redeemedPaymentId: null,
    ...overrides,
  }
}

describe('assertGiftVoucherUsable', () => {
  it('throws for expired active code', () => {
    expect(() => assertGiftVoucherUsable(baseRow({
      expiresAt: new Date(Date.now() - 1000),
    }))).toThrow()
  })
})

describe('assertCampaignBudgetForIssue', () => {
  beforeEach(() => {
    giftVoucherCampaignFindUniqueOrThrow.mockReset()
  })

  it('refuses issue over budget cap', async () => {
    giftVoucherCampaignFindUniqueOrThrow.mockResolvedValue({
      id: 'camp-1',
      budgetCapToman: 500_000,
      issuedAmountToman: 400_000,
    })
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      giftVoucherCampaign: {
        findUniqueOrThrow: giftVoucherCampaignFindUniqueOrThrow,
      },
    }
    await expect(assertCampaignBudgetForIssue(tx as never, 'camp-1', 200_000)).rejects.toMatchObject({
      statusMessage: 'GIFT_VOUCHER_CAMPAIGN_BUDGET_EXCEEDED',
    })
  })
})

describe('planGiftVoucherCodesForIssue', () => {
  beforeEach(() => {
    giftVoucherCodeFindUnique.mockReset()
    giftVoucherCodeFindUnique.mockResolvedValue(null)
  })

  it('returns a single custom vanity code', async () => {
    const tx = { giftVoucherCode: { findUnique: giftVoucherCodeFindUnique } }
    const codes = await planGiftVoucherCodesForIssue(tx as never, {
      count: 1,
      customCode: 'golzan',
    })
    expect(codes).toEqual(['GOLZAN'])
  })

  it('builds prefixed batch codes', async () => {
    const tx = { giftVoucherCode: { findUnique: giftVoucherCodeFindUnique } }
    const codes = await planGiftVoucherCodesForIssue(tx as never, {
      count: 2,
      codePrefix: 'TOPTALA',
    })
    expect(codes).toHaveLength(2)
    expect(codes[0]).toMatch(/^TOPTALA-[A-F0-9]{4}$/)
    expect(codes[1]).toMatch(/^TOPTALA-[A-F0-9]{4}$/)
    expect(codes[0]).not.toBe(codes[1])
  })
})

describe('redeemGiftVoucherCode', () => {
  beforeEach(() => {
    giftVoucherCodeUpdateMany.mockReset()
    giftVoucherCodeFindUniqueOrThrow.mockReset()
    giftVoucherCampaignUpdate.mockReset()
  })

  it('fails when concurrent redeem wins race', async () => {
    giftVoucherCodeUpdateMany.mockResolvedValue({ count: 0 })
    const tx = {
      giftVoucherCode: { updateMany: giftVoucherCodeUpdateMany, findUniqueOrThrow: giftVoucherCodeFindUniqueOrThrow },
      giftVoucherCampaign: { update: giftVoucherCampaignUpdate },
    }
    await expect(redeemGiftVoucherCode(tx as never, {
      giftVoucherId: 'gv-1',
      userId: 'u-1',
      bookingId: 'b-1',
      paymentId: 'p-1',
      redeemedAmountToman: 50_000,
    })).rejects.toMatchObject({ statusMessage: 'GIFT_VOUCHER_USED' })
  })

  it('increments campaign redeemed total on success', async () => {
    giftVoucherCodeUpdateMany.mockResolvedValue({ count: 1 })
    giftVoucherCodeFindUniqueOrThrow.mockResolvedValue({ campaignId: 'camp-1' })
    const tx = {
      giftVoucherCode: { updateMany: giftVoucherCodeUpdateMany, findUniqueOrThrow: giftVoucherCodeFindUniqueOrThrow },
      giftVoucherCampaign: { update: giftVoucherCampaignUpdate },
    }
    await redeemGiftVoucherCode(tx as never, {
      giftVoucherId: 'gv-1',
      userId: 'u-1',
      bookingId: 'b-1',
      paymentId: 'p-1',
      redeemedAmountToman: 50_000,
    })
    expect(giftVoucherCampaignUpdate).toHaveBeenCalledWith({
      where: { id: 'camp-1' },
      data: { redeemedAmountToman: { increment: 50_000 } },
    })
  })
})