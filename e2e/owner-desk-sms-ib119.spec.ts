/**
 * IB-119: owner desk reserve guest SMS — one per multi-hour event; pay-link vs paid confirmation.
 * Uses x-inbox-test-sms-trace (ALLOW_DEMO_AUTH) — never sends live SMS.
 */
import { test, expect } from '@playwright/test'
import { loginOwnerPassword } from './helpers/owner-panel.ts'

const TRACE_HEADER = { 'x-inbox-test-sms-trace': '1', 'Content-Type': 'application/json' }
const GUEST_MOBILE = '09129887001'

type ReserveResult = {
  ok?: boolean
  bookingId?: string
  testSms?: Array<{ channel: string; action: string; template?: string; reason?: string }>
  payPin?: string
}

type AvailSlot = { id: string; courtId: string; date: string; startTime: string; endTime: string }

function todayIsoTehran() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function addDaysIso(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map((part) => Number(part))
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days))
  return dt.toISOString().slice(0, 10)
}

function clock(value: string) {
  return String(value || '').slice(0, 5)
}

function consecutiveChains(free: AvailSlot[], count: number): AvailSlot[][] {
  const byCourt = new Map<string, AvailSlot[]>()
  for (const slot of free) {
    if (!slot.courtId || !slot.id) continue
    const list = byCourt.get(slot.courtId) || []
    list.push(slot)
    byCourt.set(slot.courtId, list)
  }
  const chains: AvailSlot[][] = []
  for (const list of byCourt.values()) {
    const sorted = [...list].sort((a, b) => clock(a.startTime).localeCompare(clock(b.startTime)))
    for (let i = 0; i <= sorted.length - count; i += 1) {
      const chain: AvailSlot[] = [sorted[i]!]
      let ok = true
      for (let j = 1; j < count; j += 1) {
        const prev = chain[chain.length - 1]!
        const next = sorted[i + j]
        if (!next || clock(prev.endTime) !== clock(next.startTime)) {
          ok = false
          break
        }
        chain.push(next)
      }
      if (ok && chain.length === count) chains.push(chain)
    }
  }
  return chains
}

async function findBookableChain(page: import('@playwright/test').Page, count: number) {
  for (const offset of [3, 4, 5, 6, 7, 8, 9, 10]) {
    const date = addDaysIso(todayIsoTehran(), offset)
    const res = await page.request.get(`/api/slots/available?club=padel-zone-tehran&date=${date}`)
    if (!res.ok()) continue
    const slots = await res.json() as AvailSlot[]
    const chains = consecutiveChains(slots, count)
    if (chains[0]) return { date, chain: chains[0] }
  }
  return null
}

async function deskReserve(
  page: import('@playwright/test').Page,
  body: Record<string, unknown>,
): Promise<ReserveResult> {
  const res = await page.request.post('/api/owner/reserve', {
    headers: TRACE_HEADER,
    data: body,
  })
  expect(res.ok(), await res.text()).toBeTruthy()
  return res.json() as Promise<ReserveResult>
}

function guestSends(trace: ReserveResult['testSms']) {
  return (trace || []).filter((e) => e.channel === 'guest' && e.action === 'send')
}

test.describe.configure({ mode: 'serial' })

