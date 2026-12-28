import { expect, type Page } from '@playwright/test'

const MANAGER_EMAIL = 'manager@inbox.local'
const STAFF_PASSWORD = 'demo1234'

/**
 * Club-manager sign-in through the live auth sheet (password channel after OTP refusal),
 * stopping on the welcome step without tapping «متوجه شدم».
 */
export async function loginManagerPasswordThroughWelcome(page: Page) {
  await page.goto('/login', { waitUntil: 'domcontentloaded', timeout: 90_000 })
  const phoneInput = page.locator('#login-phone')
  await expect(phoneInput).toBeVisible({ timeout: 90_000 })
  await expect(page.locator('[data-app-modal-overlay]')).toBeVisible({ timeout: 30_000 })
  await phoneInput.fill('09127778899')

  const otpPost = (res: { url: () => string; request: () => { method: () => string } }) =>
    res.url().includes('/api/auth/otp/request') && res.request().method() === 'POST'

  const [otpRes] = await Promise.all([
    page.waitForResponse(otpPost, { timeout: 25_000 }),
    page.locator('button[type="submit"]').filter({ visible: true }).click(),
  ])
  expect(otpRes.status(), 'staff accounts must be routed to password sign-in').toBe(403)

  await expect(page.locator('#login-identifier')).toBeVisible({ timeout: 15_000 })
  await page.locator('#login-identifier').fill(MANAGER_EMAIL)
  await page.locator('#login-password').fill(STAFF_PASSWORD)

  await Promise.all([
    page.waitForResponse(
      (r) => r.url().includes('/api/auth/login') && r.request().method() === 'POST' && r.ok(),
      { timeout: 25_000 },
    ),
    page.locator('button[type="submit"]').filter({ visible: true }).click(),
  ])

  await expect(page.getByRole('button', { name: 'متوجه شدم' })).toBeVisible({ timeout: 25_000 })
  await expect(page.locator('.canva-auth-welcome')).toBeVisible({ timeout: 10_000 })
}

export async function assertOwnerDeskInteractive(page: Page) {
  await expect.poll(async () => page.locator('[data-app-modal-overlay]').count(), {
    timeout: 20_000,
  }).toBe(0)
  await expect(page.locator('.canva-auth-welcome')).toHaveCount(0)
  const blocked = await page.evaluate(() => {
    const x = Math.floor(window.innerWidth / 2)
    const y = Math.floor(window.innerHeight / 2)
    const el = document.elementFromPoint(x, y)
    if (!el) return true
    return Boolean(el.closest('[data-app-modal-overlay]'))
  })
  expect(blocked, 'center tap must not hit auth modal overlay').toBe(false)
  const pin = await page.evaluate(() => ({
    bodyFixed: document.body.style.position === 'fixed',
    htmlLock: document.documentElement.hasAttribute('data-app-modal-scroll-lock'),
  }))
  expect(pin.bodyFixed, 'body must not stay pinned after owner desk loads').toBe(false)
  expect(pin.htmlLock).toBe(false)
}