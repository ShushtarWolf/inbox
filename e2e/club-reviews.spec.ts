import { test, expect, type Page } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

const MOBILE = { width: 390, height: 844 }
const DESKTOP = { width: 1366, height: 768 }

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
}

for (const viewport of [MOBILE, DESKTOP] as const) {
  test.describe(`club reviews @ ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport })

    test('club page shows reviews section and summary', async ({ page }) => {
      await page.goto('/clubs/padel-zone-tehran', { waitUntil: 'networkidle' })
      await expect(page.getByText('نظر ورزشکاران').first()).toBeVisible({ timeout: 30_000 })
      await expect(page.locator('.canva-club-detail-reviews').first()).toBeVisible({ timeout: 15_000 })
    })

    test('athlete sees review prompt on past booking when eligible', async ({ page }) => {
      await loginAthleteViaApi(page)
      await page.goto('/athlete/bookings', { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: 'گذشته' }).click()
      const reviewBtn = page.getByRole('button', { name: 'امتیاز به این باشگاه' }).first()
      await expect(reviewBtn).toBeVisible({ timeout: 30_000 })
    })
  })
}

test.describe('owner reviews panel (desktop)', () => {
  test.use({ viewport: DESKTOP })

  test('owner reviews panel loads', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.goto('/owner/reviews', { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { name: 'نظر ورزشکاران' })).toBeVisible({ timeout: 20_000 })
  })
})