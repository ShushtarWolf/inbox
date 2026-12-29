import { expect, test } from '@playwright/test'
import { loginOwnerPassword } from './helpers/owner-panel.ts'
import { expectSplashNonBlockingByNavigationDeadline } from './helpers/initial-splash.ts'
import { INBOX_SPLASH_NAV_DEADLINE_MS } from '../shared/initialSplash.ts'

const ROUTES = ['/', '/clubs'] as const

test.describe.configure({ timeout: 90_000 })

test.describe('IB-126 initial splash failsafe (navigation start)', () => {
  test.describe('cold + slow client chunks', () => {
    for (const route of ROUTES) {
      test(`${route} non-blocking by ${INBOX_SPLASH_NAV_DEADLINE_MS}ms from navigation`, async ({
        page,
      }, testInfo) => {
        const timing = await expectSplashNonBlockingByNavigationDeadline(page, route)
        testInfo.attach(`timing-${route}`, {
          body: JSON.stringify(timing),
          contentType: 'application/json',
        })
        expect(timing.elapsedMs).toBeLessThanOrEqual(INBOX_SPLASH_NAV_DEADLINE_MS + 500)
        expect(timing.blocking).not.toBe('blocking')
      })
    }

    test('/clubs tolerates delayed HTML (late splash parse)', async ({ page }, testInfo) => {
      const timing = await expectSplashNonBlockingByNavigationDeadline(page, '/clubs', {
        delayDocumentMs: 2_500,
      })
      testInfo.attach('timing-clubs-delayed-html', {
        body: JSON.stringify(timing),
        contentType: 'application/json',
      })
      expect(timing.elapsedMs).toBeLessThanOrEqual(INBOX_SPLASH_NAV_DEADLINE_MS + 800)
      expect(timing.blocking).not.toBe('blocking')
    })

    test('/owner/calendar non-blocking after owner login', async ({ page }, testInfo) => {
      await loginOwnerPassword(page)
      const timing = await expectSplashNonBlockingByNavigationDeadline(page, '/owner/calendar')
      testInfo.attach('timing-owner-calendar', {
        body: JSON.stringify(timing),
        contentType: 'application/json',
      })
      expect(timing.elapsedMs).toBeLessThanOrEqual(INBOX_SPLASH_NAV_DEADLINE_MS + 500)
    })
  })

  test.describe('slow network', () => {
    for (const route of ROUTES) {
      test(`${route} non-blocking under throttled document/scripts`, async ({ page }, testInfo) => {
        const timing = await expectSplashNonBlockingByNavigationDeadline(page, route, {
          slowNetwork: true,
        })
        testInfo.attach(`timing-slow-${route}`, {
          body: JSON.stringify(timing),
          contentType: 'application/json',
        })
        expect(timing.elapsedMs).toBeLessThanOrEqual(INBOX_SPLASH_NAV_DEADLINE_MS + 800)
      })
    }

    test('/owner/calendar slow network', async ({ page }, testInfo) => {
      await loginOwnerPassword(page)
      const timing = await expectSplashNonBlockingByNavigationDeadline(page, '/owner/calendar', {
        slowNetwork: true,
      })
      testInfo.attach('timing-slow-owner-calendar', { body: JSON.stringify(timing) })
      expect(timing.elapsedMs).toBeLessThanOrEqual(INBOX_SPLASH_NAV_DEADLINE_MS + 800)
    })
  })
})