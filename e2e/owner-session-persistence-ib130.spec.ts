import { expect, test } from '@playwright/test'
import {
  gotoOwnerCalendarPage,
  loginOwnerPassword,
  waitForOwnerAuthHydrated,
} from './helpers/owner-panel.ts'

test.describe('owner session persistence (IB-130)', () => {
  test('reload and new tab keep owner calendar after API login', async ({ page, context }) => {
    await loginOwnerPassword(page)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForURL(/\/owner\/calendar/, { timeout: 25_000 })
    await waitForOwnerAuthHydrated(page)
    await expect(page).toHaveURL(/\/owner\/calendar/)
    await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 25_000 })

    const second = await context.newPage()
    await second.goto('/owner/calendar', { waitUntil: 'domcontentloaded' })
    await waitForOwnerAuthHydrated(second)
    await expect(second).toHaveURL(/\/owner\/calendar/)
    await expect(second.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 25_000 })
    await second.close()
  })

  test('transient 502 on an owner API does not redirect to login', async ({ page }) => {
    await loginOwnerPassword(page)
    let failOnce = true
    await page.route('**/api/owner/sms-status', async (route) => {
      if (failOnce) {
        failOnce = false
        await route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":true}' })
        return
      }
      await route.continue()
    })
    await gotoOwnerCalendarPage(page)
    await page.waitForTimeout(800)
    await expect(page).toHaveURL(/\/owner\/calendar/)
    await expect(page).not.toHaveURL(/\/login/)
  })

  test('stray 401 while /api/auth/me still valid does not kick owner to login', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.route('**/api/owner/sms-status', async (route) => {
      await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' })
    })
    await page.goto('/owner/support', { waitUntil: 'domcontentloaded' })
    await waitForOwnerAuthHydrated(page)
    await page.waitForTimeout(600)
    await expect(page).not.toHaveURL(/\/login/)
    await expect(page.locator('main')).toBeVisible()
  })
})