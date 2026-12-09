import { describe, expect, it, vi } from 'vitest'
import { buildClubListOnlyCredentials } from '#shared/listOnlyClub.ts'
import { CLUB_LIST_ONLY_MESSAGE } from '../../../../utils/listOnlyClubGate'

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('createError', (opts: { statusCode?: number; statusMessage?: string }) => {
  const err = new Error(opts.statusMessage || 'error') as Error & { statusCode?: number; statusMessage?: string }
  err.statusCode = opts.statusCode
  err.statusMessage = opts.statusMessage
  return err
})
vi.stubGlobal('requireUser', async () => ({ id: 'u1' }))
vi.stubGlobal('readBody', async (event: { body: unknown }) => event.body)
vi.stubGlobal('todayDateStr', () => '2099-01-01')

vi.mock('../../../../utils/requireOnlinePayments', () => ({
  requireOnlinePaymentsForAthlete: () => {},
}))
vi.mock('../../../../utils/onlinePaymentHold', () => ({
  releaseExpiredOnlinePaymentHolds: async () => {},
}))
vi.mock('../../../../utils/externalBookingGuard', () => ({
  assertExternalBookingAllowedIfEnabled: async () => {},
}))

const slotFindMany = vi.fn()

vi.stubGlobal('prisma', {
  slot: { findMany: slotFindMany },
})

describe('list-only club booking guard', () => {
  it('POST /api/bookings/court rejects list-only club with 403', async () => {
    const credentialsJson = buildClubListOnlyCredentials({
      sportSlug: 'tennis',
      province: 'تهران',
      source: 'import',
    })
    slotFindMany.mockResolvedValue([
      {
        id: 'slot-1',
        courtId: 'court-1',
        date: '2099-06-15',
        startTime: '18:00',
        displayStatus: 'FREE',
        booking: null,
        court: {
          id: 'court-1',
          clubId: 'club-1',
          price: 500_000,
          pricingJson: null,
          nameFa: 'زمین',
          nameEn: 'Court',
          audience: 'MIXED',
          club: {
            id: 'club-1',
            slug: 'listing-club',
            status: 'ACTIVE',
            bookingHorizonDays: 14,
            allowCashAtClub: false,
            credentialsJson,
            owner: null,
          },
        },
      },
    ])

    const handler = (await import('../../../bookings/court.post')).default as (e: unknown) => Promise<unknown>
    await expect(handler({ body: { slotId: 'slot-1' } })).rejects.toMatchObject({
      statusCode: 403,
      statusMessage: CLUB_LIST_ONLY_MESSAGE,
    })
  })
})