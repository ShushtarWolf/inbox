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

const primaryId = 'b-primary-mock-ib101'
const siblingId = 'b-sibling-mock-ib101'
const slotPrimary = 'slot-primary-mock-ib101'
const slotSibling = 'slot-sibling-mock-ib101'
const courtId = 'court-mock-ib101'

function buildMockCalendar(date: string) {
  const collected = 145_000
  const primaryMeta = JSON.stringify({
    groupPrimaryBookingId: primaryId,
    groupSiblingBookingIds: [siblingId],
    sessionPrice: collected,
  })
  const siblingMeta = JSON.stringify({
    coveredByBookingId: primaryId,
    sessionPrice: 5000,
  })
  const paymentPrimary = {
    id: 'pay-primary-ib101',
    amount: collected,
    status: 'PAID',
    method: 'IPG',
    metadataJson: primaryMeta,
  }
  const paymentSibling = {
    id: 'pay-sibling-ib101',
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
        price: 5000,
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
        price: 5000,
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

test.describe('owner calendar covered sibling income (IB-101)', () => {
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

  test('second covered slot shows primary collected income in booking detail', async ({ page }) => {
    const cell = page.locator(`button[data-owner-cal-slot="${slotSibling}"]`)
    await expect(cell).toBeVisible({ timeout: 20_000 })
    await cell.scrollIntoViewIfNeeded()
    await cell.click()

    const panel = bookingDetailRoot(page)
    await expect(panel).toBeVisible({ timeout: 10_000 })
    await expect(panel.getByText('پرداخت‌شده')).toBeVisible()
    await expect(panel.getByText('۱۴۵٬۰۰۰', { exact: false })).toBeVisible()
    await expect(panel.getByText('۰ تومان', { exact: true })).toHaveCount(0)
  })
})