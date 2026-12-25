/**
 * IB-94: multi-slot athlete court bookings charge and persist equipment per session.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const syncBookingEquipments = vi.fn()

const state = vi.hoisted(() => ({
  club: {
    id: 'club-1',
    nameFa: 'باشگاه',
    nameEn: 'Club',
    slug: 'club',
    status: 'ACTIVE',
    bookingHorizonDays: 14,
    allowCashAtClub: false,
    phone: '02100000000',
    owner: { phone: '09121111111' },
  },
  user: { id: 'u1', phone: '09120000000', email: 'a@test.local', name: 'Ali', nameFamily: 'Test', gender: null },
  slots: [
    {
      id: 'slot-1',
      courtId: 'court-1',
      date: '2099-06-15',
      startTime: '14:00',
      endTime: '15:00',
      displayStatus: 'FREE',
      bookings: [],
      court: {} as Record<string, unknown>,
    },
    {
      id: 'slot-2',
      courtId: 'court-1',
      date: '2099-06-15',
      startTime: '15:00',
      endTime: '16:00',
      displayStatus: 'FREE',
      bookings: [],
      court: {} as Record<string, unknown>,
    },
  ],
  createdBookings: [] as Array<{ id: string }>,
  createdPayments: [] as Array<Record<string, unknown>>,
  bookingCounter: 0,
  paymentCounter: 0,
}))

function attachCourt(slot: (typeof state.slots)[0]) {
  slot.court = {
    id: 'court-1',
    clubId: 'club-1',
    price: 400_000,
    pricingJson: null,
    nameFa: 'زمین ۳',
    nameEn: 'Court 3',
    audience: 'MIXED',
    club: state.club,
  }
}

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('readBody', async (event: { body: unknown }) => event.body)
vi.stubGlobal('createError', (opts: { statusCode?: number; statusMessage?: string }) => {
  const err = new Error(opts.statusMessage || 'error') as Error & { statusCode?: number; statusMessage?: string }
  err.statusCode = opts.statusCode
  err.statusMessage = opts.statusMessage
  return err
})
vi.stubGlobal('requireUser', async () => state.user)

vi.mock('../../utils/requireOnlinePayments', () => ({
  requireOnlinePaymentsForAthlete: () => {},
}))
vi.mock('../../utils/onlinePaymentHold', () => ({
  releaseExpiredOnlinePaymentHolds: async () => {},
}))
vi.mock('../../utils/externalBookingGuard', () => ({
  assertExternalBookingAllowedIfEnabled: async () => {},
}))
vi.mock('../../utils/bookingNotify', () => ({
  clubNotifyLocation: () => ({}),
  clubNotifyName: () => 'باشگاه',
  courtNotifyName: () => 'زمین ۳',
  notifyBookingConfirmed: vi.fn(),
  notifyBookingPaid: vi.fn(),
  notifyOwnerBookingConfirmed: vi.fn(),
  ownerNotifyPhone: () => '09121111111',
  personNotifyName: () => 'Ali Test',
}))
vi.mock('../../utils/contactSync', () => ({ syncClubContactForBooking: vi.fn() }))
vi.mock('../../utils/reservations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/reservations')>()
  return { ...actual, assertSlotBookable: vi.fn() }
})
vi.mock('../../utils/prismaErrors', () => ({
  rethrowSlotConflict: (e: unknown) => { throw e },
  SlotNotAvailableError: class SlotNotAvailableError extends Error {},
}))
vi.mock('../../utils/discountCodes', () => ({
  resolveDiscountForBooking: async () => null,
  redeemDiscountCode: vi.fn(),
  discountPaymentMetadata: vi.fn(),
}))
vi.mock('../../utils/clubMarketingLink', () => ({
  resolveMarketingLinkIdForClub: async () => null,
}))

const equipmentItems = [
  { id: 'eq-racket', price: 50_000, category: 'RENTAL', quantity: 1 },
]

vi.mock('../../utils/bookingTotal', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/bookingTotal')>()
  return {
    ...actual,
    parseEquipmentSelections: () => [{ id: 'eq-racket', quantity: 1 }],
    loadEquipmentForBooking: async () => equipmentItems,
    syncBookingEquipments: (...args: unknown[]) => syncBookingEquipments(...args),
  }
})

const tx = {
  slot: {
    updateMany: vi.fn(async () => ({ count: 1 })),
  },
  booking: {
    create: vi.fn(async () => {
      state.bookingCounter += 1
      const row = { id: `book-${state.bookingCounter}` }
      state.createdBookings.push(row)
      return row
    }),
  },
  payment: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      state.paymentCounter += 1
      const row = { id: `pay-${state.paymentCounter}`, ...data }
      state.createdPayments.push(data)
      return row
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { bookingId: string } }) => ({
      id: 'pay-primary',
      bookingId: where.bookingId,
      metadataJson: null,
    })),
    update: vi.fn(),
  },
  reservationEvent: { create: vi.fn() },
}

vi.stubGlobal('prisma', {
  slot: {
    findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
      state.slots.filter((s) => where.id.in.includes(s.id)),
  },
  user: {
    findUniqueOrThrow: async () => state.user,
  },
  $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
})

type Handler = (event: { body: unknown }) => Promise<Record<string, unknown>>

describe('POST /api/bookings/court multi-slot equipment', () => {
  let courtPost: Handler
  const originalMode = process.env.PAYMENTS_MODE

  beforeEach(async () => {
    process.env.PAYMENTS_MODE = 'test'
    state.slots.forEach(attachCourt)
    state.createdBookings.length = 0
    state.createdPayments.length = 0
    state.bookingCounter = 0
    state.paymentCounter = 0
    syncBookingEquipments.mockClear()
    vi.clearAllMocks()
    courtPost = (await import('./court.post')).default as Handler
  })

  afterEach(() => {
    process.env.PAYMENTS_MODE = originalMode
  })

  it('charges two hours of rental equipment plus two court slots on primary IPG payment', async () => {
    const res = await courtPost({
      body: { slotIds: ['slot-1', 'slot-2'], equipmentIds: ['eq-racket'] },
    })
  // 2 × 400k court + 2 × 50k racket
    expect(res.totalAmount).toBe(900_000)
    expect(res.bookingIds).toHaveLength(2)
    expect(state.createdPayments[0]).toMatchObject({ amount: 900_000 })
    expect(state.createdPayments[1]).toMatchObject({ amount: 0 })
    expect(syncBookingEquipments).toHaveBeenCalledTimes(2)
    expect(syncBookingEquipments.mock.calls[0]![1]).toBe('book-1')
    expect(syncBookingEquipments.mock.calls[1]![1]).toBe('book-2')
    const primaryMeta = JSON.parse(String(state.createdPayments[0]?.metadataJson || '{}')) as {
      sessionPrice?: number
    }
    expect(primaryMeta.sessionPrice).toBe(450_000)
    const siblingMeta = JSON.parse(String(state.createdPayments[1]?.metadataJson || '{}')) as {
      sessionPrice?: number
    }
    expect(siblingMeta.sessionPrice).toBe(450_000)
    expect(tx.payment.update).toHaveBeenCalled()
  })

})