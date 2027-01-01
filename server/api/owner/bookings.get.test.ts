import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ONLINE_HOLD_EXPIRED_FAIL_REASON } from '#shared/onlinePaymentHold.ts'

const prismaBookingFindMany = vi.fn()

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('requireOwnerClub', async () => ({
  club: { id: 'club-1', image: null },
}))

vi.stubGlobal('prisma', {
  booking: {
    findMany: (...args: unknown[]) => prismaBookingFindMany(...args),
  },
})

const sensitivePaymentMeta = JSON.stringify({
  walletUserId: 'user-leak-99',
  walletDebitAmount: 510_000,
  ipgChargeAmount: 510_000,
  splitFullAmount: 1_020_000,
  receiptToken: 'receipt-token-leak',
  failReason: ONLINE_HOLD_EXPIRED_FAIL_REASON,
})

function assertOwnerBookingsItemHasNoLeaks(item: Record<string, unknown>) {
  expect(item).not.toHaveProperty('cancellationReason')
  expect(item).not.toHaveProperty('metadataJson')
  expect(item).not.toHaveProperty('receiptToken')
  expect(item).not.toHaveProperty('walletUserId')
  if (item.payment && typeof item.payment === 'object') {
    const payment = item.payment as Record<string, unknown>
    expect(payment).not.toHaveProperty('metadataJson')
    expect(payment).not.toHaveProperty('receiptToken')
    expect(payment).not.toHaveProperty('walletUserId')
  }
  const serialized = JSON.stringify(item)
  expect(serialized).not.toContain('user-leak-99')
  expect(serialized).not.toContain('receipt-token-leak')
}

function baseBookingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'booking-1',
    status: 'CONFIRMED',
    cancelledAt: null,
    cancellationReason: null,
    paymentStatus: 'PAID',
    paymentMethod: 'IPG',
    guestName: 'نام',
    guestFamily: 'خانوادگی',
    guestMobile: '0912***0000',
    comments: null,
    slot: {
      date: '2027-01-02',
      startTime: '09:00',
      endTime: '10:00',
      price: 600_000,
      court: { nameFa: 'زمین ۱', nameEn: 'Court 1', image: null, clubId: 'club-1' },
    },
    user: { name: null, nameFamily: null, phone: null },
    bookingEquipments: [],
    events: [],
    payment: {
      status: 'PAID',
      method: 'IPG',
      amount: 600_000,
      metadataJson: sensitivePaymentMeta,
    },
    ...overrides,
  }
}

describe('GET /api/owner/bookings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does not leak payment metadata or cancellationReason on active bookings', async () => {
    prismaBookingFindMany.mockResolvedValue([baseBookingRow({ id: 'active-1' })])
    const handler = (await import('./bookings.get')).default as (event: unknown) => Promise<{ items: Record<string, unknown>[] }>
    const { items } = await handler({})
    expect(items).toHaveLength(1)
    assertOwnerBookingsItemHasNoLeaks(items[0]!)
    expect(items[0]).toHaveProperty('cancelSourceKind')
    expect(items[0]).toHaveProperty('cancelSourceLabelKey')
  })

  it('derives cancel source on server without leaking fields for cancelled bookings', async () => {
    prismaBookingFindMany.mockResolvedValue([
      baseBookingRow({
        id: 'cancel-owner',
        status: 'CANCELLED',
        cancelledAt: new Date('2027-01-01T08:14:00.000Z'),
        cancellationReason: 'CUSTOMER_REQUEST',
        payment: {
          status: 'REFUNDED',
          method: 'IPG',
          amount: 600_000,
          metadataJson: sensitivePaymentMeta,
        },
        events: [{
          actorUserId: 'owner-1',
          metadataJson: null,
          actorUser: { role: 'CLUB_ADMIN' },
        }],
      }),
      baseBookingRow({
        id: 'cancel-hold',
        status: 'CANCELLED',
        cancelledAt: new Date('2027-01-01T11:20:00.000Z'),
        cancellationReason: 'NO_PAYMENT',
        paymentStatus: 'FAILED',
        payment: {
          status: 'FAILED',
          method: 'IPG',
          amount: 1_020_000,
          metadataJson: sensitivePaymentMeta,
        },
        events: [{
          actorUserId: null,
          metadataJson: JSON.stringify({ expiredOnlineHold: true }),
          actorUser: null,
        }],
      }),
    ])
    const handler = (await import('./bookings.get')).default as (event: unknown) => Promise<{ items: Record<string, unknown>[] }>
    const { items } = await handler({})
    expect(items).toHaveLength(2)
    for (const item of items) {
      assertOwnerBookingsItemHasNoLeaks(item)
    }
    expect(items[0]!.cancelSourceKind).toBe('owner')
    expect(items[0]!.cancelSourceLabelKey).toBe('booking.cancelSource.owner')
    expect(items[1]!.cancelSourceKind).toBe('system_unpaid_hold')
    expect(items[1]!.cancelSourceLabelKey).toBe('booking.cancelSource.systemUnpaidHold')
  })
})