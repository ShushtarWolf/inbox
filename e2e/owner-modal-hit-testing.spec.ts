import { test, expect } from '@playwright/test'
import {
  gotoOwnerFinance,
  loginOwnerPassword,
  openOwnerAccountDrawer,
  openOwnerMoreSheet,
} from './helpers/owner-panel.ts'

/**
 * Owner modal / drawer hit-testing (extracted from ios-safari-taps).
 * Runs on owner-panel-phone (WebKit) and owner-panel-desktop (Chromium).
 */
test.describe('owner modal hit-testing', () => {
  test('owner account drawer close restores calendar taps', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.goto('/owner/calendar')
    await openOwnerAccountDrawer(page)

    await page.locator('[data-account-drawer-overlay]').getByRole('button', { name: 'بستن' }).click()
    await expect(page.locator('[data-account-drawer-overlay]')).toHaveCount(0, { timeout: 10_000 })
    await page.waitForTimeout(250)

    await page.locator('.canva-cal-date-nav-label').click()
    await expect(page.locator('[data-app-modal-overlay]')).toBeVisible({ timeout: 10_000 })
  })

  test('owner account drawer club row does not spuriously dismiss', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.goto('/owner/calendar')
    await openOwnerAccountDrawer(page)
    const overlay = page.locator('[data-account-drawer-overlay]')
    await page.waitForTimeout(450)

    const clubRow = page.locator('[data-account-drawer-club]')
    await expect(clubRow).toBeVisible({ timeout: 5_000 })
    const clubSettingsLink = page.locator('[data-account-drawer-club].canva-account-drawer-club-link')
    if (await clubSettingsLink.count()) {
      await clubSettingsLink.click()
      await page.waitForURL(/\/owner\/settings/, { timeout: 15_000 })
      await expect(overlay).toHaveCount(0, { timeout: 10_000 })
      return
    }
    await clubRow.click()
    await expect(overlay).toBeVisible({ timeout: 5_000 })
    await overlay.getByRole('link', { name: 'تنظیمات' }).click()
    await page.waitForURL(/\/owner\/settings/, { timeout: 15_000 })
  })

  test('owner account drawer logout clears session (IB-59)', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.goto('/owner/calendar')
    await openOwnerAccountDrawer(page)
    await page.waitForTimeout(450)

    await page.getByRole('button', { name: 'خروج از حساب' }).click()
    await page.waitForURL((url) => url.pathname === '/' || url.pathname === '/fa' || url.pathname === '/fa/', {
      timeout: 15_000,
    })

    const me = await page.request.get('/api/auth/me')
    expect(me.ok()).toBeTruthy()
    const body = (await me.json()) as { user: unknown }
    expect(body.user).toBeNull()
  })

  test('owner more sheet close restores navigation taps', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.goto('/owner/calendar')
    await openOwnerMoreSheet(page)
    await expect(page.locator('[data-app-modal-overlay]')).toBeVisible({ timeout: 10_000 })

    await page.getByRole('button', { name: 'بستن' }).click()
    await expect(page.locator('[data-app-modal-overlay]')).toHaveCount(0, { timeout: 10_000 })
    await page.waitForTimeout(250)

    await gotoOwnerFinance(page)
  })

  test('owner packages create sheet close restores page CTA', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.goto('/owner/packages')
    const addBtn = page.getByRole('button', { name: '+ پکیج' })
    if (!(await addBtn.isVisible().catch(() => false))) {
      test.skip()
      return
    }
    const sheet = page.locator('[data-app-modal-overlay] .canva-sheet-dialog')
    await expect(async () => {
      await addBtn.click()
      await expect(sheet).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 15_000 })

    await page.getByRole('button', { name: 'بستن' }).click()
    await expect(page.locator('[data-app-modal-overlay]')).toHaveCount(0, { timeout: 10_000 })
    await page.waitForTimeout(250)

    await expect(addBtn).toBeEnabled()
    await expect(async () => {
      await addBtn.click()
      await expect(sheet).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 15_000 })
  })
})