test.describe('IB-119 owner desk guest SMS', () => {
  test.beforeEach(async ({ page }) => {
    await loginOwnerPassword(page)
  })

  test('single-hour cash PAID (پرداخت نقدی): one confirmation SMS, no pay link', async ({ page }) => {
    const bookable = await findBookableChain(page, 1)
    test.skip(!bookable, 'no free slot')
    const slot = bookable!.chain[0]!
    const result = await deskReserve(page, {
      slotId: slot.id,
      guestName: 'تست',
      guestFamily: 'پیامک',
      guestMobile: GUEST_MOBILE,
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
      displayStatus: 'RESERVED',
    })
    const sends = guestSends(result.testSms)
    expect(sends).toHaveLength(1)
    expect(sends[0]?.template).toBe('BOOKING_PAID')
    expect(sends.some((e) => e.template === 'BOOKING_PAY_LINK')).toBe(false)
    expect(result.payPin).toBeFalsy()
    expect(result.guestPayLinkSmsAutoSent).not.toBe(true)
  })

  test('single-hour unpaid: guest pay-link path when pin exists (no BOOKING_PAID)', async ({ page }) => {
    const bookable = await findBookableChain(page, 1)
    test.skip(!bookable, 'no free slot')
    const slot = bookable!.chain[0]!
    const result = await deskReserve(page, {
      slotId: slot.id,
      guestName: 'تست',
      guestFamily: 'لینک',
      guestMobile: GUEST_MOBILE,
      paymentMethod: 'CASH',
      paymentStatus: 'PAY_AT_CLUB',
      displayStatus: 'RESERVED',
    })
    const sends = guestSends(result.testSms)
  const paidSms = sends.filter((e) => e.template === 'BOOKING_PAID')
    expect(paidSms).toHaveLength(0)
    if (result.payPin) {
      expect(sends.some((e) => e.template === 'BOOKING_PAY_LINK')).toBe(true)
    }
  })

  test('multi-hour unpaid: one pay-link SMS per independent hour', async ({ page }) => {
    const bookable = await findBookableChain(page, 2)
    test.skip(!bookable, 'no 2-hour chain')
    const { chain } = bookable!
    const traces: ReserveResult[] = []
    for (let i = 0; i < chain.length; i++) {
      const slot = chain[i]!
      const result = await deskReserve(page, {
        slotId: slot.id,
        guestName: 'تست',
        guestFamily: 'لینک',
        guestMobile: GUEST_MOBILE,
        paymentMethod: 'CASH',
        paymentStatus: 'PAY_AT_CLUB',
        displayStatus: 'RESERVED',
      })
      traces.push(result)
    }
    const payLinkSends = traces.flatMap((t) => guestSends(t.testSms).filter((e) => e.template === 'BOOKING_PAY_LINK'))
    expect(payLinkSends.length).toBeGreaterThanOrEqual(chain.length)
    expect(traces.every((t) => !guestSends(t.testSms).some((e) => e.template === 'BOOKING_PAID'))).toBe(true)
  })

  test('multi-hour reserve paid cash: one guest SMS on last hour only', async ({ page }) => {
    const bookable = await findBookableChain(page, 3)
    test.skip(!bookable, 'no 3-hour chain')
    const { chain } = bookable!
    const range = { startTime: clock(chain[0]!.startTime), endTime: clock(chain[chain.length - 1]!.endTime) }
    const deskNotifyBookingIds: string[] = []
    const traces: ReserveResult[] = []
    for (let i = 0; i < chain.length; i++) {
      const isLast = i === chain.length - 1
      const result = await deskReserve(page, {
        slotId: chain[i]!.id,
        guestName: 'تست',
        guestFamily: 'چندساعته',
        guestMobile: GUEST_MOBILE,
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        displayStatus: 'RESERVED',
        deskNotifyBookingIds: isLast ? [...deskNotifyBookingIds] : undefined,
        skipNotify: !isLast,
        notifyStartTime: range.startTime,
        notifyEndTime: range.endTime,
      })
      if (result.bookingId) deskNotifyBookingIds.push(result.bookingId)
      traces.push(result)
    }
    const allGuestSends = traces.flatMap((t) => guestSends(t.testSms))
    expect(allGuestSends).toHaveLength(1)
    expect(allGuestSends[0]?.template).toBe('BOOKING_PAID')
    expect(traces[0]?.testSms?.some((e) => e.reason === 'skipNotify')).toBe(true)
  })

  test('multi-hour mark-paid: one confirmation SMS', async ({ page }) => {
    const bookable = await findBookableChain(page, 2)
    test.skip(!bookable, 'no 2-hour chain')
    const { chain } = bookable!
    const range = { startTime: clock(chain[0]!.startTime), endTime: clock(chain[1]!.endTime) }
    const deskNotifyBookingIds: string[] = []
    for (let i = 0; i < chain.length; i++) {
      const result = await deskReserve(page, {
        slotId: chain[i]!.id,
        guestName: 'تست',
        guestFamily: 'نقد',
        guestMobile: GUEST_MOBILE,
        paymentMethod: 'CASH',
        paymentStatus: 'PAY_AT_CLUB',
        displayStatus: 'RESERVED',
        skipNotify: true,
        notifyStartTime: range.startTime,
        notifyEndTime: range.endTime,
      })
      if (result.bookingId) deskNotifyBookingIds.push(result.bookingId)
    }
    const traces: ReserveResult[] = []
    for (let i = 0; i < chain.length; i++) {
      const isLast = i === chain.length - 1
      const result = await deskReserve(page, {
        slotId: chain[i]!.id,
        guestName: 'تست',
        guestFamily: 'نقد',
        guestMobile: GUEST_MOBILE,
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        deskNotifyBookingIds: isLast ? [...deskNotifyBookingIds] : undefined,
        skipNotify: !isLast,
        notifyStartTime: range.startTime,
        notifyEndTime: range.endTime,
      })
      traces.push(result)
    }
    const allGuestSends = traces.flatMap((t) => guestSends(t.testSms))
    expect(allGuestSends).toHaveLength(1)
    expect(allGuestSends[0]?.template).toBe('BOOKING_PAID')
  })
})