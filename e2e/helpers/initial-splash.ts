import { expect, type Page } from '@playwright/test'
import {
  INBOX_SPLASH_NAV_DEADLINE_MS,
  INBOX_SPLASH_NAV_GLOBAL,
  INBOX_SPLASH_ROOT_SELECTOR,
} from '../../shared/initialSplash.ts'

export const INBOX_PWA_RESET_VERSION_E2E = '74'

/** Avoid head PWA reset script reloading mid-navigation (localStorage `inbox-sw-reset`). */
export async function bypassPwaCacheReset(page: Page) {
  await page.addInitScript((version) => {
    try {
      localStorage.setItem('inbox-sw-reset', version)
    } catch {
      // ignore
    }
  }, INBOX_PWA_RESET_VERSION_E2E)
}

export async function slowClientJs(page: Page, delayMs = 120) {
  await page.route('**/_nuxt/*.js', async (route) => {
    await new Promise((r) => setTimeout(r, delayMs))
    await route.continue()
  })
}

/** Delay HTML document response — reproduces late splash parse on heavy SSR routes. */
export async function delayDocumentResponse(page: Page, delayMs: number) {
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') {
      await route.continue()
      return
    }
    const response = await route.fetch()
    const body = await response.text()
    await new Promise((r) => setTimeout(r, delayMs))
    await route.fulfill({
      status: response.status(),
      headers: response.headers(),
      body,
    })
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

async function waitUntilNavigationDeadline(page: Page) {
  await page.waitForFunction(
    ({ navKey, deadlineMs }: { navKey: string; deadlineMs: number }) => {
      const nav = (window as unknown as Record<string, number | undefined>)[navKey]
      const base = typeof nav === 'number' ? nav : performance.timeOrigin
      return performance.timeOrigin + performance.now() >= base + deadlineMs
    },
    { navKey: INBOX_SPLASH_NAV_GLOBAL, deadlineMs: INBOX_SPLASH_NAV_DEADLINE_MS },
    { timeout: INBOX_SPLASH_NAV_DEADLINE_MS + 15_000 },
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

export type SplashNavTiming = {
  elapsedMs: number
  blocking: string
}

/**
 * Cold navigation: splash must be gone or non-blocking by `INBOX_SPLASH_NAV_DEADLINE_MS`
 * after `performance.timeOrigin` (navigation start).
 */
export async function expectSplashNonBlockingByNavigationDeadline(
  page: Page,
  path: string,
  options: { slowNetwork?: boolean; delayDocumentMs?: number } = {},
): Promise<SplashNavTiming> {
  await bypassPwaCacheReset(page)
  await page.context().clearCookies()

  if (options.slowNetwork) await slowDocumentAndChunks(page)
  else if (options.delayDocumentMs) await delayDocumentResponse(page, options.delayDocumentMs)
  else await slowClientJs(page)

  await page.goto(path, { waitUntil: 'commit' })

  await page.waitForFunction(
    (navKey) => typeof (window as unknown as Record<string, number | undefined>)[navKey] === 'number',
    INBOX_SPLASH_NAV_GLOBAL,
    { timeout: 10_000 },
  )

  await waitUntilNavigationDeadline(page)
  await expect.poll(() => rootBlockingState(page), { timeout: 3_000 }).toMatch(/gone|ok/)

  return page.evaluate((navKey) => {
    const nav = (window as unknown as Record<string, number | undefined>)[navKey]
    const base = typeof nav === 'number' ? nav : performance.timeOrigin
    const elapsedMs = Math.round(performance.timeOrigin + performance.now() - base)
    const nodes = document.querySelectorAll('#__nuxt-loader, #nuxt-spa-loading.inbox-spa-splash')
    let blocking = 'gone'
    for (const node of nodes) {
      const el = node as HTMLElement
      if (!el.isConnected) continue
      const s = getComputedStyle(el)
      if (s.pointerEvents === 'none' || s.visibility === 'hidden' || Number.parseFloat(s.opacity) < 0.05) {
        blocking = 'ok'
        break
      }
      blocking = 'blocking'
    }
    return { elapsedMs, blocking }
  }, INBOX_SPLASH_NAV_GLOBAL)
}