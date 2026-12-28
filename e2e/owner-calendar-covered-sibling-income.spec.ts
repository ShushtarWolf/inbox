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

const sepPrimaryId = 'b-desk-primary-ib113'
const sepSiblingId = 'b-desk-sibling-ib113'
const sepSlotPrimary = 'slot-desk-primary-ib113'
const sepSlotSibling = 'slot-desk-sibling-ib113'

function buildSeparatelyPaidCalendar(date: string) {
  const listPrimary = 600_000
  const listSibling = 400_000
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
        id: sepSlotPrimary,
        courtId,
        date,
        price: listPrimary,
        startTime: '10:00',
        endTime: '11:00',
        displayStatus: 'PUBLIC',
        booking: {
          id: sepPrimaryId,
          status: 'CONFIRMED',
          source: 'CLUB',
          guestName: 'بهناز',
          guestFamily: 'تست',
          paymentStatus: 'PAID',
          payment: {
            id: 'pay-desk-primary',
            amount: listPrimary,
            status: 'PAID',
            method: 'CASH',
            metadataJson: JSON.stringify({
              groupPrimaryBookingId: sepPrimaryId,
              groupSiblingBookingIds: [sepSiblingId],
              sessionPrice: listPrimary,
              seasonBookingId: 'season-mock-ib113',
            }),
          },
        },
      },
      {
        id: sepSlotSibling,
        courtId,
        date,
        price: listSibling,
        startTime: '11:00',
        endTime: '12:00',
        displayStatus: 'PUBLIC',
        booking: {
          id: sepSiblingId,
          status: 'CONFIRMED',
          source: 'CLUB',
          guestName: 'بهناز',
          guestFamily: 'تست',
          paymentStatus: 'PAID',
          payment: {
            id: 'pay-desk-sibling',
            amount: listSibling,
            status: 'PAID',
            method: 'CASH',
            metadataJson: JSON.stringify({
              coveredByBookingId: sepPrimaryId,
              sessionPrice: listSibling,
              seasonBookingId: 'season-mock-ib113',
            }),
          },
        },
      },
    ],
    clubOpenHour: 8,
    clubCloseHour: 22,
    sessionDurationMinutes: 60,
  }
}

async function assertIncomeOnSlot(
  page: import('@playwright/test').Page,
  slotId: string,
  expectedLabel: string,
  mustNotShow?: string,
) {
  const cell = page.locator(`button[data-owner-cal-slot="${slotId}"]`)
  await expect(cell).toBeVisible({ timeout: 20_000 })
  await cell.scrollIntoViewIfNeeded()
  await cell.click()
  const panel = bookingDetailRoot(page)
  await expect(panel).toBeVisible({ timeout: 10_000 })
  await expect(panel.getByText(expectedLabel, { exact: false })).toBeVisible()
  if (mustNotShow) {
    await expect(panel.getByText(mustNotShow, { exact: false })).toHaveCount(0)
  }
  await panel.getByRole('button', { name: 'بستن' }).click()
  await expect(panel).toBeHidden()
}

test.describe('owner calendar combined checkout income (IB-113)', () => {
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

test.describe('owner calendar separately paid sessions (IB-113)', () => {
  test.beforeEach(async ({ page }) => {
    const mockDate = todayIsoTehran()
    await page.route('**/api/owner/calendar**', async (route) => {
      const url = new URL(route.request().url())
      if (url.searchParams.has('from') || url.searchParams.has('to')) {
        await route.continue()
        return
      }
      await route.fulfill({ json: buildSeparatelyPaidCalendar(mockDate) })
    })
    await loginOwnerPassword(page)
  })

  test('first session shows 600k (not 360k split)', async ({ page }) => {
    await assertIncomeOnSlot(page, sepSlotPrimary, '۶۰۰٬۰۰۰', '۳۶۰٬۰۰۰')
  })

  test('second session shows 400k (not 240k split)', async ({ page }) => {
    await assertIncomeOnSlot(page, sepSlotSibling, '۴۰۰٬۰۰۰', '۲۴۰٬۰۰۰')
  })
})