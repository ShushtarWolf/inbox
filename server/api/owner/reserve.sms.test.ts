/** IB-119: owner desk reserve must SMS the athlete/guest mobile (same as season wizard). */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { creditOwnerForPaidPayment } from '../../utils/settlement'

const deskPaidNotifyTotalsMock = vi.hoisted(() => vi.fn())

const ensureDesk = vi.fn()
const txCreate = vi.fn()
const notifyBookingConfirmed = vi.fn()
const notifyBookingPaid = vi.fn()
const notifyOwnerBookingPaid = vi.fn()

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('createError', (e: { statusMessage?: string }) => new Error(e.statusMessage))
vi.stubGlobal('readBody', async (event: { body: unknown }) => event.body)
vi.stubGlobal('requireOwnerClub', async () => ({
  club: {
    id: 'club-73',
    nameFa: 'دانشگاه علم و صنعت',
    phone: null,
    addressFa: '',
    lat: null,
    lng: null,
    owner: { phone: '09120000001' },
  },
}))

const tx = {
  booking: { create: (...args: unknown[]) => txCreate(...args), update: vi.fn() },
  payment: {
    create: vi.fn(),
    findUnique: vi.fn(async () => ({ metadataJson: null })),
    upsert: vi.fn(),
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
      displayStatus: 'FREE',
      courtId: 'court-2',
      court: { id: 'court-2', nameFa: 'زمین ۲', nameEn: 'Court 2', clubId: 'club-73' },
      bookings: [],
    }),
  },
  coach: { findFirst: async () => null },
  club: {
    findUnique: async () => ({
      phone: null,
      nameFa: 'دانشگاه علم و صنعت',
      nameEn: '',
      owner: { phone: '09120000001' },
    }),
  },
  payment: {
    findUnique: async () => ({ id: 'pay-1', amount: 500_000 }),
    findMany: async () => [{ bookingId: 'booking-ib119', amount: 400_000 }],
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
vi.mock('../../utils/phoneAuth', () => ({
  ensureAthleteUserForOwnerDesk: (...args: unknown[]) => ensureDesk(...args),
}))
vi.mock('../../utils/bookingNotify', () => ({
  notifyBookingConfirmed: (...a: unknown[]) => {
    notifyBookingConfirmed(...a)
    return { payLinkSmsSent: true }
  },
  notifyBookingPaid: (...a: unknown[]) => notifyBookingPaid(...a),
  notifyOwnerBookingPaid: (...a: unknown[]) => notifyOwnerBookingPaid(...a),
  clubNotifyName: (c: { nameFa?: string }) => c.nameFa || 'باشگاه',
  clubNotifyLocation: () => ({}),
  courtNotifyName: (c: { nameFa?: string }) => c.nameFa || 'زمین',
  ownerNotifyPhone: () => '09120000001',
  personNotifyName: (g?: string, f?: string) => [g, f].filter(Boolean).join(' '),
}))
vi.mock('../../utils/prismaErrors', () => ({ rethrowSlotConflict: (e: unknown) => { throw e } }))
vi.mock('../../utils/payPin', () => ({ assignBookingPayPin: async () => 'PIN12345' }))
vi.mock('../../utils/receipt', () => ({ payUrlForPin: (p: string) => `https://inboxs.ir/p/${p}` }))
const slotActiveBooking = vi.fn(() => null)
vi.mock('../../utils/reservations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/reservations')>()
  return { ...actual, slotActiveBooking: (...a: unknown[]) => slotActiveBooking(...a) }
})
vi.mock('../../utils/onlinePaymentHold', () => ({ releaseExpiredOnlinePaymentHolds: vi.fn() }))
vi.mock('../../utils/settlement', () => ({ clawbackOwnerForPayment: vi.fn(), creditOwnerForPaidPayment: vi.fn() }))
vi.mock('../../utils/discountCodes', () => ({
  assertDiscountUsable: vi.fn(),
  findDiscountCodeByInput: vi.fn(),
}))
vi.mock('../../utils/contactSync', () => ({ syncClubContactForBooking: vi.fn() }))
vi.mock('../../utils/coachTimeConflict', () => ({ assertCoachTimeAvailable: vi.fn() }))
vi.mock('#shared/payments.ts', () => ({ getPaymentsMode: () => 'live' }))
vi.mock('#shared/deskPaidGuard.ts', () => ({
  resolveDeskPaymentWrite: (args: {
    requestedMethod?: string
    requestedPaid?: boolean
  }) => ({
    method: args.requestedMethod || 'CASH',
    status: args.requestedPaid ? 'PAID' : 'PAY_AT_CLUB',
    error: null,
  }),
}))
vi.mock('#shared/deskDiscountCarry.ts', () => ({
  carriedDeskDiscount: () => null,
  requestHasNoDiscount: () => true,
}))
vi.mock('#shared/bookingPayment.ts', () => ({
  isOnlinePaymentsEnabled: () => true,
  isPaidPaymentStatus: (s: string) => s === 'PAID',
}))
vi.mock('../../utils/deskNotifyGroup', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/deskNotifyGroup')>()
  return {
    ...actual,
    deskPaidNotifyTotals: (...args: unknown[]) => deskPaidNotifyTotalsMock(...args),
  }
})

type Handler = (event: { body: unknown }) => Promise<{ ok?: boolean }>
let reservePost: Handler

beforeAll(async () => {
  reservePost = (await import('./reserve.post')).default as unknown as Handler
})

