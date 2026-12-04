import { test, expect } from '@playwright/test'
import { E2E_ATHLETE_PHONE, requestLoginOtpCode } from './helpers/phone-otp.ts'

/** OTP flows with SMS_PROVIDER=log (CI default) — no real SMS. */
test.describe('OTP request budget', () => {
  test('login OTP request returns debugCode under log provider', async ({ request }) => {
    const code = await requestLoginOtpCode(request, E2E_ATHLETE_PHONE)
    expect(code).toMatch(/^\d{4,8}$/)
  })

  test('invalid verify does not establish session', async ({ request }) => {
    await requestLoginOtpCode(request, E2E_ATHLETE_PHONE)
    const bad = await request.post('/api/auth/otp/verify', {
      data: { phone: E2E_ATHLETE_PHONE, code: '000000', purpose: 'login' },
    })
    expect(bad.ok()).toBeFalsy()
    const notif = await request.get('/api/notifications')
    expect(notif.status()).toBeGreaterThanOrEqual(401)
  })
})