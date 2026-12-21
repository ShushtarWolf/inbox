import { test, expect, type Page } from '@playwright/test'
import { restoreDemoCoachCityInDb } from './helpers/restore-demo-coach-city.ts'

async function loginCoachPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'coach@inbox.local', password: 'demo1234' },
  })
  expect(res.ok(), `coach login failed: ${res.status()} ${await res.text()}`).toBeTruthy()
}

async function skipIfCoachProductFrozen(page: Page) {
  await page.goto('/coaches')
  await page.waitForURL(/\/(coaches|clubs)/, { timeout: 15_000 })
  if (page.url().includes('/clubs')) {
    test.skip(true, 'Coach product frozen (PILOT_NO_COACH)')
  }
}

async function pickCityFromCombobox(page: Page, inputSelector: string, query: string, pickLabel: string) {
  const input = page.locator(inputSelector)
  await input.click()
  await input.fill(query)
  const listbox = page.locator(`[id="${await input.getAttribute('aria-controls')}"]`)
  await expect(listbox).toBeVisible({ timeout: 10_000 })
  await listbox.getByRole('option', { name: pickLabel, exact: true }).click()
  await expect(input).toHaveValue(pickLabel)
}

function registerIb108Suite(label: string, viewport: { width: number; height: number }) {
  test.describe(`IB-108 coach city combobox — ${label}`, () => {
    test.use({ viewport })

    test.afterEach(async () => {
      restoreDemoCoachCityInDb('تهران')
    })

    test('profile: search with Arabic ك matches کرج, save persists', async ({ page }) => {
      test.setTimeout(90_000)
      await skipIfCoachProductFrozen(page)
      await loginCoachPassword(page)
      const profileLoaded = page.waitForResponse(
        (r) => r.url().includes('/api/coach/profile') && r.request().method() === 'GET' && r.ok(),
        { timeout: 30_000 },
      )
      await page.goto('/coach/profile', { waitUntil: 'domcontentloaded' })
      await profileLoaded

      await pickCityFromCombobox(page, '#coach-profile-city', 'كرج', 'کرج')

      const patchDone = page.waitForResponse(
        (r) => r.url().includes('/api/coach/profile') && r.request().method() === 'PATCH' && r.ok(),
        { timeout: 60_000 },
      )
      await page.locator('button.canva-gate-btn-primary').click()
      const patchRes = await patchDone
      const body = await patchRes.json()
      expect(body.city).toBe('کرج')

      await page.reload()
      await expect(page.locator('#coach-profile-city')).toHaveValue('کرج')

      await page.screenshot({
        path: `/opt/cursor/artifacts/ib108-coach-city-save-${viewport.width}x${viewport.height}.png`,
        fullPage: true,
      })
    })

    test('profile: clear city restores unset placeholder flow', async ({ page }) => {
      test.setTimeout(90_000)
      await skipIfCoachProductFrozen(page)
      await loginCoachPassword(page)
      const profileLoaded = page.waitForResponse(
        (r) => r.url().includes('/api/coach/profile') && r.request().method() === 'GET' && r.ok(),
        { timeout: 30_000 },
      )
      await page.goto('/coach/profile', { waitUntil: 'domcontentloaded' })
      await profileLoaded

      const input = page.locator('#coach-profile-city')
      await expect(input).toBeVisible({ timeout: 20_000 })
      await pickCityFromCombobox(page, '#coach-profile-city', 'تهران', 'تهران')

      await page.locator('.iran-city-combobox-clear').click()
      await expect(input).toHaveValue('')

      const patchDone = page.waitForResponse(
        (r) => r.url().includes('/api/coach/profile') && r.request().method() === 'PATCH' && r.ok(),
        { timeout: 60_000 },
      )
      await page.locator('button.canva-gate-btn-primary').click()
      const patchRes = await patchDone
      const body = await patchRes.json()
      expect(body.city).toBeNull()
    })

    test('signup sheet: searchable city selector', async ({ page }) => {
      await skipIfCoachProductFrozen(page)
      await page.goto('/register/coach')
      await page.waitForURL(/\/($|\?)/, { timeout: 15_000 })

      const input = page.locator('#auth-otp-coach-city, #auth-coach-city').first()
      await expect(input).toBeVisible({ timeout: 20_000 })
      await pickCityFromCombobox(page, '#auth-otp-coach-city, #auth-coach-city', 'بندرعباس', 'بندر عباس')

      await page.screenshot({
        path: `/opt/cursor/artifacts/ib108-coach-city-signup-${viewport.width}x${viewport.height}.png`,
        fullPage: true,
      })
    })
  })
}

registerIb108Suite('mobile', { width: 390, height: 844 })
registerIb108Suite('desktop 1366×768', { width: 1366, height: 768 })