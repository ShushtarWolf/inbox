import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  resolveDeskNotifyGroupIds,
  linkDeskUnpaidOnlinePayBatch,
  unsplitDeskPayLinkBatchPayments,
  deskPayLinkBatchMetaActive,
  clearDeskPayLinkBatchMeta,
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

describe('deskPayLinkBatchMetaActive', () => {
  it('detects pay-link batch but not season rows', () => {
    expect(deskPayLinkBatchMetaActive(JSON.stringify({ coveredByBookingId: 'b1' }))).toBe(true)
    expect(deskPayLinkBatchMetaActive(JSON.stringify({ groupSiblingBookingIds: ['b2'] }))).toBe(true)
    expect(deskPayLinkBatchMetaActive(JSON.stringify({ seasonBookingId: 's1', coveredByBookingId: 'b1' }))).toBe(false)
    expect(deskPayLinkBatchMetaActive(null)).toBe(false)
  })
})

describe('unsplitDeskPayLinkBatchPayments', () => {
  const paymentUpdate = vi.fn()
  const tx = {
    payment: {
      findMany: vi.fn(),
      update: paymentUpdate,
    },
    booking: { update: vi.fn() },
  }

  beforeEach(() => {
    vi.clearAllMocks()
    tx.payment.findMany.mockResolvedValue([
      {
        id: 'p1',
        bookingId: 'b1',
        amount: 800_000,
        status: 'PAY_AT_CLUB',
        metadataJson: JSON.stringify({
          sessionPrice: 400_000,
          groupSiblingBookingIds: ['b2'],
        }),
      },
      {
        id: 'p2',
        bookingId: 'b2',
        amount: 0,
        status: 'PAY_AT_CLUB',
        metadataJson: JSON.stringify({ sessionPrice: 400_000, coveredByBookingId: 'b1' }),
      },
    ])
  })

  it('restores sessionPrice amounts and clears batch metadata', async () => {
    await unsplitDeskPayLinkBatchPayments(tx as never, ['b1', 'b2'])
    expect(paymentUpdate).toHaveBeenCalledTimes(2)
    for (const call of paymentUpdate.mock.calls) {
      const data = call[0].data
      expect(data.amount).toBe(400_000)
      const meta = JSON.parse(data.metadataJson)
      expect(clearDeskPayLinkBatchMeta({ ...meta, coveredByBookingId: 'x' })).toEqual(meta)
      expect(meta.coveredByBookingId).toBeUndefined()
      expect(meta.groupSiblingBookingIds).toBeUndefined()
    }
  })
})