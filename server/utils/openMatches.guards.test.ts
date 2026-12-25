import { describe, expect, it, vi } from 'vitest'

vi.mock('./prisma', () => ({ prisma: {} }))
vi.mock('./splitPayWallet', () => ({ releaseSplitWalletDebit: vi.fn() }))
vi.mock('./openMatchClubGate', () => ({
  assertOpenMatchClubAllowed: vi.fn(),
  openMatchClubAllowlist: () => [],
  openMatchClubPrismaFilter: () => undefined,
}))
vi.mock('./cancellations', () => ({ cancelCourtBooking: vi.fn() }))
vi.mock('./refunds', () => ({ refundPaymentForCancellation: vi.fn() }))
vi.mock('./skillRating', () => ({
  readUserSkillForSport: vi.fn(),
  applyPostMatchSkillUpdates: vi.fn(),
}))
vi.mock('./notify', () => ({ createInAppNotification: vi.fn() }))
vi.mock('./reservations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./reservations')>()
  return { ...actual, assertSlotBookable: vi.fn() }
})
vi.mock('./externalBookingGuard', () => ({ assertExternalBookingAllowedIfEnabled: vi.fn() }))
vi.mock('./prismaErrors', () => ({
  rethrowSlotConflict: vi.fn(),
  SlotNotAvailableError: class extends Error {},
}))
vi.mock('./settlement', () => ({
  clawbackOwnerForPayment: vi.fn(),
  settleOpenMatchOnConfirm: vi.fn(),
}))

const { openMatchLeaveOrCancelBlockReason } = await import('./openMatches')

describe('openMatchLeaveOrCancelBlockReason', () => {
  it('allows OPEN/FULL before slot start', () => {
    const future = new Date(Date.now() + 3 * 60 * 60_000)
    const date = future.toLocaleDateString('en-CA', { timeZone: 'Asia/Tehran' })
    const startTime = future.toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    expect(openMatchLeaveOrCancelBlockReason({ status: 'OPEN', slot: { date, startTime } })).toBeNull()
    expect(openMatchLeaveOrCancelBlockReason({ status: 'FULL', slot: { date, startTime } })).toBeNull()
  })

  it('blocks CONFIRMED / COMPLETED / CANCELLED / EXPIRED', () => {
    const slot = { date: '2099-01-01', startTime: '18:00' }
    expect(openMatchLeaveOrCancelBlockReason({ status: 'CONFIRMED', slot }))
      .toBe('OPEN_MATCH_NOT_CANCELLABLE')
    expect(openMatchLeaveOrCancelBlockReason({ status: 'COMPLETED', slot }))
      .toBe('OPEN_MATCH_NOT_CANCELLABLE')
    expect(openMatchLeaveOrCancelBlockReason({ status: 'CANCELLED', slot }))
      .toBe('OPEN_MATCH_NOT_CANCELLABLE')
    expect(openMatchLeaveOrCancelBlockReason({ status: 'EXPIRED', slot }))
      .toBe('OPEN_MATCH_NOT_CANCELLABLE')
  })

  it('blocks after slot start even when OPEN', () => {
    expect(openMatchLeaveOrCancelBlockReason({
      status: 'OPEN',
      slot: { date: '2020-01-01', startTime: '08:00' },
    })).toBe('OPEN_MATCH_SLOT_STARTED')
  })
})
