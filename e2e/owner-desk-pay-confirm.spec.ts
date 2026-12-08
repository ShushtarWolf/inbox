import { test, expect, type Page } from '@playwright/test'

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner/)
}

/**
 * Owner desk checkout (pay confirm) — cash / pay-link CTAs must fire API reserve.
 * WebKit mobile viewport (iOS Safari regression guard).
 */
test.describe('owner desk pay confirm', () => {
  test.beforeEach(async ({ page }) => {
    await loginOwnerPassword(page)
    await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 20_000 })
  })

  test('past free slot → reserve → pay cash completes', async ({ page }) => {
    const freeCell = page.locator(
      'button.canva-cal-grid-cell.slot-free, button.canva-cal-grid-cell.slot-past',
    ).first()
    await freeCell.click()
    await expect(page.locator('.canva-selection-bar')).toBeVisible({ timeout: 10_000 })
    await page.locator('.canva-selection-bar-btn-primary').click()
    await expect(page.locator('[data-app-modal-overlay]')).toBeVisible({ timeout: 10_000 })
    await page.locator('#owner-reserve-guest-name, #owner-guest-name').first().fill('تست')
    await page.locator('#owner-reserve-guest-mobile, #owner-guest-mobile').first().fill('09121234567')
    await page.locator('.canva-sheet-submit').filter({ hasText: /ثبت رزرو/ }).click()
    await expect(page.locator('.canva-desk-pay-panel').getByRole('heading', { name: 'تایید رزرو میز' })).toBeVisible({ timeout: 10_000 })
    const reservePromise = page.waitForResponse(
      (res) => res.url().includes('/api/owner/reserve') && res.request().method() === 'POST',
      { timeout: 15_000 },
    )
    await page.getByRole('button', { name: 'پرداخت نقدی' }).click()
    const reserveRes = await reservePromise
    expect(reserveRes.ok()).toBeTruthy()
  })

  test('walk-in phone focus does not scroll the modal overlay (iOS keyboard guard)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 520 })
    const freeCell = page.locator(
      'button.canva-cal-grid-cell.slot-free, button.canva-cal-grid-cell.slot-past',
    ).first()
    await freeCell.click()
    await expect(page.locator('.canva-selection-bar')).toBeVisible({ timeout: 10_000 })
    await page.locator('.canva-selection-bar-btn-primary').click()
    await expect(page.locator('#owner-reserve-guest-mobile')).toBeVisible({ timeout: 10_000 })

    await page.locator('#owner-reserve-guest-name').fill('تست')
    await page.locator('#owner-reserve-guest-family').fill('مهمان')
    await page.evaluate(() => {
      const panel = document.querySelector('.canva-owner-slot-modal .venus-modal-panel') as HTMLElement | null
      if (panel && panel.scrollHeight > panel.clientHeight + 4) {
        panel.scrollTop = panel.scrollHeight - panel.clientHeight
      }
    })

    await page.evaluate(() => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '280px')
      document.documentElement.style.setProperty('--app-vv-height', '420px')
    })
    const mobile = page.locator('#owner-reserve-guest-mobile')
    await mobile.click()
    await page.waitForTimeout(200)
    const metrics = await page.evaluate(() => {
      const overlayEl = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
      const bodyEl = document.querySelector(
        '.canva-owner-slot-modal .app-modal-body-sheet',
      ) as HTMLElement | null
      const mobileEl = document.getElementById('owner-reserve-guest-mobile')
      return {
        overlayScrollTop: overlayEl?.scrollTop ?? 0,
        bodyScrollTop: bodyEl?.scrollTop ?? 0,
        mobileTop: mobileEl?.getBoundingClientRect().top ?? 0,
      }
    })
    expect(metrics.overlayScrollTop).toBeLessThan(8)
    expect(metrics.bodyScrollTop).toBeLessThan(8)
    await expect(mobile).toBeVisible()
    expect(metrics.mobileTop).toBeGreaterThan(8)
    expect(metrics.mobileTop).toBeLessThan(420)
  })

  test('desk percent focus does not scroll the modal overlay (iOS keyboard guard)', async ({ page }) => {
    const freeCell = page.locator(
      'button.canva-cal-grid-cell.slot-free, button.canva-cal-grid-cell.slot-past',
    ).first()
    await freeCell.click()
    await expect(page.locator('.canva-selection-bar')).toBeVisible({ timeout: 10_000 })
    await page.locator('.canva-selection-bar-btn-primary').click()
    await expect(page.locator('[data-app-modal-overlay]')).toBeVisible({ timeout: 10_000 })
    await page.locator('#owner-reserve-guest-name, #owner-guest-name').first().fill('تست')
    await page.locator('#owner-reserve-guest-mobile, #owner-guest-mobile').first().fill('09121234567')
    await page.locator('.canva-sheet-submit').filter({ hasText: /ثبت رزرو/ }).click()
    await expect(page.locator('.canva-desk-pay-panel').getByRole('heading', { name: 'تایید رزرو میز' })).toBeVisible({ timeout: 10_000 })

    const overlay = page.locator('[data-app-modal-overlay]')
    const heading = page.locator('.canva-desk-pay-panel').getByRole('heading', { name: 'تایید رزرو میز' })
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '280px')
      document.documentElement.style.setProperty('--app-vv-height', '420px')
    })
    await page.locator('#owner-desk-percent').click()
    await page.waitForTimeout(200)
    const metrics = await page.evaluate(() => {
      const overlayEl = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
      return {
        overlayScrollTop: overlayEl?.scrollTop ?? 0,
        keyboardFlag: document.documentElement.getAttribute('data-app-keyboard'),
      }
    })
    expect(metrics.overlayScrollTop).toBeLessThan(8)
    await expect(heading).toBeVisible()
    const box = await heading.boundingBox()
    expect(box).toBeTruthy()
    if (box) expect(box.y).toBeGreaterThan(-4)
  })
})
