import { execSync } from 'node:child_process'
import { test, expect, type Page } from '@playwright/test'

const REZA_COACH_SLUG = 'reza-karimi'
const SARA_NAME_FA = 'سارا محمدی'

function runCoachCitySql(sql: string) {
  execSync('npx prisma db execute --stdin --schema prisma/schema.prisma', {
    cwd: '/agent/repos/inbox',
    input: sql,
    env: process.env,
    stdio: ['pipe', 'inherit', 'inherit'],
  })
}

test.beforeAll(() => {
  runCoachCitySql(`UPDATE "Coach" SET city = NULL WHERE "nameEn" = 'Sara Mohammadi';`)
})

test.afterAll(() => {
  runCoachCitySql(`UPDATE "Coach" SET city = 'تهران' WHERE "nameEn" = 'Sara Mohammadi';`)
})

async function loginCoachPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'coach@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
}

async function skipIfCoachProductFrozen(page: Page) {
  await page.goto('/coaches')
  await page.waitForURL(/\/(coaches|clubs)/, { timeout: 15_000 })
  if (page.url().includes('/clubs')) {
    test.skip(true, 'Coach product frozen (PILOT_NO_COACH)')
  }
}

function registerCoachCityViewportSuite(
  label: string,
  viewport: { width: number; height: number },
) {
  test.describe(`IB-90 coach city UI — ${label}`, () => {
    test.use({ viewport })

    test('coaches list: coach without city shows no Tehran fallback', async ({ page }) => {
      await skipIfCoachProductFrozen(page)
      await page.goto(`/coaches?sort=price&_e2e=${Date.now()}`)
      const saraCard = page.locator('.canva-court-card').filter({ hasText: SARA_NAME_FA })
      await expect(saraCard).toBeVisible({ timeout: 15_000 })
      const meta = (await saraCard.locator('.canva-court-card-meta').textContent()) || ''
      expect(meta).not.toContain('تهران')
      expect(meta.length).toBeGreaterThan(0)
      await page.screenshot({
        path: `/opt/cursor/artifacts/coach-city-list-${viewport.width}x${viewport.height}.png`,
        fullPage: true,
      })
    })

    test('coach detail: shows coach city when set', async ({ page }) => {
      await skipIfCoachProductFrozen(page)
      await page.goto(`/coaches/${REZA_COACH_SLUG}`)
      await expect(page.getByText('مشهد', { exact: true })).toBeVisible({ timeout: 15_000 })
      await page.screenshot({
        path: `/opt/cursor/artifacts/coach-city-detail-${viewport.width}x${viewport.height}.png`,
        fullPage: true,
      })
    })

    test('coach profile: city selector is visible and usable', async ({ page }) => {
      await skipIfCoachProductFrozen(page)
      await loginCoachPassword(page)
      await page.goto('/coach/profile', { waitUntil: 'domcontentloaded' })
      const citySelect = page.locator('#coach-profile-city')
      await expect(citySelect).toBeVisible({ timeout: 20_000 })
      await citySelect.selectOption({ value: 'شیراز' })
      await expect(citySelect).toHaveValue('شیراز')
      await page.screenshot({
        path: `/opt/cursor/artifacts/coach-city-profile-${viewport.width}x${viewport.height}.png`,
        fullPage: true,
      })
    })

    test('coach signup: city selector in registration sheet', async ({ page }) => {
      await skipIfCoachProductFrozen(page)
      await page.goto('/register/coach')
      await page.waitForURL(/\/($|\?)/, { timeout: 15_000 })
      const citySelect = page.locator('#auth-otp-coach-city, #auth-coach-city').first()
      await expect(citySelect).toBeVisible({ timeout: 20_000 })
      await citySelect.selectOption({ label: 'اصفهان' })
      await expect(citySelect).toHaveValue('اصفهان')
      await page.screenshot({
        path: `/opt/cursor/artifacts/coach-city-signup-${viewport.width}x${viewport.height}.png`,
        fullPage: true,
      })
    })
  })
}

registerCoachCityViewportSuite('mobile', { width: 390, height: 844 })
registerCoachCityViewportSuite('desktop 1366×768', { width: 1366, height: 768 })