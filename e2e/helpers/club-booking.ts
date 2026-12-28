import { expect, type Page } from '@playwright/test'

export async function pickFreeClubSlot(page: Page) {
  await page.getByRole('heading', { name: 'انتخاب تاریخ و زمان' }).scrollIntoViewIfNeeded()
  const bookingCal = page.locator('.canva-club-book-cal')
  await expect(bookingCal).toBeVisible({ timeout: 15_000 })
  const freeSlot = page.locator('.canva-club-book-slots').locator(
    'button.canva-club-slot:not(.canva-club-slot-booked):not([disabled])',
  )

  async function tryPickDay(dayBtn: ReturnType<Page['locator']>) {
    const slotsLoad = page.waitForResponse(
      (res) => res.url().includes('/api/slots/available') && res.ok(),
      { timeout: 15_000 },
    )
    await dayBtn.click()
    await slotsLoad.catch(() => {})
    await expect(page.locator('.canva-club-slot-grid')).toBeVisible({ timeout: 15_000 })
    await expect.poll(async () => freeSlot.count(), {
      timeout: 12_000,
      intervals: [250, 500, 1000],
    }).toBeGreaterThan(0)
    await expect(freeSlot.first()).toBeVisible({ timeout: 5_000 })
    return freeSlot.first()
  }

  const compactDays = bookingCal.locator('button.club-compact-day:not([disabled])')
  if (await compactDays.first().isVisible().catch(() => false)) {
    const compactCount = await compactDays.count()
    for (let dayIdx = 0; dayIdx < compactCount; dayIdx += 1) {
      try {
        return await tryPickDay(compactDays.nth(dayIdx))
      } catch {
        // Try next compact day.
      }
    }
  }

  const monthGrid = bookingCal.locator('.canva-club-cal-grid')
  if (!(await monthGrid.isVisible().catch(() => false))) {
    const toggle = page.getByTestId('club-full-calendar-toggle')
    if (await toggle.isVisible().catch(() => false)) {
      const label = ((await toggle.textContent()) || '').trim()
      if (label.includes('ماهانه')) await toggle.click()
    }
  }
  await expect(monthGrid).toBeVisible({ timeout: 15_000 })

  const nextMonth = bookingCal.getByRole('button', { name: 'ماه بعد' })
  const selectableDay = bookingCal.locator(
    'button.canva-club-cal-day:not(.canva-club-cal-day-disabled):not([disabled])',
  )

  for (let month = 0; month < 14; month += 1) {
    const dayCount = await selectableDay.count()
    for (let dayIdx = 0; dayIdx < dayCount; dayIdx += 1) {
      try {
        return await tryPickDay(selectableDay.nth(dayIdx))
      } catch {
        // Try next day.
      }
    }
    if (month < 13) {
      await expect(nextMonth).toBeVisible({ timeout: 5_000 })
      await nextMonth.click()
      await page.waitForTimeout(300)
    }
  }
  throw new Error('No bookable free slot found within booking horizon')
}