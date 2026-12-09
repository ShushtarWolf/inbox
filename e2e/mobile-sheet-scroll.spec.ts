import { test, expect, type Page } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
}

async function pickFreeClubSlot(page: Page) {
  await page.getByRole('heading', { name: 'انتخاب تاریخ و زمان' }).scrollIntoViewIfNeeded()
  const bookingCal = page.locator('.canva-club-book-cal')
  await expect(bookingCal.locator('.canva-club-cal-grid')).toBeVisible({ timeout: 15_000 })
  const nextMonth = bookingCal.getByRole('button', { name: 'ماه بعد' })
  const selectableDay = bookingCal.locator(
    'button.canva-club-cal-day:not(.canva-club-cal-day-disabled):not([disabled])',
  )
  const freeSlot = page.locator('.canva-club-book-slots').locator(
    'button.canva-club-slot:not(.canva-club-slot-booked):not([disabled])',
  )

  for (let month = 0; month < 14; month += 1) {
    const dayCount = await selectableDay.count()
    for (let dayIdx = 0; dayIdx < dayCount; dayIdx += 1) {
      const slotsLoad = page.waitForResponse(
        (res) => res.url().includes('/api/slots/available') && res.ok(),
        { timeout: 15_000 },
      )
      await selectableDay.nth(dayIdx).click()
      await slotsLoad.catch(() => {})
      await expect(page.locator('.canva-club-slot-grid')).toBeVisible({ timeout: 15_000 })
      try {
        await expect.poll(async () => freeSlot.count(), {
          timeout: 12_000,
          intervals: [250, 500, 1000],
        }).toBeGreaterThan(0)
        await expect(freeSlot.first()).toBeVisible({ timeout: 5_000 })
        return freeSlot.first()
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

async function openOwnerEquipmentSheet(page: Page) {
  await page.setViewportSize({ width: 390, height: 520 })
  await page.goto('/owner/equipments')
  await page.waitForURL(/\/owner\/equipments/)
  await page.waitForLoadState('networkidle')
  await page.locator('button.canva-equip-add').first().click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

/**
 * IB-82 — bottom sheets must use one phone scroll surface (dialog), not overlay + nested bodies.
 */
test.describe('mobile sheet scroll (IB-82)', () => {
  test('owner equipment sheet focus keeps overlay at scrollTop 0', async ({ page }) => {
    await loginOwnerPassword(page)
    await openOwnerEquipmentSheet(page)

    const nameInput = page.locator('.canva-sheet-dialog input.neo-input').first()
    await nameInput.scrollIntoViewIfNeeded()

    await page.evaluate(() => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '280px')
      document.documentElement.style.setProperty('--app-vv-height', '420px')
    })
    await nameInput.click()
    await page.waitForTimeout(200)

    const metrics = await page.evaluate(() => {
      const overlayEl = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
      const inputEl = document.querySelector('.canva-sheet-dialog input.neo-input') as HTMLElement | null
      return {
        overlayScrollTop: overlayEl?.scrollTop ?? 0,
        inputTop: inputEl?.getBoundingClientRect().top ?? 0,
        overlayOverflow: overlayEl ? getComputedStyle(overlayEl).overflowY : '',
      }
    })

    expect(metrics.overlayScrollTop).toBeLessThan(8)
    expect(metrics.overlayOverflow).toBe('hidden')
    await expect(nameInput).toBeVisible()
    expect(metrics.inputTop).toBeGreaterThan(8)
    expect(metrics.inputTop).toBeLessThan(420)
  })

  test('athlete booking confirm sheet scroll does not move the page behind (IB-85)', async ({ page }) => {
    test.setTimeout(120_000)
    await loginAthleteViaApi(page)
    await page.setViewportSize({ width: 390, height: 664 })
    await page.goto('/clubs/padel-zone-tehran')
    await expect(page.getByRole('heading', { name: 'انتخاب تاریخ و زمان' })).toBeVisible({ timeout: 25_000 })

    const freeSlot = await pickFreeClubSlot(page)
    await freeSlot.click()
    const cta = page.locator('.canva-club-book-cta')
    await expect(cta).toBeEnabled({ timeout: 10_000 })
    await cta.click()
    await expect(page.locator('.canva-confirm-book')).toBeVisible({ timeout: 15_000 })

    const bgTop = await page.evaluate(() => {
      const marker = document.querySelector('.canva-club-book-cal') as HTMLElement | null
      return marker?.getBoundingClientRect().top ?? 0
    })

    const lock = await page.evaluate(() => ({
      fixed: getComputedStyle(document.body).position === 'fixed',
      locked: document.documentElement.hasAttribute('data-app-modal-scroll-lock'),
    }))
    expect(lock.fixed).toBe(true)
    expect(lock.locked).toBe(true)

    const scrollMetrics = await page.evaluate(() => {
      const dialog = document.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const inner = document.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
      if (inner) inner.scrollTop = inner.scrollHeight
      return {
        dialogOverflow: dialog ? getComputedStyle(dialog).overflowY : '',
        innerOverflow: inner ? getComputedStyle(inner).overflowY : '',
        innerScrollTop: inner?.scrollTop ?? 0,
      }
    })
    expect(scrollMetrics.innerOverflow).toMatch(/auto|scroll/)
    expect(scrollMetrics.dialogOverflow).toBe('hidden')
    expect(scrollMetrics.innerScrollTop).toBeGreaterThan(8)
    await page.waitForTimeout(150)

    const bgTopAfter = await page.evaluate(() => {
      const marker = document.querySelector('.canva-club-book-cal') as HTMLElement | null
      return marker?.getBoundingClientRect().top ?? 0
    })
    expect(Math.abs(bgTopAfter - bgTop)).toBeLessThan(4)

    await expect(page.locator('.canva-confirm-book-cta').first()).toBeVisible()
  })

  test('canva-input class is at least 16px on phone (iOS zoom guard)', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/owner/calendar')
    const fontSize = await page.evaluate(() => {
      const el = document.createElement('input')
      el.className = 'canva-input'
      document.body.appendChild(el)
      const size = window.getComputedStyle(el).fontSize
      el.remove()
      return size
    })
    expect(parseFloat(fontSize)).toBeGreaterThanOrEqual(16)
  })
})