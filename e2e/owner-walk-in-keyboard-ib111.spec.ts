import { test, expect } from '@playwright/test'
import { isOwnerPanelDesktopProject, loginOwnerPassword } from './helpers/owner-panel.ts'

async function openWalkInReserveSheet(page: import('@playwright/test').Page) {
  await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 20_000 })
  const freeCell = page.locator(
    'button.canva-cal-grid-cell.slot-free, button.canva-cal-grid-cell.slot-past',
  ).first()
  await freeCell.click()
  await expect(page.locator('.canva-selection-bar')).toBeVisible({ timeout: 10_000 })
  await page.locator('.canva-selection-bar-btn-primary').click()
  await expect(page.locator('#owner-reserve-guest-name')).toBeVisible({ timeout: 10_000 })
}

test.describe('owner walk-in reserve IB-111', () => {
  test.beforeEach(async ({ page }) => {
    await loginOwnerPassword(page)
  })

  test('phone: keyboard-open sheet hugs top and keeps guest name visible', async ({ page }) => {
    test.setTimeout(60_000)
    test.skip(isOwnerPanelDesktopProject(), 'iOS keyboard layout is phone-only')
    await page.setViewportSize({ width: 390, height: 844 })
    await openWalkInReserveSheet(page)

    await page.evaluate(() => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '320px')
      document.documentElement.style.setProperty('--app-vv-height', '380px')
    })

    const guestName = page.locator('#owner-reserve-guest-name')
    await guestName.click()
    await page.waitForTimeout(200)

    const metrics = await page.evaluate(() => {
      const dialog = document.querySelector('.canva-owner-slot-modal') as HTMLElement | null
      const overlay = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
      const field = document.getElementById('owner-reserve-guest-name')
      const dialogRect = dialog?.getBoundingClientRect()
      const fieldRect = field?.getBoundingClientRect()
      return {
        overlayScrollTop: overlay?.scrollTop ?? 0,
        dialogTop: dialogRect?.top ?? 999,
        fieldTop: fieldRect?.top ?? 999,
        fieldBottom: fieldRect?.bottom ?? 0,
        vvHeight: Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--app-vv-height') || '0',
        ),
      }
    })

    expect(metrics.overlayScrollTop).toBeLessThan(8)
    expect(metrics.dialogTop).toBeLessThan(72)
    expect(metrics.fieldTop).toBeGreaterThan(8)
    expect(metrics.fieldBottom).toBeLessThan(metrics.vvHeight - 24)
    await expect(guestName).toBeVisible()
  })

  test('desktop: walk-in modal opens with guest fields usable', async ({ page }) => {
    test.skip(!isOwnerPanelDesktopProject(), 'desktop layout regression')
    await page.setViewportSize({ width: 1366, height: 768 })
    await openWalkInReserveSheet(page)
    const dialog = page.locator('.canva-owner-slot-modal')
    await expect(dialog).toBeVisible()
    const box = await dialog.boundingBox()
    expect(box).not.toBeNull()
    if (box) {
      expect(box.y + box.height).toBeLessThanOrEqual(768 + 2)
      expect(box.y).toBeGreaterThan(0)
    }
    await page.locator('#owner-reserve-guest-name').fill('تست')
    await expect(page.locator('#owner-reserve-guest-name')).toHaveValue('تست')
  })

  test('guest autocomplete returns one row per same-name guest (deduped phone)', async ({ page }) => {
    await openWalkInReserveSheet(page)
    await page.route('**/api/owner/guests/search*', async (route) => {
      const url = new URL(route.request().url())
      if (url.searchParams.get('field') !== 'name') {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          guests: [
            {
              name: 'اندیشه پرتوی',
              guestName: 'اندیشه',
              guestFamily: 'پرتوی',
              mobile: '',
              source: 'booking',
            },
            {
              name: 'اندیشه پرتوی',
              guestName: 'اندیشه',
              guestFamily: 'پرتوی',
              mobile: '09125140740',
              source: 'contact',
            },
          ],
        }),
      })
    })
    await page.locator('#owner-reserve-guest-name').fill('اند')
    await expect(
      page.locator('#owner-reserve-guest-suggestions-name [role="option"]'),
    ).toHaveCount(1, { timeout: 10_000 })
    await expect(
      page.locator('#owner-reserve-guest-suggestions-name [role="option"]').first(),
    ).toContainText('اندیشه پرتوی')
    await expect(
      page.locator('#owner-reserve-guest-suggestions-name [role="option"]').first().locator('bdi'),
    ).toContainText(/۰۹۱۲|0912/)
  })
})