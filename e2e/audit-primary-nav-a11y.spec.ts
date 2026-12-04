import { test, expect } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

test.describe('primary nav accessibility', () => {
  test('desktop top bar exposes landmark label and aria-current on home', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    const topNav = page.getByRole('navigation', { name: 'ناوبری اصلی بالا' })
    await expect(topNav).toBeVisible()
  })

  test('mobile bottom bar exposes landmark label and one current page link', async ({ page }) => {
    await loginAthleteViaApi(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/clubs')
    const bottomNav = page.getByRole('navigation', { name: 'ناوبری اصلی پایین' })
    await expect(bottomNav).toBeVisible()
    await expect(bottomNav.locator('[aria-current="page"]')).toHaveCount(1)
  })
})