/**
 * Linked unpaid pay-link desk batch → cash mark-paid on calendar (existing booking path).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const notifyBookingPaid = vi.fn()
const slotActiveBooking = vi.fn(() => null)
const paymentUpdate = vi.fn()
const paymentFindMany = vi.fn()
const paymentFindUnique = vi.fn()

const linkedPrimaryMeta = JSON.stringify({
  sessionPrice: 400_000,
  groupPrimaryBookingId: 'b-primary',
  groupSiblingBookingIds: ['b-sibling'],
})
const linkedSiblingMeta = JSON.stringify({
  sessionPrice: 350_000,
  coveredByBookingId: 'b-primary',
})

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('createError', (e: { statusMessage?: string }) => new Error(e.statusMessage))
vi.stubGlobal('readBody', async (event: { body: unknown }) => event.body)
vi.stubGlobal('requireOwnerClub', async () => ({
  club: { id: 'club-73', nameFa: 'باشگاه', phone: null, addressFa: '', lat: null, lng: null, owner: { phone: '09120000001' } },
}))

const tx = {
  booking: { update: vi.fn(), create: vi.fn() },
  payment: {
    create: vi.fn(),
    findUnique: paymentFindUnique,
    findMany: paymentFindMany,
    upsert: vi.fn(),
    update: paymentUpdate,
  },
  reservationEvent: { create: vi.fn() },
  slot: { updateMany: vi.fn(async () => ({ count: 1 })), update: vi.fn() },
}

vi.stubGlobal('prisma', {
  slot: {
    findFirst: async () => ({
      id: 's1',
      date: '2026-01-01',
      startTime: '08:00',
      endTime: '09:00',
      price: 400_000,
      displayStatus: 'RESERVED',
      courtId: 'court-2',
      court: { id: 'court-2', nameFa: 'زمین', nameEn: 'Court', clubId: 'club-73' },
      bookings: [],
    }),
  },
  coach: { findFirst: async () => null },
  club: {
    findUnique: async () => ({
      phone: null,
      nameFa: 'باشگاه',
      nameEn: '',
      owner: { phone: '09120000001' },
    }),
  },
  payment: {
    findUnique: paymentFindUnique,
    findMany: paymentFindMany,
  },
  booking: {
    findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
      const ids = where.id.in
      return ids.map((id) => ({
        id,
        source: 'CLUB',
        guestMobile: '09129876543',
        userId: null,
        paymentStatus: 'PAY_AT_CLUB',
        slot: { date: '2026-01-01', courtId: 'court-2', court: { clubId: 'club-73' } },
        payment: {
          metadataJson: id === 'b-primary' ? linkedPrimaryMeta : linkedSiblingMeta,
          status: 'PAY_AT_CLUB',
          amount: id === 'b-primary' ? 750_000 : 0,
        },
        user: null,
      }))
    }),
  },
  $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
})

vi.mock('../../utils/bookingTotal', () => ({
  calculateSessionTotal: ({ courtPrice }: { courtPrice: number }) => courtPrice,
  equipmentLineTotal: () => 0,
  loadEquipmentForBooking: async () => [],
  parseEquipmentSelections: () => [],
  syncBookingEquipments: vi.fn(),
}))
vi.mock('../../utils/phoneAuth', () => ({ ensureAthleteUserForOwnerDesk: async () => null }))
vi.mock('../../utils/bookingNotify', () => ({
  notifyBookingConfirmed: vi.fn(),
  notifyBookingPaid: (...a: unknown[]) => notifyBookingPaid(...a),
  notifyOwnerBookingPaid: vi.fn(),
  clubNotifyName: (c: { nameFa?: string }) => c.nameFa || 'باشگاه',
  clubNotifyLocation: () => ({}),
  courtNotifyName: (c: { nameFa?: string }) => c.nameFa || 'زمین',
  ownerNotifyPhone: () => '09120000001',
  personNotifyName: (g?: string, f?: string) => [g, f].filter(Boolean).join(' '),
}))
vi.mock('../../utils/prismaErrors', () => ({ rethrowSlotConflict: (e: unknown) => { throw e } }))
vi.mock('../../utils/payPin', () => ({ assignBookingPayPin: async () => 'PIN12345' }))
vi.mock('../../utils/receipt', () => ({ payUrlForPin: (p: string) => `https://inboxs.ir/p/${p}` }))
vi.mock('../../utils/reservations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/reservations')>()
  return { ...actual, slotActiveBooking: (...a: unknown[]) => slotActiveBooking(...a) }
})
vi.mock('../../utils/onlinePaymentHold', () => ({ releaseExpiredOnlinePaymentHolds: vi.fn() }))
vi.mock('../../utils/settlement', () => ({ clawbackOwnerForPayment: vi.fn(), creditOwnerForPaidPayment: vi.fn() }))
vi.mock('../../utils/discountCodes', () => ({ assertDiscountUsable: vi.fn(), findDiscountCodeByInput: vi.fn() }))
vi.mock('../../utils/contactSync', () => ({ syncClubContactForBooking: vi.fn() }))
vi.mock('../../utils/coachTimeConflict', () => ({ assertCoachTimeAvailable: vi.fn() }))
vi.mock('#shared/payments.ts', () => ({ getPaymentsMode: () => 'live' }))
vi.mock('#shared/deskPaidGuard.ts', () => ({
  resolveDeskPaymentWrite: (args: { requestedPaid?: boolean }) => ({
    method: 'CASH',
    status: args.requestedPaid ? 'PAID' : 'PAY_AT_CLUB',
    error: null,
  }),
}))
vi.mock('#shared/deskDiscountCarry.ts', () => ({ carriedDeskDiscount: () => null, requestHasNoDiscount: () => true }))
vi.mock('#shared/bookingPayment.ts', () => ({
  isOnlinePaymentsEnabled: () => true,
  isPaidPaymentStatus: (s: string) => s === 'PAID',
}))

type Handler = (event: { body: unknown }) => Promise<{ ok?: boolean }>
let reservePost: Handler

beforeAll(async () => {
  reservePost = (await import('./reserve.post')).default as unknown as Handler
})

beforeEach(() => {
  vi.clearAllMocks()
  paymentUpdate.mockResolvedValue({})
  paymentFindUnique.mockImplementation(async ({ where }: { where: { bookingId: string } }) => {
    if (where.bookingId === 'b-primary') {
      return { id: 'pay-p', bookingId: 'b-primary', amount: 750_000, status: 'PAY_AT_CLUB', method: 'CASH', metadataJson: linkedPrimaryMeta }
    }
    if (where.bookingId === 'b-sibling') {
      return { id: 'pay-s', bookingId: 'b-sibling', amount: 0, status: 'PAY_AT_CLUB', method: 'CASH', metadataJson: linkedSiblingMeta }
    }
    return null
  })
  paymentFindMany.mockImplementation(async ({ where }: { where: { bookingId: { in: string[] } } }) => {
    return where.bookingId.in.map((bookingId) => ({
      id: bookingId === 'b-primary' ? 'pay-p' : 'pay-s',
      bookingId,
      amount: bookingId === 'b-primary' ? 750_000 : 0,
      status: 'PAY_AT_CLUB',
      metadataJson: bookingId === 'b-primary' ? linkedPrimaryMeta : linkedSiblingMeta,
    }))
  })
  slotActiveBooking.mockReturnValue({
    id: 'b-primary',
    userId: null,
    guestMobile: '09129876543',
    guestName: 'امیر',
    paymentMethod: 'CASH',
    paymentStatus: 'PAY_AT_CLUB',
    payment: { id: 'pay-p', status: 'PAY_AT_CLUB', method: 'CASH', amount: 750_000, metadataJson: linkedPrimaryMeta },
    user: null,
  })
  notifyBookingPaid.mockResolvedValue({ smsSent: true })
})

describe('reserve.post linked pay-link batch cash mark-paid', () => {
  it('does not 409; unsplits batch and sends one paid SMS', async () => {
    await expect(reservePost({
      body: {
        slotId: 's1',
        guestName: 'امیر',
        guestFamily: 'حکمت',
        guestMobile: '09129876543',
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        deskNotifyBookingIds: ['b-primary', 'b-sibling'],
        notifyStartTime: '08:00',
        notifyEndTime: '10:00',
      },
    })).resolves.toMatchObject({ ok: true })

    expect(paymentUpdate).toHaveBeenCalled()
    const unsplitCalls = paymentUpdate.mock.calls.filter((c) => {
      const meta = JSON.parse(c[0].data.metadataJson)
      return !meta.coveredByBookingId && !meta.groupSiblingBookingIds
    })
    expect(unsplitCalls.length).toBeGreaterThan(0)
    expect(notifyBookingPaid).toHaveBeenCalledTimes(1)
  })
})