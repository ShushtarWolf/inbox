import { expect, test } from '@playwright/test'
import {
  isOwnerPhoneWidth,
  loginOwnerPassword,
  openOwnerMoreSheet,
} from './helpers/owner-panel.ts'

test('cancelled booking stays in owner history after the slot is blocked (IB-116)', async ({ page }) => {
  await loginOwnerPassword(page)

  const calendarRes = await page.request.get('/api/owner/calendar?date=2099-06-20')
  expect(calendarRes.ok()).toBeTruthy()
  const calendar = await calendarRes.json() as { slots?: Array<{ id: string; displayStatus: string }> }
  const freeSlot = calendar.slots?.find((s) => s.displayStatus === 'FREE')
  test.skip(!freeSlot, 'No FREE slot on test calendar day')

  const reserveRes = await page.request.post('/api/owner/reserve', {
    data: {
      slotId: freeSlot!.id,
      guestName: 'تست',
      guestFamily: 'لغو',
      guestMobile: '09123334455',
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

  if (isOwnerPhoneWidth(page)) {
    await openOwnerMoreSheet(page)
    await page.locator('.canva-more-tile').filter({ hasText: 'رزروها' }).click()
  } else {
    await page.locator('aside nav').getByRole('link', { name: 'رزروها', exact: true }).click()
  }
  await page.waitForURL(/\/owner\/bookings/)
  await page.getByRole('group', { name: 'بازه زمانی رزروها' }).getByRole('button', { name: 'لغو شده', exact: true }).click()
  await expect(page.locator('.canva-history-card').filter({ hasText: 'تست' }).first()).toBeVisible({ timeout: 20_000 })
})