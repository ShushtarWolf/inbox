import { beforeEach, describe, expect, it, vi } from 'vitest'

const giftVoucherCodeFindUnique = vi.fn()
const giftVoucherCodeUpdateMany = vi.fn()
const giftVoucherCodeFindUniqueOrThrow = vi.fn()
const giftVoucherCampaignUpdate = vi.fn()
const transaction = vi.fn()

vi.mock('../../../../../utils/adminAuth', () => ({
  requireAdminSecret: vi.fn(),
}))

vi.stubGlobal('prisma', {
  $transaction: (...args: unknown[]) => transaction(...args),
})

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('getRouterParam', () => 'gv-code-1')
vi.stubGlobal('getHeader', () => 'test-admin-secret')
process.env.ADMIN_PROVISION_SECRET = 'test-admin-secret'
vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})

describe('admin gift voucher revoke guard', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn({
      giftVoucherCode: {
        findUnique: giftVoucherCodeFindUnique,
        updateMany: giftVoucherCodeUpdateMany,
        findUniqueOrThrow: giftVoucherCodeFindUniqueOrThrow,
      },
      giftVoucherCampaign: { update: giftVoucherCampaignUpdate },
      payment: {
        findUnique: vi.fn().mockResolvedValue({
          status: 'PAID',
          bookingId: 'b-1',
          gatewayRef: null,
          metadataJson: null,
        }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      booking: {
        findUnique: vi.fn().mockResolvedValue({ status: 'CONFIRMED' }),
      },
    }))
    giftVoucherCodeFindUnique.mockResolvedValue({
      id: 'gv-code-1',
      status: 'RESERVED',
      campaignId: 'camp-1',
      amountToman: 50_000,
      redeemedPaymentId: 'pay-1',
      redeemedBookingId: 'b-1',
    })
  })

  it('refuses revoke for RESERVED code with PAID linked payment', async () => {
    const handler = (await import('./[id]/revoke.post')).default
    await expect(handler({} as never)).rejects.toMatchObject({
      statusCode: 409,
      message: 'GIFT_VOUCHER_RESERVED_CHECKOUT_PENDING',
    })
    expect(giftVoucherCodeUpdateMany).not.toHaveBeenCalled()
  })
})