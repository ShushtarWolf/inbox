import { beforeEach, describe, expect, it, vi } from 'vitest'

const paymentFindUnique = vi.fn()
const creditOwnerInner = vi.fn()

vi.stubGlobal('prisma', {
  payment: { findUnique: (...a: unknown[]) => paymentFindUnique(...a) },
  $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
})

vi.mock('#shared/deskPaidGuard.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#shared/deskPaidGuard.ts')>()
  return { ...actual }
})

const { creditOwnerForPaidPayment } = await import('./settlement')

describe('creditOwnerForPaidPayment — open_match deferral', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('defers athlete open_match share payments until confirm settlement', async () => {
    paymentFindUnique.mockResolvedValue({
      id: 'share-1',
      status: 'PAID',
      purpose: 'open_match',
      method: 'PAID',
      amount: 50_000,
      metadataJson: JSON.stringify({ openMatchId: 'om-1' }),
    })
    const result = await creditOwnerForPaidPayment('share-1')
    expect(result).toEqual({ credited: false, reason: 'deferred_open_match' })
  })

})

