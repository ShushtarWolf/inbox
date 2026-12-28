/**
 * Desk multi-hour payment grouping: covered siblings stay at 0; primary holds combined unpaid total.
 */
import { describe, expect, it, vi } from 'vitest'
import { applyDeskGroupExistingPaymentWrite } from '../../utils/deskGroupPayment'

function txMock(stores: {
  payments: Record<string, { amount: number; status: string; metadataJson: string | null }>
}) {
  return {
    payment: {
      findUnique: vi.fn(async ({ where }: { where: { bookingId: string } }) => {
        const row = stores.payments[where.bookingId]
        return row ? { bookingId: where.bookingId, ...row } : null
      }),
      update: vi.fn(async ({ where, data }: { where: { bookingId: string }, data: { amount?: number, metadataJson?: string } }) => {
        const row = stores.payments[where.bookingId]
        if (!row) throw new Error('missing payment')
        if (typeof data.amount === 'number') row.amount = data.amount
        if (data.metadataJson) row.metadataJson = data.metadataJson
      }),
    },
  }
}

describe('applyDeskGroupExistingPaymentWrite', () => {
  it('covered unpaid sibling edit adjusts primary combined amount, sibling stays 0', async () => {
    const stores = {
      payments: {
        primary: {
          amount: 800_000,
          status: 'PAY_AT_CLUB',
          metadataJson: JSON.stringify({
            groupPrimaryBookingId: 'primary',
            groupSiblingBookingIds: ['sib'],
            sessionPrice: 400_000,
          }),
        },
        sib: {
          amount: 0,
          status: 'PAY_AT_CLUB',
          metadataJson: JSON.stringify({
            coveredByBookingId: 'primary',
            sessionPrice: 400_000,
          }),
        },
      },
    }
    const tx = txMock(stores)
    const result = await applyDeskGroupExistingPaymentWrite({
      bookingId: 'sib',
      clubId: 'club-1',
      sessionAmount: 350_000,
      paymentStatus: 'PAY_AT_CLUB',
      previousPayment: stores.payments.sib,
      becomingPaid: false,
      becomingUnpaid: false,
      discountMeta: null,
      db: tx as never,
    })
    expect(result.amount).toBe(0)
    expect(stores.payments.primary.amount).toBe(750_000)
  })

  it('covered sibling cash mark-paid takes session amount and reduces primary', async () => {
    const stores = {
      payments: {
        primary: {
          amount: 800_000,
          status: 'PAY_AT_CLUB',
          metadataJson: JSON.stringify({
            groupPrimaryBookingId: 'primary',
            groupSiblingBookingIds: ['sib'],
            sessionPrice: 400_000,
          }),
        },
        sib: {
          amount: 0,
          status: 'PAY_AT_CLUB',
          metadataJson: JSON.stringify({
            coveredByBookingId: 'primary',
            sessionPrice: 400_000,
          }),
        },
      },
    }
    const tx = txMock(stores)
    const result = await applyDeskGroupExistingPaymentWrite({
      bookingId: 'sib',
      clubId: 'club-1',
      sessionAmount: 400_000,
      paymentStatus: 'PAID',
      previousPayment: stores.payments.sib,
      becomingPaid: true,
      becomingUnpaid: false,
      discountMeta: null,
      db: tx as never,
    })
    expect(result.amount).toBe(400_000)
    expect(stores.payments.primary.amount).toBe(400_000)
    const primaryMeta = JSON.parse(stores.payments.primary.metadataJson!)
    expect(primaryMeta.groupSiblingBookingIds).toEqual([])
  })
})