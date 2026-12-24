import { test, expect } from '@playwright/test'
import { loginOwnerPassword } from './helpers/owner-panel.ts'

function todayIsoTehran(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

const primaryId = 'b-primary-mock-ib113'
const siblingId = 'b-sibling-mock-ib113'
const slotPrimary = 'slot-primary-mock-ib113'
const slotSibling = 'slot-sibling-mock-ib113'
const courtId = 'court-mock-ib113'

function buildMockCalendar(date: string) {
  const collected = 145_000
  const listPerSession = 5000
  const perSessionIncome = 72_500
  const primaryMeta = JSON.stringify({
    groupPrimaryBookingId: primaryId,
    groupSiblingBookingIds: [siblingId],
    sessionPrice: collected,
  })
  const siblingMeta = JSON.stringify({
    coveredByBookingId: primaryId,
    sessionPrice: listPerSession,
  })
  const paymentPrimary = {
    id: 'pay-primary-ib113',
    amount: collected,
    status: 'PAID',
    method: 'IPG',
    metadataJson: primaryMeta,
  }
  const paymentSibling = {
    id: 'pay-sibling-ib113',
    amount: 0,
    status: 'PAID',
    method: 'IPG',
    metadataJson: siblingMeta,
  }
  return {
    date,
    courts: [{
      id: courtId,
      nameFa: 'زمین ۳',
      nameEn: 'Court 3',
      effectiveOpenHour: 8,
      effectiveCloseHour: 22,
    }],
    slots: [
      {
        id: slotPrimary,
        courtId,
        date,
        price: listPerSession,
        startTime: '14:00',
        endTime: '15:00',
        displayStatus: 'PUBLIC',
        booking: {
          id: primaryId,
          status: 'CONFIRMED',
          source: 'PLATFORM',
          guestName: 'نیلوفر',
          guestFamily: 'مقیمی',
          paymentStatus: 'PAID',
          payment: paymentPrimary,
        },
      },
      {
        id: slotSibling,
        courtId,
        date,
        price: listPerSession,
        startTime: '15:00',
        endTime: '16:00',
        displayStatus: 'PUBLIC',
        booking: {
          id: siblingId,
          status: 'CONFIRMED',
          source: 'PLATFORM',
          guestName: 'نیلوفر',
          guestFamily: 'مقیمی',
          paymentStatus: 'PAID',
          payment: paymentSibling,
        },
      },
    ],
    clubOpenHour: 8,
    clubCloseHour: 22,
    sessionDurationMinutes: 60,
  }
}

function bookingDetailRoot(page: import('@playwright/test').Page) {
  return page.getByRole('dialog', { name: 'رزرو فعلی' })
}

async function assertPerSessionIncome(page: import('@playwright/test').Page, slotId: string, perSessionLabel: string) {
  const cell = page.locator(`button[data-owner-cal-slot="${slotId}"]`)
  await expect(cell).toBeVisible({ timeout: 20_000 })
  await cell.scrollIntoViewIfNeeded()
  await cell.click()

  const panel = bookingDetailRoot(page)
  await expect(panel).toBeVisible({ timeout: 10_000 })
  await expect(panel.getByText('پرداخت‌شده')).toBeVisible()
  await expect(panel.getByText(perSessionLabel, { exact: false })).toBeVisible()
  await expect(panel.getByText('۱۴۵٬۰۰۰', { exact: false })).toHaveCount(0)
  await panel.getByRole('button', { name: 'بستن' }).click()
  await expect(panel).toBeHidden()
}

test.describe('owner calendar per-session income (IB-113)', () => {
  test.beforeEach(async ({ page }) => {
    const mockDate = todayIsoTehran()
    await page.route('**/api/owner/calendar**', async (route) => {
      const url = new URL(route.request().url())
      if (url.searchParams.has('from') || url.searchParams.has('to')) {
        await route.continue()
        return
      }
      await route.fulfill({ json: buildMockCalendar(mockDate) })
    })
    await loginOwnerPassword(page)
  })

  test('covered sibling slot shows per-session income, not checkout total', async ({ page }) => {
    await assertPerSessionIncome(page, slotSibling, '۷۲٬۵۰۰')
  })

  test('primary slot shows per-session income, not checkout total', async ({ page }) => {
    await assertPerSessionIncome(page, slotPrimary, '۷۲٬۵۰۰')
  })
})