import { expect, test } from '@playwright/test'
import { unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { E2E_ATHLETE_PHONE, loginAthleteViaApi } from './helpers/phone-otp.ts'
import {
  HIDDEN_FIXTURE_SLUG,
  OWNER_DUAL_EMAIL,
  withListedAndHiddenOwnerMembership,
} from './helpers/unlisted-owner-club-fixture.ts'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'

function clearAthleteOtpRateLimitCache() {
  const base = join(process.cwd(), '.nuxt/cache/rate/auth')
  for (const file of [
    `otp-send-phone/${E2E_ATHLETE_PHONE}`,
    `otp-verify-phone/${E2E_ATHLETE_PHONE}`,
  ]) {
    try {
      unlinkSync(join(base, file))
    } catch {
      // absent is fine
    }
  }
}

const ERROR_TITLE = 'خطایی رخ داد'
const LOCAL_CLUB = 'padel-zone-tehran'
const LAST_ROLE_COOKIE = 'inbox_last_role'

async function loginOwner(page: import('@playwright/test').Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok(), `owner login ${res.status()}`).toBeTruthy()
}

async function loginClubManager(page: import('@playwright/test').Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'manager@inbox.local', password: 'demo1234' },
  })
  expect(res.ok(), `manager login ${res.status()}`).toBeTruthy()
}

function cookieBaseUrl(baseURL?: string) {
  return (baseURL || 'http://127.0.0.1:3000').replace(/\/$/, '')
}

async function setClubAdminActiveRole(
  context: import('@playwright/test').BrowserContext,
  baseURL?: string,
) {
  await context.addCookies([
    {
      name: LAST_ROLE_COOKIE,
      value: 'CLUB_ADMIN',
      url: cookieBaseUrl(baseURL),
    },
  ])
}

async function loginAthlete(page: import('@playwright/test').Page) {
  await loginAthleteViaApi(page)
}

async function assertOwnerCalendarShell(page: import('@playwright/test').Page) {
  await expect(page).toHaveURL(/\/owner\/calendar/)
  const calendarChrome = page
    .getByRole('heading', { name: 'تقویم', level: 1 })
    .or(page.locator('.owner-cal-welcome'))
    .or(page.getByText('وضعیت همه‌ی زمین‌ها', { exact: true }))
    .first()
  await expect(calendarChrome).toBeVisible({ timeout: 30_000 })
}

async function assertNoErrorBoundary(page: import('@playwright/test').Page, label: string) {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await expect(page.getByRole('heading', { name: ERROR_TITLE }), label).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(ERROR_TITLE)
  const hardErrors = errors.filter((msg) => !/Failed to fetch dynamically imported module/i.test(msg))
  if (hardErrors.length) {
    throw new Error(`${label} client errors: ${hardErrors.join(' | ')}`)
  }
}

async function openClub(page: import('@playwright/test').Page, slug: string) {
  const res = await page.goto(`/clubs/${slug}`, { waitUntil: 'domcontentloaded', timeout: 90_000 })
  expect(res?.status()).toBeLessThan(400)
  await page.waitForSelector('.canva-club-detail-name', { timeout: 45_000 })
}

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const

