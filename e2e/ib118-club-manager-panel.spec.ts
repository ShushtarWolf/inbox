import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'
import {
  UNLISTED_ONLY_COACH_EMAIL,
  withUnlistedOnlyOwnerMembership,
} from './helpers/unlisted-owner-club-fixture.ts'

const ERROR_TITLE = 'خطایی رخ داد'
const LAST_ROLE_COOKIE = 'inbox_last_role'
const MANAGER_EMAIL = 'manager@inbox.local'

/** Club desk routes a manager uses day-to-day (Behnaz / «پنل باشگاه»). */
const CLUB_PANEL_ROUTES = [
  { path: '/owner/calendar', expectOnOwner: true, shell: 'calendar' as const },
  { path: '/owner/settings', expectOnOwner: true, shell: 'settings' as const },
  { path: '/owner/bookings', expectOnOwner: true, shell: 'bookings' as const },
  { path: '/owner/finance', expectOnOwner: true, shell: 'finance' as const },
  { path: '/owner/chats', expectOnOwner: true, shell: 'generic' as const },
] as const

async function loginClubManager(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: MANAGER_EMAIL, password: 'demo1234' },
  })
  expect(res.ok(), `manager login ${res.status()}`).toBeTruthy()
}

async function setClubAdminActiveRole(context: BrowserContext, baseURL: string) {
  const url = baseURL.replace(/\/$/, '') || 'http://127.0.0.1:3000'
  await context.addCookies([
    {
      name: LAST_ROLE_COOKIE,
      value: 'CLUB_ADMIN',
      url,
    },
  ])
}

function collectClientErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  return errors
}

function hardClientErrors(errors: string[]) {
  return errors.filter((msg) => !/Failed to fetch dynamically imported module/i.test(msg))
}

async function assertNoNuxtErrorPage(page: Page) {
  await expect(page.getByRole('heading', { name: ERROR_TITLE })).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(ERROR_TITLE)
}

async function assertOwnerCalendarShell(page: Page) {
  await expect(page).toHaveURL(/\/owner\/calendar/)
  const calendarChrome = page
    .getByRole('heading', { name: 'تقویم', level: 1 })
    .or(page.locator('.owner-cal-welcome'))
    .or(page.getByText('وضعیت همه‌ی زمین‌ها', { exact: true }))
    .first()
  await expect(calendarChrome).toBeVisible({ timeout: 30_000 })
}

async function assertRouteShell(page: Page, shell: (typeof CLUB_PANEL_ROUTES)[number]['shell']) {
  if (shell === 'calendar') {
    await assertOwnerCalendarShell(page)
    return
  }
  if (shell === 'settings') {
    await expect(page.getByRole('heading', { name: 'تنظیمات', level: 1 }).first()).toBeVisible({ timeout: 30_000 })
    return
  }
  if (shell === 'bookings') {
    await expect(page.getByRole('heading', { name: 'تاریخچه رزروها', level: 1 }).first()).toBeVisible({ timeout: 30_000 })
    return
  }
  if (shell === 'finance') {
    await expect(page.getByRole('heading', { name: 'امور مالی', level: 1 }).first()).toBeVisible({ timeout: 30_000 })
    return
  }
  if (shell === 'generic') {
    await expect(page.getByRole('heading', { name: 'پیام‌ها', level: 1 })).toBeVisible({ timeout: 30_000 })
    return
  }
}

test.describe('IB-118 — club manager panel (listed desk access)', () => {
  test('manager can open calendar, settings, bookings, finance, chats without error page', async ({
    page,
    context,
    baseURL,
  }) => {
    test.setTimeout(240_000)
    const clientErrors = collectClientErrors(page)
    await loginClubManager(page)
    await setClubAdminActiveRole(context, baseURL!)
    for (const route of CLUB_PANEL_ROUTES) {
      await page.goto(route.path, { waitUntil: 'domcontentloaded', timeout: 90_000 })
      await waitForOwnerAuthHydrated(page)
      await assertNoNuxtErrorPage(page)
      if (route.expectOnOwner) {
        await expect(page).toHaveURL(new RegExp(route.path.replace('/', '\\/')))
      }
      await assertRouteShell(page, route.shell)
    }
    const fatal = hardClientErrors(clientErrors)
    expect(fatal, `client errors: ${fatal.join(' | ')}`).toEqual([])
  })

  test('manager home featured club → owner desk → calendar (panel path Behnaz was told)', async ({
    page,
    context,
    baseURL,
  }) => {
    test.setTimeout(240_000)
    const clientErrors = collectClientErrors(page)
    await loginClubManager(page)
    await setClubAdminActiveRole(context, baseURL!)
    await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    const card = page.locator('.home-m3-club').first()
    await expect(card).toBeVisible({ timeout: 20_000 })
    await card.click()
    await page.waitForURL(/\/owner/, { timeout: 30_000 })
    await assertNoNuxtErrorPage(page)
    await page.goto('/owner/calendar', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    await waitForOwnerAuthHydrated(page)
    await assertNoNuxtErrorPage(page)
    await assertOwnerCalendarShell(page)
    const fatal = hardClientErrors(clientErrors)
    expect(fatal, `client errors: ${fatal.join(' | ')}`).toEqual([])
  })
})

test.describe('IB-118 — Behnaz-class session (staff only on admin-unlisted club)', () => {
  test('unlisted-only club manager must not see Nuxt error page on owner URLs', async ({ page, context, baseURL }) => {
    test.setTimeout(240_000)
    await withUnlistedOnlyOwnerMembership(async () => {
      const clientErrors = collectClientErrors(page)
      const login = await page.request.post('/api/auth/login', {
        data: { email: UNLISTED_ONLY_COACH_EMAIL, password: 'demo1234' },
      })
      expect(login.ok()).toBeTruthy()
      await setClubAdminActiveRole(context, baseURL!)
      for (const path of ['/owner/calendar', '/owner/settings', '/owner/bookings']) {
        await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 90_000 })
        await assertNoNuxtErrorPage(page)
        await page.waitForURL(/\/(coach|athlete|clubs)(\/|$)/, { timeout: 25_000 })
        expect(page.url()).not.toMatch(/\/owner\//)
      }
      const fatal = hardClientErrors(clientErrors)
      expect(fatal, `client errors: ${fatal.join(' | ')}`).toEqual([])
    })
  })
})