import type { Page } from '@playwright/test'

/** Demo coach from prisma seed — password auth (not OTP). */
export async function loginCoachWithPassword(page: Page) {
  const login = await page.request.post('/api/auth/login', {
    data: { email: 'coach@inbox.local', password: 'demo1234' },
  })
  if (!login.ok()) {
    throw new Error(`coach login failed (${login.status()}): ${await login.text()}`)
  }
}