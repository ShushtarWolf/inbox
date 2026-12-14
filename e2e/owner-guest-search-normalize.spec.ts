import { test, expect, type Page } from '@playwright/test'

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner/)
}

async function openWalkInReserveSheet(page: Page) {
  await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 20_000 })
  const freeCell = page.locator(
    'button.canva-cal-grid-cell.slot-free, button.canva-cal-grid-cell.slot-past',
  ).first()
  await freeCell.click()
  await expect(page.locator('.canva-selection-bar')).toBeVisible({ timeout: 10_000 })
  await page.locator('.canva-selection-bar-btn-primary').click()
  await expect(page.locator('#owner-reserve-guest-name')).toBeVisible({ timeout: 10_000 })
}

async function expectArabicNameGuestHit(page: Page) {
  const searchPromise = page.waitForResponse(
    (res) => res.url().includes('/api/owner/guests/search') && res.request().method() === 'GET',
    { timeout: 15_000 },
  )
  // Arabic ي in seed contact «علی رضایی» is stored with Persian ی.
  await page.locator('#owner-reserve-guest-name').fill('علي')
  const searchRes = await searchPromise
  expect(searchRes.ok()).toBeTruthy()
  const payload = await searchRes.json() as { guests?: { name: string }[] }
  expect((payload.guests || []).length).toBeGreaterThan(0)
  await expect(
    page.locator('#owner-reserve-guest-suggestions-name [role="option"]').first(),
  ).toBeVisible({ timeout: 10_000 })
}

test.describe('owner guest search normalization', () => {
  test.beforeEach(async ({ page }) => {
    await loginOwnerPassword(page)
  })

  test('phone viewport: Arabic name finds seeded Persian contact', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openWalkInReserveSheet(page)
    await expectArabicNameGuestHit(page)
  })

  test('desktop viewport: 0098 phone prefix finds seeded guest', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    await openWalkInReserveSheet(page)
    const searchPromise = page.waitForResponse(
      (res) => res.url().includes('/api/owner/guests/search') && res.url().includes('field=mobile'),
      { timeout: 15_000 },
    )
    await page.locator('#owner-reserve-guest-mobile').fill('00989121234567')
    const searchRes = await searchPromise
    expect(searchRes.ok()).toBeTruthy()
    const payload = await searchRes.json() as { guests?: { name: string }[] }
    expect((payload.guests || []).length).toBeGreaterThan(0)
    await expect(page.locator('#owner-reserve-guest-family')).toHaveValue(/رضایی/, { timeout: 10_000 })
  })
})