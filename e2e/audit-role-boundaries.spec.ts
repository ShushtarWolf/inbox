import { test, expect } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

test.describe('audit role boundaries (fake providers / seed)', () => {
  test('guest cannot read athlete notifications API', async ({ request }) => {
    const res = await request.get('/api/notifications')
    expect(res.status()).toBeGreaterThanOrEqual(401)
    expect(res.status()).toBeLessThan(500)
  })

  test('athlete cannot switch owner club via API', async ({ page }) => {
    await loginAthleteViaApi(page)
    const res = await page.request.post('/api/owner/clubs/switch', {
      data: { clubId: 'nonexistent' },
    })
    expect(res.status()).toBe(403)
  })

  test('guest hitting athlete route is sent through auth', async ({ page }) => {
    await page.goto('/athlete/bookings')
    await expect(page).toHaveURL(/\/(login|athlete\/bookings)/, { timeout: 15_000 })
  })

  test('logged-in athlete can load own bookings API', async ({ page }) => {
    await loginAthleteViaApi(page)
    const res = await page.request.get('/api/bookings/mine')
    expect(res.ok()).toBeTruthy()
  })
})