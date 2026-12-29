import { expect, test } from '@playwright/test'
import { bypassPwaCacheReset } from './helpers/initial-splash.ts'
import {
  INBOX_INITIAL_SPLASH_MIN_MS,
  INBOX_SPLASH_FAILSAFE_SEC,
  INBOX_SPLASH_SELECTOR,
} from '../shared/initialSplash.ts'

test.describe('IB-121 initial ball-in-box splash', () => {
  test('SSR homepage shows animated loader before hydration completes', async ({ page }, testInfo) => {
    await bypassPwaCacheReset(page)
    await page.route('**/_nuxt/*.js', async (route) => {
      await new Promise((r) => setTimeout(r, 200))
      await route.continue()
    })

    const splash = page.locator(INBOX_SPLASH_SELECTOR)
    await page.goto('/', { waitUntil: 'commit' })

    await expect(splash).toBeVisible({ timeout: 15_000 })
    await expect(splash.locator('.inbox-spa-splash__svg')).toBeVisible()

    await page.screenshot({
      path: testInfo.outputPath(`ib121-splash-${testInfo.project.name}.png`),
    })

    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {})
    await expect(splash).toBeHidden({
      timeout: Math.max(
        INBOX_INITIAL_SPLASH_MIN_MS + 5_000,
        INBOX_SPLASH_FAILSAFE_SEC * 1000 + 1_500,
      ),
    })
  })

  test('injected splash is present in first HTML (desktop regression)', async ({ page }) => {
    const response = await page.request.get('/')
    const html = await response.text()
    expect(html).toContain('id="nuxt-spa-loading"')
    expect(html).toContain('inbox-spa-splash__svg')
    expect(html).toContain('inbox-splash-failsafe')
    expect(html).toContain('inbox-splash-bootstrap')
  })
})