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
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '280px')
      document.documentElement.style.setProperty('--app-vv-height', '420px')
    })
    const mobile = page.locator('#owner-reserve-guest-mobile')
    await mobile.click()
    await page.waitForTimeout(200)
    // AppModal syncVisualViewport resets --app-vv-height on focus (Chromium keeps full
    // layout viewport). Re-apply the keyboard simulation after focus like iOS would publish.
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '280px')
      document.documentElement.style.setProperty('--app-vv-height', '420px')
    })
    await page.waitForTimeout(400)
    const metrics = await page.evaluate(() => {
      // AppModal re-syncs visualViewport on a 320ms focus timer — pin vars again before measuring.
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '280px')
      document.documentElement.style.setProperty('--app-vv-height', '420px')
      const overlayEl = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
      const mobileEl = document.getElementById('owner-reserve-guest-mobile')
      const submit = [...document.querySelectorAll('button')].find((btn) => (btn.textContent || '').includes('ثبت رزرو'))
      const mobileRect = mobileEl?.getBoundingClientRect()
      const submitRect = submit?.getBoundingClientRect()
      const vvHeight = Number.parseFloat(
        document.documentElement.style.getPropertyValue('--app-vv-height')
        || getComputedStyle(document.documentElement).getPropertyValue('--app-vv-height')
        || String(window.innerHeight),
      ) || window.innerHeight
      const dialog = document.querySelector('.canva-owner-slot-modal') as HTMLElement | null
      const dialogRect = dialog?.getBoundingClientRect()
      const body = document.querySelector('.canva-owner-slot-modal .venus-modal-panel-body') as HTMLElement | null
      return {
        overlayScrollTop: overlayEl?.scrollTop ?? 0,
        mobileTop: mobileRect?.top ?? 0,
        mobileBottom: mobileRect?.bottom ?? 0,
        submitTop: submitRect?.top ?? 0,
        submitBottom: submitRect?.bottom ?? 0,
        dialogBottom: dialogRect?.bottom ?? 0,
        vvHeight,
      }
    })
    expect(metrics.overlayScrollTop).toBeLessThan(8)
    await expect(mobile).toBeVisible()
    expect(metrics.mobileTop).toBeGreaterThan(8)
    // Pinned reserve CTA stays inside the shrunken dialog; focused phone field stays in the dialog band.
    expect(metrics.submitBottom).toBeLessThanOrEqual(metrics.dialogBottom + 2)
    expect(metrics.dialogBottom).toBeLessThanOrEqual(metrics.vvHeight + 8)
    expect(metrics.mobileTop).toBeGreaterThanOrEqual(8)
    expect(metrics.mobileBottom).toBeLessThanOrEqual(metrics.dialogBottom + 2)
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