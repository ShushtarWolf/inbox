import { test, expect, type Page } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
}

/** Pick a calendar day that exposes at least one free slot (see ios-safari-taps). */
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
        await expect.poll(async () => freeSlot.count(), { timeout: 12_000, intervals: [250, 500, 1000] }).toBeGreaterThan(0)
        await expect(freeSlot.first()).toBeVisible({ timeout: 5_000 })
        return freeSlot.first()
      } catch {
        // try next day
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

  test('athlete confirm sheet scrolls on dialog without moving the page (IB-85)', async ({ page }) => {
    test.setTimeout(120_000)
    await loginAthleteViaApi(page)
    await page.setViewportSize({ width: 390, height: 664 })
    await page.goto('/clubs/padel-zone-tehran')
    await expect(page.locator('.canva-club-book-cta')).toBeVisible({ timeout: 15_000 })

    const freeSlot = await pickFreeClubSlot(page)
    await freeSlot.click()
    const cta = page.locator('.canva-club-book-cta')
    await expect(cta).toBeEnabled({ timeout: 10_000 })
    await cta.click()
    await expect(page.locator('.canva-sheet-dialog.canva-confirm-book, .canva-sheet-dialog .canva-confirm-book')).toBeVisible({ timeout: 15_000 })

    const payBtn = page.locator('.canva-confirm-book-cta').first()
    const beforeScroll = await page.evaluate(() => ({
      pageY: window.scrollY,
      htmlOverflow: getComputedStyle(document.documentElement).overflow,
      bodyOverflow: getComputedStyle(document.body).overflow,
    }))
    expect(beforeScroll.bodyOverflow).toBe('hidden')

    const metrics = await page.evaluate(() => {
      const dialog = document.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const appBody = document.querySelector('.app-modal-body-sheet') as HTMLElement | null
      const pay = document.querySelector('.canva-confirm-book-cta') as HTMLElement | null
      if (!dialog || !pay) return null
      const dialogStyle = getComputedStyle(dialog)
      const appBodyStyle = appBody ? getComputedStyle(appBody) : null
      dialog.scrollTop = dialog.scrollHeight
      return {
        dialogOverflowY: dialogStyle.overflowY,
        appBodyOverflowY: appBodyStyle?.overflowY ?? '',
        dialogScrollable: dialog.scrollHeight > dialog.clientHeight + 8,
        payVisibleAfterScroll: pay.getBoundingClientRect().bottom <= window.innerHeight + 2,
        dialogScrollTop: dialog.scrollTop,
      }
    })
    expect(metrics).not.toBeNull()
    expect(metrics!.dialogOverflowY).toBe('auto')
    expect(metrics!.appBodyOverflowY).toBe('visible')
    expect(metrics!.dialogScrollable).toBe(true)
    expect(metrics!.payVisibleAfterScroll).toBe(true)
    expect(metrics!.dialogScrollTop).toBeGreaterThan(0)

    const afterScroll = await page.evaluate(() => window.scrollY)
    expect(afterScroll).toBe(beforeScroll.pageY)
    await expect(payBtn).toBeVisible()

    const discount = page.locator('#confirm-discount')
    await discount.scrollIntoViewIfNeeded()
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '280px')
    })
    await discount.click()
    await page.waitForTimeout(200)
    const focusMetrics = await page.evaluate(() => {
      const overlayEl = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
      const dialog = document.querySelector('.canva-sheet-dialog') as HTMLElement | null
      return {
        overlayScrollTop: overlayEl?.scrollTop ?? 0,
        dialogOverflowY: dialog ? getComputedStyle(dialog).overflowY : '',
      }
    })
    expect(focusMetrics.overlayScrollTop).toBeLessThan(8)
    expect(focusMetrics.dialogOverflowY).toBe('auto')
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