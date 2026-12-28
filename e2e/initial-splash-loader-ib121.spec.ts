import { expect, test } from '@playwright/test'
import { INBOX_INITIAL_SPLASH_MIN_MS, INBOX_SPLASH_SELECTOR } from '../shared/initialSplash.ts'

test.describe('IB-121 initial ball-in-box splash', () => {
  test('SSR homepage shows animated loader before hydration completes', async ({ page }, testInfo) => {
    await page.route('**/_nuxt/*.js', async (route) => {
      await new Promise((r) => setTimeout(r, 350))
      await route.continue()
    })

    const splash = page.locator(INBOX_SPLASH_SELECTOR)
    const navigation = page.goto('/', { waitUntil: 'commit' })

    await expect(splash).toBeVisible({ timeout: 15_000 })
    await expect(splash.locator('.inbox-spa-splash__svg')).toBeVisible()

    await page.screenshot({
      path: `/opt/cursor/artifacts/ib121-splash-${testInfo.project.name}.png`,
    })

    await navigation
    await expect(splash).toBeHidden({ timeout: INBOX_INITIAL_SPLASH_MIN_MS + 5_000 })
  })

  test('injected splash is present in first HTML (desktop regression)', async ({ page }) => {
    const response = await page.request.get('/')
    const html = await response.text()
    expect(html).toContain('id="nuxt-spa-loading"')
    expect(html).toContain('inbox-spa-splash__svg')
  })
})