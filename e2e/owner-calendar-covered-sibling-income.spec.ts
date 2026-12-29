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
    seriesPaymentPeers: [
      { id: primaryId, status: 'CONFIRMED', listPrice: listPerSession, payment: paymentPrimary },
      { id: siblingId, status: 'CONFIRMED', listPrice: listPerSession, payment: paymentSibling },
    ],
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

const seasonMultiId = 'season-multiday-ib113'
const mdPrimaryId = 'b-md-primary'
const mdSiblingId = 'b-md-sibling'
const mdSlotDay2 = 'slot-md-day2-ib113'

function buildMultiDaySeasonDay2Calendar(date: string) {
  const listEach = 100_000
  const checkout = 200_000
  const paymentPrimary = {
    id: 'pay-md-primary',
    amount: checkout,
    status: 'PAID',
    method: 'IPG',
    metadataJson: JSON.stringify({
      seasonBookingId: seasonMultiId,
      groupPrimaryBookingId: mdPrimaryId,
      groupSiblingBookingIds: [mdSiblingId],
      sessionPrice: listEach,
    }),
  }
  const paymentSibling = {
    id: 'pay-md-sibling',
    amount: 0,
    status: 'PAID',
    method: 'IPG',
    metadataJson: JSON.stringify({
      seasonBookingId: seasonMultiId,
      coveredByBookingId: mdPrimaryId,
      sessionPrice: listEach,
    }),
  }
  return {
    date,
    seriesPaymentPeers: [
      { id: mdPrimaryId, status: 'CONFIRMED', listPrice: listEach, payment: paymentPrimary },
      { id: mdSiblingId, status: 'CONFIRMED', listPrice: listEach, payment: paymentSibling },
    ],
    courts: [{
      id: courtId,
      nameFa: 'زمین ۳',
      nameEn: 'Court 3',
      effectiveOpenHour: 8,
      effectiveCloseHour: 22,
    }],
    slots: [{
      id: mdSlotDay2,
      courtId,
      date,
      price: listEach,
      startTime: '16:00',
      endTime: '17:00',
      displayStatus: 'PUBLIC',
      booking: {
        id: mdSiblingId,
        status: 'CONFIRMED',
        source: 'PLATFORM',
        guestName: 'فصل',
        guestFamily: 'چندروزه',
        paymentStatus: 'PAID',
        payment: paymentSibling,
      },
    }],
    clubOpenHour: 8,
    clubCloseHour: 22,
    sessionDurationMinutes: 60,
  }
}

const cancelPrimaryId = 'b-cancel-primary-ib113'
const cancelSiblingId = 'b-cancel-sibling-ib113'
const cancelSlotSibling = 'slot-cancel-sibling-ib113'

function buildCancelledPrimaryDay2Calendar(date: string) {
  const listEach = 100_000
  const checkout = 200_000
  const paymentPrimary = {
    id: 'pay-cancel-primary',
    amount: checkout,
    status: 'PAID',
    method: 'IPG',
    metadataJson: JSON.stringify({
      groupPrimaryBookingId: cancelPrimaryId,
      groupSiblingBookingIds: [cancelSiblingId],
      sessionPrice: listEach,
      sessionRefundsTotal: 100_000,
      sessionRefundedBookingIds: [cancelPrimaryId],
    }),
  }
  const paymentSibling = {
    id: 'pay-cancel-sibling',
    amount: 0,
    status: 'PAID',
    method: 'IPG',
    metadataJson: JSON.stringify({
      coveredByBookingId: cancelPrimaryId,
      sessionPrice: listEach,
    }),
  }
  return {
    date,
    seriesPaymentPeers: [
      { id: cancelPrimaryId, status: 'CANCELLED', listPrice: listEach, payment: paymentPrimary },
      { id: cancelSiblingId, status: 'CONFIRMED', listPrice: listEach, payment: paymentSibling },
    ],
    courts: [{
      id: courtId,
      nameFa: 'زمین ۳',
      nameEn: 'Court 3',
      effectiveOpenHour: 8,
      effectiveCloseHour: 22,
    }],
    slots: [{
      id: cancelSlotSibling,
      courtId,
      date,
      price: listEach,
      startTime: '17:00',
      endTime: '18:00',
      displayStatus: 'PUBLIC',
      booking: {
        id: cancelSiblingId,
        status: 'CONFIRMED',
        source: 'PLATFORM',
        guestName: 'لغو',
        guestFamily: 'اصلی',
        paymentStatus: 'PAID',
        payment: paymentSibling,
      },
    }],
    clubOpenHour: 8,
    clubCloseHour: 22,
    sessionDurationMinutes: 60,
  }
}

const sepPrimaryId = 'b-desk-primary-ib113'
const sepSiblingId = 'b-desk-sibling-ib113'
const sepSlotPrimary = 'slot-desk-primary-ib113'
const sepSlotSibling = 'slot-desk-sibling-ib113'

