import { beforeEach, describe, expect, it, vi } from 'vitest'

const findUniquePayment = vi.fn()
const findUniquePackage = vi.fn()
const updatePackage = vi.fn()
const updateBooking = vi.fn()

const prismaMock = vi.hoisted(() => ({
  payment: {
    findUnique: (...args: unknown[]) => findUniquePayment(...args),
  },
  packageBooking: {
    findUnique: (...args: unknown[]) => findUniquePackage(...args),
    update: (...args: unknown[]) => updatePackage(...args),
  },
  booking: {
    findUnique: vi.fn(),
    update: (...args: unknown[]) => updateBooking(...args),
  },
  coachSession: { update: vi.fn() },
}))

vi.stubGlobal('prisma', prismaMock)

vi.mock('./prisma', () => ({ prisma: prismaMock }))

vi.mock('./contactSync', () => ({ syncClubContactForBooking: vi.fn() }))
vi.mock('./onlinePaymentHold', () => ({ promoteOnlineHoldOnPaid: vi.fn() }))

import { syncPaymentToParent } from './paymentSync'

describe('syncPaymentToParent package booking', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    updatePackage.mockResolvedValue({})
  })

  it('regression: late PAID does not CONFIRM a cancelled package seat', async () => {
    findUniquePayment.mockResolvedValue({
      id: 'pay-pkg',
      status: 'PAID',
      method: 'IPG',
      purpose: 'package',
      packageBookingId: 'pb-1',
      bookingId: null,
      metadataJson: null,
    })
    findUniquePackage.mockResolvedValue({ status: 'CANCELLED' })

    await syncPaymentToParent('pay-pkg')

    expect(updatePackage).toHaveBeenCalledWith({
      where: { id: 'pb-1' },
      data: { paymentStatus: 'PAID' },
    })
    expect(updatePackage.mock.calls[0][0].data.status).toBeUndefined()
  })

  it('preservation: pending package still confirms on PAID', async () => {
    findUniquePayment.mockResolvedValue({
      id: 'pay-pkg',
      status: 'PAID',
      method: 'IPG',
      purpose: 'package',
      packageBookingId: 'pb-2',
      bookingId: null,
      metadataJson: null,
    })
    findUniquePackage.mockResolvedValue({ status: 'PENDING' })

    await syncPaymentToParent('pay-pkg')

    expect(updatePackage).toHaveBeenCalledWith({
      where: { id: 'pb-2' },
      data: { paymentStatus: 'PAID', status: 'CONFIRMED' },
    })
  })
})