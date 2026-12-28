import { expect, type Locator, type Page } from '@playwright/test'

async function tryPickSlotOnDays(page: Page, dayButtons: Locator, freeSlot: Locator) {
  const dayCount = await dayButtons.count()
  for (let dayIdx = 0; dayIdx < dayCount; dayIdx += 1) {
    const slotsLoad = page.waitForResponse(
      (res) => res.url().includes('/api/slots/available') && res.ok(),
      { timeout: 15_000 },
    )
    await dayButtons.nth(dayIdx).click()
    await slotsLoad.catch(() => {})
    await expect(page.locator('.canva-club-slot-grid')).toBeVisible({ timeout: 15_000 })
    try {
      await expect.poll(async () => freeSlot.count(), {
        timeout: 12_000,
        intervals: [250, 500, 1000],
      }).toBeGreaterThan(0)
      await expect(freeSlot.first()).toBeVisible({ timeout: 5_000 })
      return true
    } catch {
      // Try next day.
    }
  }
  return false
}

export async function pickFreeClubSlot(page: Page) {
  await page.getByRole('heading', { name: 'انتخاب تاریخ و زمان' }).scrollIntoViewIfNeeded()
  const bookingCal = page.locator('.canva-club-book-cal')
  const freeSlot = page.locator('.canva-club-book-slots').locator(
    'button.canva-club-slot:not(.canva-club-slot-booked):not([disabled])',
  )

  const compact = bookingCal.getByTestId('club-compact-days')
  if (await compact.isVisible().catch(() => false)) {
    const compactDays = compact.locator('button.club-compact-day:not(.canva-club-cal-day-disabled):not([disabled])')
    if (await tryPickSlotOnDays(page, compactDays, freeSlot)) {
      return freeSlot.first()
    }
    await bookingCal.getByTestId('club-full-calendar-toggle').click()
    await expect(bookingCal.locator('#club-full-calendar')).toBeVisible({ timeout: 5_000 })
  }

  await expect(bookingCal.locator('.canva-club-cal-grid')).toBeVisible({ timeout: 15_000 })
  const nextMonth = bookingCal.getByRole('button', { name: 'ماه بعد' })
  const selectableDay = bookingCal.locator(
    'button.canva-club-cal-day:not(.canva-club-cal-day-disabled):not([disabled])',
  )

  for (let month = 0; month < 14; month += 1) {
    if (await tryPickSlotOnDays(page, selectableDay, freeSlot)) {
      return freeSlot.first()
    }
    if (month < 13) {
      await expect(nextMonth).toBeVisible({ timeout: 5_000 })
      await nextMonth.click()
      await page.waitForTimeout(300)
    }
  }
  throw new Error('No bookable free slot found within booking horizon')
}