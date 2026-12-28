import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  resolveDeskNotifyGroupIds,
  linkDeskUnpaidOnlinePayBatch,
} from './deskNotifyGroup'

describe('resolveDeskNotifyGroupIds', () => {
  it('appends the current booking id (last hour of multi-hour create)', () => {
    expect(resolveDeskNotifyGroupIds(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
    expect(resolveDeskNotifyGroupIds(undefined, 'only')).toEqual(['only'])
  })

  it('dedupes ids', () => {
    expect(resolveDeskNotifyGroupIds(['a', 'a'], 'a')).toEqual(['a'])
  })
})

describe('linkDeskUnpaidOnlinePayBatch', () => {
  const paymentUpdate = vi.fn()
  const tx = {
    payment: {
      findMany: vi.fn(),
      update: paymentUpdate,
    },
  }

  beforeEach(() => {
    vi.clearAllMocks()
    tx.payment.findMany.mockResolvedValue([
      { bookingId: 'b1', amount: 400_000, status: 'PAY_AT_CLUB', metadataJson: null },
      { bookingId: 'b2', amount: 350_000, status: 'PAY_AT_CLUB', metadataJson: null },
    ])
  })

  it('combines amounts on primary and covers siblings', async () => {
    await linkDeskUnpaidOnlinePayBatch(tx as never, ['b1', 'b2'])
    expect(paymentUpdate).toHaveBeenCalledTimes(2)
    const primary = paymentUpdate.mock.calls.find((c) => c[0].where.bookingId === 'b1')![0]
    expect(primary.data.amount).toBe(750_000)
    const meta = JSON.parse(primary.data.metadataJson)
    expect(meta.groupSiblingBookingIds).toEqual(['b2'])
    const sibling = paymentUpdate.mock.calls.find((c) => c[0].where.bookingId === 'b2')![0]
    expect(sibling.data.amount).toBe(0)
    expect(JSON.parse(sibling.data.metadataJson).coveredByBookingId).toBe('b1')
  })
})