function event(overrides: Record<string, unknown> = {}) {
  return {
    body: {
      slotId: 's1',
      guestName: 'امیر',
      guestFamily: 'حکمت',
      guestMobile: '09129876543',
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
      ...overrides,
    },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  slotActiveBooking.mockReturnValue(null)
  ensureDesk.mockResolvedValue(null)
  txCreate.mockResolvedValue({ id: 'booking-ib119', userId: null })
  notifyBookingConfirmed.mockResolvedValue(undefined)
  notifyBookingPaid.mockResolvedValue({ smsSent: true })
  notifyOwnerBookingPaid.mockResolvedValue(undefined)
  deskPaidNotifyTotalsMock.mockResolvedValue({
    payBookingId: 'booking-ib119',
    smsBookingId: 'booking-ib119',
    amount: 400_000,
    bookingIds: ['booking-ib119'],
  })
})

describe('POST /api/owner/reserve — athlete SMS (IB-119)', () => {
  it('cash PAID desk create: guest gets BOOKING_PAID (skipGuest false)', async () => {
    const res = await reservePost(event()) as { guestPayLinkSmsAutoSent?: boolean, payPin?: string }
    expect(notifyBookingPaid).toHaveBeenCalledTimes(1)
    const opts = notifyBookingPaid.mock.calls[0]![0] as { skipGuest: boolean, phone: string, paymentPaid: boolean, payPin?: string }
    const confirm = notifyBookingConfirmed.mock.calls[0]![0] as { paymentPaid: boolean, payPin?: string }
    expect(opts.skipGuest).toBe(false)
    expect(opts.phone).toBe('09129876543')
    expect(opts.paymentPaid).toBe(true)
    expect(confirm.paymentPaid).toBe(true)
    expect(confirm.payPin).toBeUndefined()
    expect(opts.payPin).toBeUndefined()
    expect(res.guestPayLinkSmsAutoSent).not.toBe(true)
    expect(res.payPin).toBeUndefined()
    expect(notifyOwnerBookingPaid).toHaveBeenCalledTimes(1)
  })

  it('no guest mobile: club-only notifies (skipGuest true)', async () => {
    await reservePost(event({ guestMobile: '' }))
    const paid = notifyBookingPaid.mock.calls[0]![0] as { skipGuest: boolean, phone: string | null }
    expect(paid.skipGuest).toBe(true)
    expect(paid.phone).toBeFalsy()
    expect(notifyOwnerBookingPaid).toHaveBeenCalledTimes(1)
  })

  it('skipNotify: no guest SMS attempted on create', async () => {
    await reservePost(event({ skipNotify: true }))
    expect(notifyBookingPaid).not.toHaveBeenCalled()
    expect(notifyBookingConfirmed).not.toHaveBeenCalled()
    expect(notifyOwnerBookingPaid).not.toHaveBeenCalled()
  })

  it('mark-paid without phone: notifyBookingPaid runs with skipGuest (admin SMS)', async () => {
    slotActiveBooking.mockReturnValue({
      id: 'booking-existing',
      userId: null,
      guestMobile: null,
      guestName: 'میهمان',
      paymentMethod: 'CASH',
      paymentStatus: 'PAY_AT_CLUB',
      payment: { id: 'pay-existing', status: 'PAY_AT_CLUB', method: 'CASH', amount: 400_000 },
      user: null,
    } as never)
    await reservePost(event({ guestMobile: '', paymentStatus: 'PAID' }))
    expect(notifyBookingConfirmed).not.toHaveBeenCalled()
    expect(notifyBookingPaid).toHaveBeenCalledTimes(1)
    const paid = notifyBookingPaid.mock.calls[0]![0] as { skipGuest: boolean, phone: string | null }
    expect(paid.skipGuest).toBe(true)
    expect(notifyOwnerBookingPaid).toHaveBeenCalledTimes(1)
  })

  it('unpaid desk: pay-link path, guest not skipped when mobile present', async () => {
    const res = await reservePost(event({ paymentStatus: 'PAY_AT_CLUB', paymentMethod: 'CASH' })) as {
      guestPayLinkSmsAutoSent?: boolean
    }
    expect(res.guestPayLinkSmsAutoSent).toBe(true)
    expect(notifyBookingPaid).not.toHaveBeenCalled()
    const confirm = notifyBookingConfirmed.mock.calls[0]![0] as { skipGuest: boolean, payPin?: string }
    expect(confirm.skipGuest).toBe(false)
    expect(confirm.payPin).toBe('PIN12345')
  })

  it('invalid guest mobile: auto pay-link SMS skipped like pay-link-sms endpoint', async () => {
    const res = await reservePost(event({ guestMobile: 'not-a-phone', paymentStatus: 'PAY_AT_CLUB' })) as {
      guestPayLinkSmsAutoSent?: boolean
    }
    expect(res.guestPayLinkSmsAutoSent).not.toBe(true)
    const confirm = notifyBookingConfirmed.mock.calls[0]![0] as { skipGuest: boolean }
    expect(confirm.skipGuest).toBe(true)
  })

  it('paid desk create: credits owner before notify-group lookup; credits even when lookup fails', async () => {
    deskPaidNotifyTotalsMock.mockRejectedValueOnce(new Error('Invalid desk notify booking id'))
    const res = await reservePost(event({
      deskNotifyBookingIds: ['prior-hour-id'],
      paymentStatus: 'PAID',
    })) as { ok?: boolean }
    expect(res.ok).toBe(true)
    expect(creditOwnerForPaidPayment).toHaveBeenCalledTimes(1)
    expect(deskPaidNotifyTotalsMock).toHaveBeenCalled()
    expect(creditOwnerForPaidPayment.mock.invocationCallOrder[0]!)
      .toBeLessThan(deskPaidNotifyTotalsMock.mock.invocationCallOrder[0]!)
    expect(notifyBookingPaid).toHaveBeenCalledTimes(1)
    const paid = notifyBookingPaid.mock.calls[0]![0] as { amountPaid: number }
    expect(paid.amountPaid).toBe(400_000)
  })
})