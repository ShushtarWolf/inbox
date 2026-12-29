import { test } from '@playwright/test'
import { loginOwnerPassword } from './helpers/owner-panel.ts'
import {
  expectSplashGoneOrNonBlockingByFailsafe,
  slowClientJs,
  slowDocumentAndChunks,
} from './helpers/initial-splash.ts'

const PUBLIC_ROUTES = ['/', '/clubs', '/login'] as const

test.describe.configure({ timeout: 60_000 })

test.describe('IB-126 initial splash failsafe (5s)', () => {
  for (const route of PUBLIC_ROUTES) {
    test(`slow client chunks: ${route} non-blocking by failsafe`, async ({ page }) => {
      await slowClientJs(page)
      await expectSplashGoneOrNonBlockingByFailsafe(page, route)
    })
  }

  test('slow network: / non-blocking by failsafe', async ({ page }) => {
    await slowDocumentAndChunks(page)
    await expectSplashGoneOrNonBlockingByFailsafe(page, '/')
  })

  test('slow client chunks: /owner/calendar non-blocking by failsafe', async ({ page }) => {
    await loginOwnerPassword(page)
    await slowClientJs(page)
    await expectSplashGoneOrNonBlockingByFailsafe(page, '/owner/calendar')
  })
})