function buildSeparatelyPaidCalendar(date: string) {
  const listPrimary = 600_000
  const listSibling = 400_000
  const seriesPaymentPeers = [
    {
      id: sepPrimaryId,
      status: 'CONFIRMED',
      listPrice: listPrimary,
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
    {
      id: sepSiblingId,
      status: 'CONFIRMED',
      listPrice: listSibling,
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
  ]
  return {
    date,
    seriesPaymentPeers,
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

const unpaidPrimaryId = 'b-paid-primary-unpaid-ib113'
const unpaidSiblingId = 'b-unpaid-sibling-ib113'
const unpaidSlotPrimary = 'slot-paid-primary-unpaid-ib113'
const unpaidSlotSibling = 'slot-unpaid-sibling-ib113'

function buildPaidPrimaryUnpaidSiblingCalendar(date: string) {
  const listPrimary = 600_000
  const listSibling = 400_000
  const seasonId = 'season-unpaid-mock-ib113'
  const seriesPaymentPeers = [
    {
      id: unpaidPrimaryId,
      status: 'CONFIRMED',
      listPrice: listPrimary,
      payment: {
        id: 'pay-unpaid-primary',
        amount: listPrimary,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          seasonBookingId: seasonId,
          groupPrimaryBookingId: unpaidPrimaryId,
          groupSiblingBookingIds: [unpaidSiblingId],
          sessionPrice: listPrimary,
        }),
      },
    },
    {
      id: unpaidSiblingId,
      status: 'CONFIRMED',
      listPrice: listSibling,
      payment: {
        id: 'pay-unpaid-sibling',
        amount: listSibling,
        status: 'PAY_AT_CLUB',
        method: 'PAY_AT_CLUB',
        metadataJson: JSON.stringify({
          seasonBookingId: seasonId,
          coveredByBookingId: unpaidPrimaryId,
          sessionPrice: listSibling,
        }),
      },
    },
  ]
  return {
    date,
    seriesPaymentPeers,
    courts: [{
      id: courtId,
      nameFa: 'زمین ۳',
      nameEn: 'Court 3',
      effectiveOpenHour: 8,
      effectiveCloseHour: 22,
    }],
    slots: [
      {
        id: unpaidSlotPrimary,
        courtId,
        date,
        price: listPrimary,
        startTime: '12:00',
        endTime: '13:00',
        displayStatus: 'PUBLIC',
        booking: {
          id: unpaidPrimaryId,
          status: 'CONFIRMED',
          source: 'PLATFORM',
          guestName: 'پرداخت',
          guestFamily: 'بعدی',
          paymentStatus: 'PAID',
          payment: seriesPaymentPeers[0]!.payment,
        },
      },
      {
        id: unpaidSlotSibling,
        courtId,
        date,
        price: listSibling,
        startTime: '13:00',
        endTime: '14:00',
        displayStatus: 'PUBLIC',
        booking: {
          id: unpaidSiblingId,
          status: 'CONFIRMED',
          source: 'PLATFORM',
          guestName: 'پرداخت',
          guestFamily: 'بعدی',
          paymentStatus: 'PAY_AT_CLUB',
          payment: seriesPaymentPeers[1]!.payment,
        },
      },
    ],
    clubOpenHour: 8,
    clubCloseHour: 22,
    sessionDurationMinutes: 60,
  }
}

test.describe('owner calendar paid primary + unpaid sibling (IB-113)', () => {
  test.beforeEach(async ({ page }) => {
    const mockDate = todayIsoTehran()
    await page.route('**/api/owner/calendar**', async (route) => {
      const url = new URL(route.request().url())
      if (url.searchParams.has('from') || url.searchParams.has('to')) {
        await route.continue()
        return
      }
      await route.fulfill({ json: buildPaidPrimaryUnpaidSiblingCalendar(mockDate) })
    })
    await loginOwnerPassword(page)
  })

  test('paid primary shows 600k (not 360k split)', async ({ page }) => {
    await assertIncomeOnSlot(page, unpaidSlotPrimary, '۶۰۰٬۰۰۰', '۳۶۰٬۰۰۰')
  })

  test('unpaid sibling does not show split income (240k)', async ({ page }) => {
    await assertIncomeOnSlot(page, unpaidSlotSibling, '۰', '۲۴۰٬۰۰۰')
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

test.describe('owner calendar multi-day season peers (IB-113)', () => {
  test.beforeEach(async ({ page }) => {
    const mockDate = todayIsoTehran()
    await page.route('**/api/owner/calendar**', async (route) => {
      const url = new URL(route.request().url())
      if (url.searchParams.has('from') || url.searchParams.has('to')) {
        await route.continue()
        return
      }
      await route.fulfill({ json: buildMultiDaySeasonDay2Calendar(mockDate) })
    })
    await loginOwnerPassword(page)
  })

  test('day-2 slot shows 100k share, not full 200k checkout', async ({ page }) => {
    await assertIncomeOnSlot(page, mdSlotDay2, '۱۰۰٬۰۰۰', '۲۰۰٬۰۰۰')
  })
})

test.describe('owner calendar cancelled primary peer (IB-113)', () => {
  test.beforeEach(async ({ page }) => {
    const mockDate = todayIsoTehran()
    await page.route('**/api/owner/calendar**', async (route) => {
      const url = new URL(route.request().url())
      if (url.searchParams.has('from') || url.searchParams.has('to')) {
        await route.continue()
        return
      }
      await route.fulfill({ json: buildCancelledPrimaryDay2Calendar(mockDate) })
    })
    await loginOwnerPassword(page)
  })

  test('active sibling shows 100k remaining net, not 0', async ({ page }) => {
    await assertIncomeOnSlot(page, cancelSlotSibling, '۱۰۰٬۰۰۰')
  })
})