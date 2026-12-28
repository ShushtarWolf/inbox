import { expect, test, type Page } from '@playwright/test'
import { isoToJalaali, PERSIAN_MONTHS, toPersianDigits } from '../shared/jalali.ts'
import { loginOwnerPassword } from './helpers/owner-panel.ts'

const BOOKING_DATE = '2099-06-20'

function jalaliMonthIndex(jy: number, jm: number) {
  return jy * 12 + (jm - 1)
}

function parseHistoryMonthLabel(text: string): { jy: number; jm: number } | null {
  const jm = PERSIAN_MONTHS.findIndex((name) => text.includes(name)) + 1
  if (!jm) return null
  const fa = '۰۱۲۳۴۵۶۷۸۹'
  let digits = ''
  for (const ch of text) {
    if (ch >= '0' && ch <= '9') digits += ch
    else {
      const idx = fa.indexOf(ch)
      if (idx >= 0) digits += String(idx)
    }
  }
  const yearMatch = digits.match(/\d{4}/)
  if (!yearMatch) return null
  return { jy: Number(yearMatch[0]), jm }
}

async function openOwnerHistoryForDate(page: Page, iso: string) {
  const target = isoToJalaali(iso)
  const targetIdx = jalaliMonthIndex(target.jy, target.jm)
  const calMonth = page.locator('.canva-history-cal-month')
  await expect(calMonth).toBeVisible()
  const parsed = parseHistoryMonthLabel(await calMonth.innerText())
  if (!parsed) throw new Error('Could not parse owner history calendar month')
  let currentIdx = jalaliMonthIndex(parsed.jy, parsed.jm)
  const stepBtn = currentIdx < targetIdx
    ? page.getByRole('button', { name: 'ماه بعد', exact: true })
    : page.getByRole('button', { name: 'ماه قبل', exact: true })
  for (let i = 0; i < Math.abs(targetIdx - currentIdx); i++) await stepBtn.click()
  const landed = parseHistoryMonthLabel(await calMonth.innerText())
  if (!landed || landed.jy !== target.jy || landed.jm !== target.jm) {
    throw new Error(`Could not open history month for ${iso} (target ${target.jy}/${target.jm})`)
  }
}

test('cancelled booking stays in owner history after the slot is blocked (IB-116)', async ({ page }) => {
  test.setTimeout(180_000)
  await loginOwnerPassword(page)

  const calendarRes = await page.request.get(`/api/owner/calendar?date=${BOOKING_DATE}`)
  expect(calendarRes.ok()).toBeTruthy()
  const calendar = await calendarRes.json() as { slots?: Array<{ id: string; displayStatus: string }> }
  const freeSlot = calendar.slots?.find((s) => s.displayStatus === 'FREE')
  test.skip(!freeSlot, 'No FREE slot on test calendar day')

  const reserveRes = await page.request.post('/api/owner/reserve', {
    data: {
      slotId: freeSlot!.id,
      guestName: 'تست',
      guestFamily: 'لغو',
      guestMobile: '09128887766',
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
    },
  })
  expect(reserveRes.ok()).toBeTruthy()
  const reserved = await reserveRes.json() as { bookingId?: string }
  expect(reserved.bookingId).toBeTruthy()

  const cancelRes = await page.request.post('/api/owner/cancel', {
    data: { slotId: freeSlot!.id, reason: 'ib116-e2e' },
  })
  expect(cancelRes.ok()).toBeTruthy()

  const blockRes = await page.request.post('/api/owner/block', {
    data: {
      slotIds: [freeSlot!.id],
      guestName: 'بلوک',
      guestFamily: 'ib116',
      guestMobile: '09124445566',
    },
  })
  expect(blockRes.ok()).toBeTruthy()

  const bookingsRes = await page.request.get('/api/owner/bookings')
  expect(bookingsRes.ok()).toBeTruthy()
  const bookings = await bookingsRes.json() as { items?: Array<{ id: string; status: string }> }
  expect(bookings.items?.some((row) => row.id === reserved.bookingId && row.status === 'CANCELLED')).toBe(true)

  await page.goto('/owner/bookings', { waitUntil: 'domcontentloaded' })
  await page.waitForResponse((r) => r.url().includes('/api/owner/bookings') && r.ok(), { timeout: 30_000 })
  await openOwnerHistoryForDate(page, BOOKING_DATE)
  const day = isoToJalaali(BOOKING_DATE).jd
  await page.locator('button.canva-history-cal-day').filter({ hasText: toPersianDigits(String(day)) }).click()
  await expect(page.locator('.canva-history-card').filter({ hasText: 'تست' }).first()).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.canva-history-badge-cancelled').first()).toBeVisible()
})