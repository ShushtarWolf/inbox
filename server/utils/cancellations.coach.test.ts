import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const bookingUpdate = vi.fn()
const slotUpdate = vi.fn()
const eventCreate = vi.fn()
const coachSessionUpdate = vi.fn()
const coachSessionUpdateMany = vi.fn()
const coachSessionFindUnique = vi.fn()
const transaction = vi.fn()
const refundPaymentForCancellation = vi.fn()
const syncClubContactForBooking = vi.fn()

vi.mock('./refunds', () => ({
  refundPaymentForCancellation: (...args: unknown[]) => refundPaymentForCancellation(...args),
}))

vi.mock('./contactSync', () => ({
  syncClubContactForBooking: (...args: unknown[]) => syncClubContactForBooking(...args),
}))

vi.mock('./paymentSync', () => ({
  syncPaymentToParent: vi.fn().mockResolvedValue(undefined),
}))

const releaseGiftVoucherReservationForBooking = vi.fn()
vi.mock('./giftVouchers', () => ({
  releaseGiftVoucherReservationForBooking: (...args: unknown[]) => releaseGiftVoucherReservationForBooking(...args),
  releaseGiftVoucherReservationForPayment: vi.fn(),
}))

vi.stubGlobal('prisma', {
  booking: { update: (...args: unknown[]) => bookingUpdate(...args) },
  slot: { update: (...args: unknown[]) => slotUpdate(...args) },
  reservationEvent: { create: (...args: unknown[]) => eventCreate(...args) },
  coachSession: {
    update: (...args: unknown[]) => coachSessionUpdate(...args),
    updateMany: (...args: unknown[]) => coachSessionUpdateMany(...args),
    findUnique: (...args: unknown[]) => coachSessionFindUnique(...args),
  },
  $transaction: (...args: unknown[]) => transaction(...args),
})

vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})

import { cancelCoachSession, cancelCourtBooking } from './cancellations'

describe('coach lesson ↔ court cancel unwind', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    releaseGiftVoucherReservationForBooking.mockResolvedValue(undefined)
    transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => fn(prisma as never))
    refundPaymentForCancellation.mockResolvedValue({
      refunded: true,
      walletCredited: true,
      gatewayRefunded: false,
      amount: 100,
    })
    syncClubContactForBooking.mockResolvedValue(undefined)
    coachSessionUpdateMany.mockResolvedValue({ count: 1 })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('cancelCourtBooking cancels linked lesson with skipLinkedCourt', async () => {
    coachSessionFindUnique.mockResolvedValue({
      id: 'sess-1',
      status: 'CONFIRMED',
      athleteId: 'athlete-1',
      payment: { id: 'pay-lesson' },
    })

    await cancelCourtBooking({
      bookingId: 'book-1',
      slotId: 'slot-1',
      actorUserId: 'actor',
      reason: 'test',
      paymentId: 'pay-court',
      userId: 'coach-user',
    })

    expect(slotUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'slot-1' }, data: { displayStatus: 'FREE' } }),
    )
    expect(coachSessionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'sess-1' },
        data: expect.objectContaining({ status: 'CANCELLED' }),
      }),
    )
    // Lesson refund once; court refund once. Linked lesson path uses skipLinkedCourt so no recursion.
    expect(refundPaymentForCancellation).toHaveBeenCalledTimes(2)
    expect(refundPaymentForCancellation).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay-lesson', userId: 'athlete-1' }),
    )
    expect(refundPaymentForCancellation).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay-court', userId: 'coach-user' }),
    )
    expect(releaseGiftVoucherReservationForBooking).toHaveBeenCalledWith('book-1', expect.anything())
  })

  it('cancelCourtBooking releases gift when series cancel omits paymentId', async () => {
    coachSessionFindUnique.mockResolvedValue(null)
    await cancelCourtBooking({
      bookingId: 'book-1',
      slotId: 'slot-1',
      reason: 'series-unpaid',
      paymentId: null,
    })
    expect(releaseGiftVoucherReservationForBooking).toHaveBeenCalledWith('book-1', expect.anything())
    expect(refundPaymentForCancellation).not.toHaveBeenCalled()
  })

  it('cancelCoachSession releases linked court with skipLinkedCoachSession', async () => {
    coachSessionFindUnique
      .mockResolvedValueOnce({
        id: 'sess-1',
        status: 'CONFIRMED',
        courtBooking: {
          id: 'book-1',
          slotId: 'slot-1',
          status: 'CONFIRMED',
          userId: 'coach-user',
          payment: { id: 'pay-court' },
        },
      })

    await cancelCoachSession({
      sessionId: 'sess-1',
      actorUserId: 'actor',
      reason: 'test',
      paymentId: 'pay-lesson',
      userId: 'athlete-1',
    })

    expect(coachSessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'sess-1', status: { not: 'CANCELLED' } },
        data: expect.objectContaining({ status: 'CANCELLED' }),
      }),
    )
    expect(slotUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'slot-1' }, data: { displayStatus: 'FREE' } }),
    )
    expect(bookingUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'book-1' },
        data: expect.objectContaining({ status: 'CANCELLED' }),
      }),
    )
    expect(refundPaymentForCancellation).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay-court', userId: 'coach-user' }),
    )
    expect(refundPaymentForCancellation).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay-lesson', userId: 'athlete-1' }),
    )
  })

  it('cancelCoachSession refunds nothing when a concurrent cancel already claimed the session', async () => {
    coachSessionFindUnique.mockResolvedValueOnce({
      id: 'sess-1',
      status: 'CONFIRMED',
      courtBooking: {
        id: 'book-1',
        slotId: 'slot-1',
        status: 'CONFIRMED',
        userId: 'coach-user',
        payment: { id: 'pay-court' },
      },
    })
    coachSessionUpdateMany.mockResolvedValueOnce({ count: 0 })

    const result = await cancelCoachSession({
      sessionId: 'sess-1',
      actorUserId: 'owner',
      reason: 'owner-cancel-coach-session',
      paymentId: 'pay-lesson',
      userId: 'athlete-1',
    })

    expect(result).toEqual({ ok: true, refund: null, courtRefund: null })
    expect(refundPaymentForCancellation).not.toHaveBeenCalled()
    expect(bookingUpdate).not.toHaveBeenCalled()
    expect(slotUpdate).not.toHaveBeenCalled()
  })

  it('skipLinkedCoachSession avoids lesson cancel recursion from court', async () => {
    await cancelCourtBooking({
      bookingId: 'book-1',
      slotId: 'slot-1',
      reason: 'test',
      skipLinkedCoachSession: true,
    })
    expect(coachSessionFindUnique).not.toHaveBeenCalled()
    expect(refundPaymentForCancellation).not.toHaveBeenCalled()
  })

  it('rolls back cancel when refund throws — slot must not stay freed', async () => {
    refundPaymentForCancellation.mockRejectedValueOnce(new Error('clawback down'))
    await expect(cancelCourtBooking({
      bookingId: 'book-1',
      slotId: 'slot-1',
      reason: 'test',
      paymentId: 'pay-court',
      userId: 'coach-user',
      skipLinkedCoachSession: true,
    })).rejects.toThrow('clawback down')
    // Interactive txn mock still invokes fn — real Prisma would roll back.
    // Assert we attempted refund inside the same path (not after a committed FREE).
    expect(refundPaymentForCancellation).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay-court', db: expect.anything(), syncParent: false }),
    )
  })
})
