import { expect, test } from '@playwright/test'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'

const ERROR_TITLE = 'خطایی رخ داد'
const LAST_ROLE_COOKIE = 'inbox_last_role'

function cookieBaseUrl(baseURL?: string) {
  return (baseURL || 'http://127.0.0.1:3000').replace(/\/$/, '')
}

async function setClubAdminActiveRole(context: import('@playwright/test').BrowserContext, baseURL?: string) {
  await context.addCookies([{
    name: LAST_ROLE_COOKIE,
    value: 'CLUB_ADMIN',
    url: cookieBaseUrl(baseURL),
  }])
}

async function loginClubManager(page: import('@playwright/test').Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'manager@inbox.local', password: 'demo1234' },
  })
  expect(res.ok(), `manager login ${res.status()}`).toBeTruthy()
}

async function assertPageTappable(page: import('@playwright/test').Page) {
  await expect(page.locator('[data-app-modal-overlay]')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: ERROR_TITLE })).toHaveCount(0)
  const blocked = await page.evaluate(() => {
    const x = Math.floor(window.innerWidth / 2)
    const y = Math.floor(window.innerHeight / 2)
    const el = document.elementFromPoint(x, y)
    if (!el) return true
    return Boolean(el.closest('[data-app-modal-overlay]'))
  })
  expect(blocked, 'center tap must not hit a modal overlay').toBe(false)
}

/** Simulate iOS auth welcome dismissed while body scroll lock stayed pinned. */
async function injectOrphanModalScrollLock(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    document.body.style.position = 'fixed'
    document.body.style.top = '-80px'
    document.body.style.left = '0'
    document.body.style.right = '0'
    document.body.style.width = '100%'
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    document.documentElement.setAttribute('data-app-modal-scroll-lock', '')
  })
}

test.describe('IB-118 — dead taps after auth welcome / modal lock', () => {
  test('owner calendar clears orphan scroll lock and stays tappable', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000)
    await loginClubManager(page)
    await setClubAdminActiveRole(context, baseURL)
    await injectOrphanModalScrollLock(page)
    await page.goto('/owner/calendar', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    await waitForOwnerAuthHydrated(page)
    const scrollLock = await page.evaluate(() => ({
      htmlLock: document.documentElement.hasAttribute('data-app-modal-scroll-lock'),
      bodyFixed: document.body.style.position === 'fixed',
    }))
    expect(scrollLock.htmlLock).toBe(false)
    expect(scrollLock.bodyFixed).toBe(false)
    await assertPageTappable(page)
    const dateBtn = page.getByRole('button', { name: /انتخاب تاریخ/ })
    await expect(dateBtn).toBeVisible({ timeout: 30_000 })
    await dateBtn.click()
    await expect(page.locator('#login-phone, [data-app-modal-overlay] .venus-modal-panel')).toBeTruthy()
  })

  test('logged-in manager can tap owner calendar after visiting club detail', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000)
    await loginClubManager(page)
    await setClubAdminActiveRole(context, baseURL)
    await page.goto('/clubs/padel-zone-tehran', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    await page.waitForURL(/\/owner/, { timeout: 30_000 })
    await assertPageTappable(page)
    await page.goto('/owner/calendar', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    await waitForOwnerAuthHydrated(page)
    await assertPageTappable(page)
  })
})