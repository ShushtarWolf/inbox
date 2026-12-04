import { beforeEach, describe, expect, it, vi } from 'vitest'

const findMany = vi.fn()
const findFirstTx = vi.fn()
const updateMany = vi.fn()

vi.mock('./prisma', () => ({ prisma: {} }))

const db = {
  payment: {
    findMany: (...args: unknown[]) => findMany(...args),
    updateMany: (...args: unknown[]) => updateMany(...args),
  },
  walletTransaction: {
    findFirst: (...args: unknown[]) => findFirstTx(...args),
  },
}

import { supersedePendingTopUpPayments } from './paymentSync'

describe('supersedePendingTopUpPayments', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findFirstTx.mockResolvedValue(null)
  })

  it('regression: only supersedes rows still PENDING_ONLINE', async () => {
    findMany.mockResolvedValue([
      { id: 'pay-old', metadataJson: '{}' },
    ])
    updateMany.mockResolvedValue({ count: 1 })

    await supersedePendingTopUpPayments('user-1', db as never)

    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'pay-old', status: 'PENDING_ONLINE' },
      data: expect.objectContaining({ status: 'FAILED' }),
    }))
  })

  it('preservation: skips when callback already moved payment to PAID', async () => {
    findMany.mockResolvedValue([
      { id: 'pay-settling', metadataJson: '{}' },
    ])
    updateMany.mockResolvedValue({ count: 0 })

    await supersedePendingTopUpPayments('user-1', db as never)

    expect(updateMany).toHaveBeenCalled()
    const meta = JSON.parse(String(updateMany.mock.calls[0][0].data.metadataJson))
    expect(meta.superseded).toBe(true)
  })

  it('preservation: skips when top-up already credited', async () => {
    findMany.mockResolvedValue([{ id: 'pay-done', metadataJson: '{}' }])
    findFirstTx.mockResolvedValue({ id: 'tx-1' })

    await supersedePendingTopUpPayments('user-1', db as never)

    expect(updateMany).not.toHaveBeenCalled()
  })
})