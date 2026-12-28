import { expect, test } from '@playwright/test'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'

const MANAGER_EMAIL = 'manager@inbox.local'
const LAST_ROLE_COOKIE = 'inbox_last_role'

function cookieBaseUrl(baseURL?: string) {
  return (baseURL || 'http://127.0.0.1:3000').replace(/\/$/, '')
}

async function loginClubManager(page: import('@playwright/test').Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: MANAGER_EMAIL, password: 'demo1234' },
  })
  expect(res.ok(), `manager login ${res.status()}`).toBeTruthy()
}

async function setClubAdminActiveRole(context: import('@playwright/test').BrowserContext, baseURL?: string) {
  await context.addCookies([{
    name: LAST_ROLE_COOKIE,
    value: 'CLUB_ADMIN',
    url: cookieBaseUrl(baseURL),
  }])
}

async function assertOwnerDeskTappable(page: import('@playwright/test').Page) {
  await expect.poll(async () => page.locator('[data-app-modal-overlay]').count(), {
    timeout: 20_000,
  }).toBe(0)
  await expect.poll(async () => page.locator('[data-account-drawer-overlay]').count(), {
    timeout: 10_000,
  }).toBe(0)
  const blocked = await page.evaluate(() => {
    const x = Math.floor(window.innerWidth / 2)
    const y = Math.floor(window.innerHeight / 2)
    const el = document.elementFromPoint(x, y)
    if (!el) return true
    return Boolean(el.closest('[data-app-modal-overlay], [data-account-drawer-overlay]'))
  })
  expect(blocked, 'center tap must not hit modal or drawer overlay').toBe(false)
  const scrollLock = await page.evaluate(() => ({
    htmlLock: document.documentElement.hasAttribute('data-app-modal-scroll-lock'),
    bodyFixed: document.body.style.position === 'fixed',
  }))
  expect(scrollLock.htmlLock).toBe(false)
  expect(scrollLock.bodyFixed).toBe(false)
}

test.describe('IB-118 — owner panel tap guard (Behnaz)', () => {
  test('manager calendar stays tappable after panel load', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000)
    await loginClubManager(page)
    await setClubAdminActiveRole(context, baseURL)
    await page.goto('/owner/calendar', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    await waitForOwnerAuthHydrated(page)
    await page.waitForTimeout(4_000)
    await assertOwnerDeskTappable(page)
    const dateBtn = page.getByRole('button', { name: /انتخاب تاریخ/ })
    await expect(dateBtn).toBeVisible({ timeout: 30_000 })
    await dateBtn.click()
    await expect(page.locator('[data-app-modal-overlay]')).toHaveCount(1)
    await page.getByRole('button', { name: 'بستن' }).click()
    await expect(page.locator('[data-app-modal-overlay]')).toHaveCount(0, { timeout: 10_000 })
    await assertOwnerDeskTappable(page)
  })

  test('direct owner desk entry after role cookie stays tappable', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000)
    await loginClubManager(page)
    await setClubAdminActiveRole(context, baseURL)
    await page.goto('/owner', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    await page.waitForURL(/\/owner\/calendar/, { timeout: 45_000 })
    await waitForOwnerAuthHydrated(page)
    await assertOwnerDeskTappable(page)
    await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 45_000 })
  })
})