for (const vp of viewports) {
  test(`IB-118 club page anonymous (${vp.name})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'chromium only')
    test.setTimeout(120_000)
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await openClub(page, LOCAL_CLUB)
    await assertNoErrorBoundary(page, `anonymous ${vp.name}`)
  })

  test(`IB-118 club page athlete (${vp.name})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'chromium only')
    test.setTimeout(120_000)
    clearAthleteOtpRateLimitCache()
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await loginAthlete(page)
    await openClub(page, LOCAL_CLUB)
    await assertNoErrorBoundary(page, `athlete ${vp.name}`)
  })

  test(`IB-118 owner desk calendar and settings (${vp.name})`, async ({ page, browserName, context, baseURL }) => {
    test.skip(browserName !== 'chromium', 'chromium only')
    test.setTimeout(180_000)
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await loginOwner(page)
    await setClubAdminActiveRole(context, baseURL)
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.goto('/owner/calendar', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    await waitForOwnerAuthHydrated(page)
    await expect(page.getByRole('heading', { name: ERROR_TITLE })).toHaveCount(0)
    await assertOwnerCalendarShell(page)
    await page.goto('/owner/settings', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    await waitForOwnerAuthHydrated(page)
    await expect(page.getByRole('heading', { name: ERROR_TITLE })).toHaveCount(0)
    const hardErrors = errors.filter((msg) => !/Failed to fetch dynamically imported module/i.test(msg))
    if (hardErrors.length) {
      throw new Error(`owner desk entry ${vp.name}: ${hardErrors.join(' | ')}`)
    }
  })

  test(`IB-118 owner opening own club redirects (${vp.name})`, async ({ page, browserName, context, baseURL }) => {
    test.skip(browserName !== 'chromium', 'chromium only')
    test.setTimeout(120_000)
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await loginOwner(page)
    await setClubAdminActiveRole(context, baseURL)
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.goto(`/clubs/${LOCAL_CLUB}`, { waitUntil: 'domcontentloaded', timeout: 90_000 })
    await expect(page.getByRole('heading', { name: ERROR_TITLE })).toHaveCount(0)
    await page.waitForURL(/\/owner/, { timeout: 30_000 })
    if (errors.length) {
      throw new Error(`owner redirect ${vp.name}: ${errors.join(' | ')}`)
    }
  })

  test(`IB-118 clubs list and home entry (${vp.name})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'chromium only')
    test.setTimeout(120_000)
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.goto('/clubs', { waitUntil: 'domcontentloaded' })
    await assertNoErrorBoundary(page, `clubs list ${vp.name}`)
    const card = page.locator(`a[href*="/clubs/${LOCAL_CLUB}"]`).first()
    await expect(card).toBeVisible({ timeout: 15_000 })
    await card.click()
    await page.waitForURL(new RegExp(`/clubs/${LOCAL_CLUB}`))
    await assertNoErrorBoundary(page, `clubs list → detail ${vp.name}`)
  })

  test(`IB-118 manager home featured own club (${vp.name})`, async ({ page, browserName, context, baseURL }) => {
    test.skip(browserName !== 'chromium', 'chromium only')
    test.setTimeout(120_000)
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await loginClubManager(page)
    await setClubAdminActiveRole(context, baseURL)
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    const card = page.locator('.home-m3-club').first()
    await expect(card).toBeVisible({ timeout: 20_000 })
    await card.click()
    await page.waitForURL(/\/owner/, { timeout: 30_000 })
    await expect(page.getByRole('heading', { name: ERROR_TITLE })).toHaveCount(0)
    const hardErrors = errors.filter((msg) => !/Failed to fetch dynamically imported module/i.test(msg))
    if (hardErrors.length) {
      throw new Error(`manager home → own club ${vp.name}: ${hardErrors.join(' | ')}`)
    }
  })

  test(`IB-118 owner panel stale hidden cookie (${vp.name})`, async ({ page, browserName, baseURL }) => {
    test.skip(browserName !== 'chromium', 'chromium only')
    test.setTimeout(180_000)
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await withListedAndHiddenOwnerMembership(async () => {
      const login = await page.request.post('/api/auth/login', {
        data: { email: OWNER_DUAL_EMAIL, password: 'demo1234' },
      })
      expect(login.ok()).toBeTruthy()
      const clubRes = await page.request.get(`/api/clubs/${HIDDEN_FIXTURE_SLUG}`)
      expect(clubRes.ok()).toBeTruthy()
      const hiddenId = ((await clubRes.json()) as { id?: string }).id
      expect(hiddenId).toBeTruthy()
      const cookieUrl = cookieBaseUrl(baseURL)
      await page.context().addCookies([{
        name: LAST_ROLE_COOKIE,
        value: 'CLUB_ADMIN',
        url: cookieUrl,
      }, {
        name: 'owner_club_id',
        value: hiddenId!,
        url: cookieUrl,
      }])
      await page.goto('/owner/calendar', { waitUntil: 'domcontentloaded', timeout: 90_000 })
      await waitForOwnerAuthHydrated(page)
      await expect(page.getByRole('heading', { name: ERROR_TITLE })).toHaveCount(0)
      await assertOwnerCalendarShell(page)
      await page.goto('/owner/settings', { waitUntil: 'domcontentloaded' })
      await expect(page.getByRole('heading', { name: ERROR_TITLE })).toHaveCount(0)
    })
  })

  test(`IB-118 manager home featured other club (${vp.name})`, async ({ page, browserName, context, baseURL }) => {
    test.skip(browserName !== 'chromium', 'chromium only')
    test.setTimeout(120_000)
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await loginClubManager(page)
    await setClubAdminActiveRole(context, baseURL)
    await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 90_000 })
    const card = page.locator('.home-m3-club').nth(1)
    await expect(card).toBeVisible({ timeout: 20_000 })
    const href = await card.getAttribute('href')
    expect(href).toMatch(/\/clubs\//)
    await card.click()
    await page.waitForURL(/\/clubs\//, { timeout: 45_000 })
    expect(page.url()).not.toMatch(/\/owner/)
    await page.waitForSelector('.canva-club-detail-name', { timeout: 45_000 })
    await assertNoErrorBoundary(page, `manager home → other club ${vp.name}`)
  })
}