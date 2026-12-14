import { test, expect, type Page } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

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

async function openAthleteConfirmSheet(page: Page) {
  await loginAthleteViaApi(page)
  await page.setViewportSize({ width: 390, height: 667 })
  await page.goto('/clubs/padel-zone-tehran')
  await page.evaluate(() => window.scrollTo(0, 500))
  await expect(page.getByRole('heading', { name: 'انتخاب تاریخ و زمان' })).toBeVisible({ timeout: 25_000 })

  const freeSlot = await pickFreeClubSlot(page)
  await freeSlot.click()
  const cta = page.locator('.canva-club-book-cta')
  await expect(cta).toBeEnabled({ timeout: 10_000 })
  await cta.click()
  await expect(page.locator('.canva-confirm-book')).toBeVisible({ timeout: 15_000 })
}

/**
 * IB-82 — bottom sheets must use one phone scroll surface (dialog), not overlay + nested bodies.
 */
test.describe('mobile sheet scroll (IB-82)', () => {
  test('athlete confirm: page scrollY 0, inner body scrolls, pay CTA in viewport (IB-85)', async ({ page }) => {
    test.setTimeout(120_000)
    await openAthleteConfirmSheet(page)

    await expect.poll(async () => page.evaluate(() => window.scrollY)).toBe(0)

    await page.evaluate(() => {
      const inner = document.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
      if (!inner || inner.querySelector('[data-test-tall-pad]')) return
      const pad = document.createElement('div')
      pad.setAttribute('data-test-tall-pad', '1')
      pad.style.height = `${Math.round(window.innerHeight * 1.4)}px`
      pad.style.flexShrink = '0'
      inner.prepend(pad)
    })

    const beforeScroll = await page.evaluate(() => {
      const dialog = document.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const inner = document.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
      const pay = document.querySelector('.canva-confirm-book-footer .canva-confirm-book-cta') as HTMLElement | null
      const vh = window.innerHeight
      const payRect = pay?.getBoundingClientRect()
      return {
        scrollY: window.scrollY,
        dialogOverflow: dialog ? getComputedStyle(dialog).overflowY : '',
        innerOverflow: inner ? getComputedStyle(inner).overflowY : '',
        dialogScrollTop: dialog?.scrollTop ?? 0,
        innerScrollable: inner ? inner.scrollHeight > inner.clientHeight + 4 : false,
        payInView: payRect
          ? payRect.top >= 0 && payRect.bottom <= vh + 2
          : false,
      }
    })

    expect(beforeScroll.scrollY).toBe(0)
    expect(beforeScroll.dialogOverflow).toBe('hidden')
    expect(beforeScroll.innerOverflow).toMatch(/auto|scroll/)
    expect(beforeScroll.innerScrollable).toBe(true)
    expect(beforeScroll.payInView).toBe(true)
    expect(beforeScroll.dialogScrollTop).toBeLessThan(4)

    await page.evaluate(() => {
      const inner = document.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
      if (inner) inner.scrollTop = inner.scrollHeight
    })
    await page.waitForTimeout(100)

    const afterInnerScroll = await page.evaluate(() => {
      const dialog = document.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const inner = document.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
      const pay = document.querySelector('.canva-confirm-book-footer .canva-confirm-book-cta') as HTMLElement | null
      const vh = window.innerHeight
      const payRect = pay?.getBoundingClientRect()
      return {
        scrollY: window.scrollY,
        dialogScrollTop: dialog?.scrollTop ?? 0,
        innerScrollTop: inner?.scrollTop ?? 0,
        payInView: payRect
          ? payRect.top >= 0 && payRect.bottom <= vh + 2
          : false,
      }
    })

    expect(afterInnerScroll.scrollY).toBe(0)
    expect(afterInnerScroll.dialogScrollTop).toBeLessThan(4)
    expect(afterInnerScroll.innerScrollTop).toBeGreaterThan(8)
    expect(afterInnerScroll.payInView).toBe(true)
  })

  test('athlete confirm discount focus uses dialog scroll when keyboard open (IB-45)', async ({ page }) => {
    test.setTimeout(120_000)
    await openAthleteConfirmSheet(page)

    await page.evaluate(() => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '280px')
      document.documentElement.style.setProperty('--app-vv-height', '390px')
    })

    const metrics = await page.evaluate(() => {
      const dialog = document.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const inner = document.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
      return {
        dialogOverflow: dialog ? getComputedStyle(dialog).overflowY : '',
        innerOverflow: inner ? getComputedStyle(inner).overflowY : '',
      }
    })

    expect(metrics.dialogOverflow).toMatch(/auto|scroll/)
    expect(metrics.innerOverflow).toBe('visible')

    const discount = page.locator('#confirm-discount')
    await discount.scrollIntoViewIfNeeded()
    await discount.click()
    await page.waitForTimeout(150)

    await expect(discount).toBeVisible()
  })
})