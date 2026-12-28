import { test, expect } from '@playwright/test'
import { isOwnerPanelDesktopProject, loginOwnerPassword } from './helpers/owner-panel.ts'

/**
 * Owner desk checkout (pay confirm) — cash / pay-link CTAs must fire API reserve.
 * IB-81: modal focus must not scroll the overlay when the keyboard is open (phone).
 */
test.describe('owner desk pay confirm', () => {
  test.beforeEach(async ({ page }) => {
    await loginOwnerPassword(page)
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

  test('walk-in phone focus does not scroll the modal overlay (IB-81)', async ({ page }) => {
    test.skip(isOwnerPanelDesktopProject(), 'keyboard-open overlay guard targets phone sheets')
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
      const panel = document.querySelector('.canva-owner-slot-modal .venus-modal-panel-body, .canva-owner-slot-modal .venus-modal-panel') as HTMLElement | null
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
      const mobileEl = document.getElementById('owner-reserve-guest-mobile')
      const submit = [...document.querySelectorAll('button')].find((btn) => (btn.textContent || '').includes('ثبت رزرو'))
      const mobileRect = mobileEl?.getBoundingClientRect()
      const submitRect = submit?.getBoundingClientRect()
      return {
        overlayScrollTop: overlayEl?.scrollTop ?? 0,
        mobileTop: mobileRect?.top ?? 0,
        mobileBottom: mobileRect?.bottom ?? 0,
        submitTop: submitRect?.top ?? 0,
        submitBottom: submitRect?.bottom ?? 0,
        viewportHeight: window.innerHeight,
      }
    })
    expect(metrics.overlayScrollTop).toBeLessThan(8)
    await expect(mobile).toBeVisible()
    expect(metrics.mobileTop).toBeGreaterThan(8)
    // Redesign chrome places the phone field lower than the old 480px layout
    // bound. The focused field must still sit fully above the pinned reserve
    // CTA, and that CTA must stay inside the viewport.
    expect(metrics.mobileBottom).toBeLessThanOrEqual(metrics.submitTop)
    expect(metrics.submitBottom).toBeLessThanOrEqual(metrics.viewportHeight + 1)
  })

  test('desk percent focus does not scroll the modal overlay (IB-81)', async ({ page }) => {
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