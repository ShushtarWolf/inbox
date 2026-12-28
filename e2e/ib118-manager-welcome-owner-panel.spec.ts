import { expect, test } from '@playwright/test'
import {
  assertOwnerDeskInteractive,
  loginManagerPasswordThroughWelcome,
} from './helpers/manager-auth-welcome.ts'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'

const LAST_ROLE_COOKIE = 'inbox_last_role'

function cookieBaseUrl(baseURL?: string) {
  return (baseURL || 'http://127.0.0.1:3000').replace(/\/$/, '')
}

test.describe('IB-118 — manager welcome then owner desk (WebKit-class)', () => {
  test('welcome sheet closes when opening owner panel; calendar stays tappable', async ({
    page,
    context,
    baseURL,
  }) => {
    test.setTimeout(240_000)
    await context.addCookies([{
      name: LAST_ROLE_COOKIE,
      value: 'CLUB_ADMIN',
      url: cookieBaseUrl(baseURL),
    }])

    await loginManagerPasswordThroughWelcome(page)
    // Enter پنل مدیریت without dismissing welcome on home first.
    await page.goto('/owner/calendar', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    await page.waitForURL(/\/owner\/calendar/, { timeout: 45_000 })
    await waitForOwnerAuthHydrated(page)
    await assertOwnerDeskInteractive(page)

    const dateBtn = page.getByRole('button', { name: /انتخاب تاریخ/ })
    await expect(dateBtn).toBeVisible({ timeout: 35_000 })
    await dateBtn.click()
    await expect(page.locator('[data-app-modal-overlay]')).toHaveCount(1)
    await page.getByRole('button', { name: 'بستن' }).click()
    await expect.poll(async () => page.locator('[data-app-modal-overlay]').count()).toBe(0)
    await assertOwnerDeskInteractive(page)
  })
})