import { expect, test } from '@playwright/test'
import { unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { E2E_ATHLETE_PHONE, loginAthleteViaApi } from './helpers/phone-otp.ts'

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

async function loginAthlete(page: import('@playwright/test').Page) {
  await loginAthleteViaApi(page)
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

  test(`IB-118 owner opening own club redirects (${vp.name})`, async ({ page, browserName, context }) => {
    test.skip(browserName !== 'chromium', 'chromium only')
    test.setTimeout(120_000)
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await loginOwner(page)
    await context.addCookies([
      {
        name: LAST_ROLE_COOKIE,
        value: 'CLUB_ADMIN',
        url: 'http://127.0.0.1:3000',
      },
    ])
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
}