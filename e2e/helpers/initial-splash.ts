import { expect, type Page } from '@playwright/test'
import {
  INBOX_SPLASH_FAILSAFE_MS,
  INBOX_SPLASH_ROOT_SELECTOR,
  INBOX_SPLASH_START_GLOBAL,
} from '../../shared/initialSplash.ts'

/** Avoid head PWA reset script reloading mid-navigation (localStorage `inbox-sw-reset`). */
export async function bypassPwaCacheReset(page: Page) {
  await page.addInitScript((version) => {
    try {
      localStorage.setItem('inbox-sw-reset', version)
    } catch {
      // ignore
    }
  }, '69')
}

export async function slowClientJs(page: Page, delayMs = 120) {
  await page.route('**/_nuxt/*.js', async (route) => {
    await new Promise((r) => setTimeout(r, delayMs))
    await route.continue()
  })
}

export async function slowDocumentAndChunks(page: Page, delayMs = 80) {
  await page.route('**/*', async (route) => {
    const type = route.request().resourceType()
    if (type === 'document' || type === 'script') {
      await new Promise((r) => setTimeout(r, delayMs))
    }
    await route.continue()
  })
}

async function waitUntilFailsafeElapsed(page: Page) {
  await page.waitForFunction(
    ({ startKey, failsafeMs }: { startKey: string; failsafeMs: number }) => {
      const start = (window as unknown as Record<string, number | undefined>)[startKey]
      if (typeof start !== 'number') return false
      return Date.now() - start >= failsafeMs
    },
    { startKey: INBOX_SPLASH_START_GLOBAL, failsafeMs: INBOX_SPLASH_FAILSAFE_MS },
    { timeout: INBOX_SPLASH_FAILSAFE_MS + 8_000 },
  )
}

async function rootBlockingState(page: Page) {
  return page.evaluate((selector) => {
    const nodes = document.querySelectorAll(selector)
    if (!nodes.length) return 'gone'
    for (const node of nodes) {
      const el = node as HTMLElement
      if (!el.isConnected) continue
      const s = getComputedStyle(el)
      if (s.pointerEvents === 'none') continue
      if (s.visibility === 'hidden') continue
      if (Number.parseFloat(s.opacity) < 0.05) continue
      if (s.display === 'none') continue
      return 'blocking'
    }
    return 'ok'
  }, INBOX_SPLASH_ROOT_SELECTOR)
}

/** Splash detached or not hit-testing by `INBOX_SPLASH_FAILSAFE_MS` from inline script start. */
export async function expectSplashGoneOrNonBlockingByFailsafe(page: Page, path: string) {
  await bypassPwaCacheReset(page)
  await page.goto(path, { waitUntil: 'commit' })
  await waitUntilFailsafeElapsed(page)
  await expect.poll(() => rootBlockingState(page), { timeout: 2_000 }).toMatch(/gone|ok/)
}