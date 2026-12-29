import { expect, type Page } from '@playwright/test'
import { waitForOwnerAuthHydrated } from './owner-panel.ts'
import {
  INBOX_SPLASH_NAV_DEADLINE_MS,
  INBOX_SPLASH_NAV_GLOBAL,
  INBOX_SPLASH_ROOT_SELECTOR,
  INBOX_SPLASH_SESSION_NAV_KEY,
} from '../../shared/initialSplash.ts'

export const INBOX_PWA_RESET_VERSION_E2E = '74'

/** Owner session for splash-only routes — does not require calendar grid data in DB. */
export async function loginOwnerForSplashNav(page: Page) {
  let lastStatus = 0
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = await page.request.post('/api/auth/login', {
      data: { email: 'owner@inbox.local', password: 'demo1234' },
    })
    lastStatus = res.status()
    if (res.ok()) {
      try {
        await page.goto('/owner/calendar', { waitUntil: 'domcontentloaded' })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!message.includes('interrupted')) throw error
      }
      await page.waitForURL(/\/owner\/calendar/, { timeout: 20_000 })
      await waitForOwnerAuthHydrated(page)
      return
    }
    if (lastStatus === 429 && attempt < 9) {
      await page.waitForTimeout(800 * (attempt + 1))
      continue
    }
    break
  }
  expect(false, `owner login failed: ${lastStatus}`).toBeTruthy()
}

const INBOX_E2E_STALE_PWA_SEEDED = 'inbox-e2e-stale-pwa-seeded'

/** Stale `inbox-sw-reset` — seed once per tab (survives PWA `location.reload`). */
export async function primeStalePwaResetReload(page: Page) {
  await page.addInitScript((seedKey) => {
    try {
      if (sessionStorage.getItem(seedKey) === '1') return
      sessionStorage.clear()
      sessionStorage.setItem(seedKey, '1')
      localStorage.setItem('inbox-sw-reset', '1')
    } catch {
      // ignore
    }
  }, INBOX_E2E_STALE_PWA_SEEDED)
}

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

function firstNavDeadlinePayload() {
  return {
    sessionKey: INBOX_SPLASH_SESSION_NAV_KEY,
    navKey: INBOX_SPLASH_NAV_GLOBAL,
    deadlineMs: INBOX_SPLASH_NAV_DEADLINE_MS,
  }
}

async function waitUntilNavigationDeadline(page: Page) {
  await page.waitForFunction(
    ({ sessionKey, navKey, deadlineMs }) => {
      let base: number | undefined
      try {
        const stored = sessionStorage.getItem(sessionKey)
        if (stored) {
          const n = Number(stored)
          if (!Number.isNaN(n) && n > 0) base = n
        }
      } catch {
        // ignore
      }
      if (base === undefined) {
        const nav = (window as unknown as Record<string, number | undefined>)[navKey]
        base = typeof nav === 'number' ? nav : performance.timeOrigin
      }
      return performance.timeOrigin + performance.now() >= base + deadlineMs
    },
    firstNavDeadlinePayload(),
    { timeout: INBOX_SPLASH_NAV_DEADLINE_MS + 20_000 },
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
  options: {
    slowNetwork?: boolean
    delayDocumentMs?: number
    forceStalePwaReset?: boolean
    preserveSession?: boolean
  } = {},
): Promise<SplashNavTiming> {
  if (!options.preserveSession) {
    await page.context().clearCookies()
  }

  if (options.forceStalePwaReset) {
    await primeStalePwaResetReload(page)
  } else {
    await bypassPwaCacheReset(page)
    await page.addInitScript((sessionKey) => {
      try {
        sessionStorage.removeItem(sessionKey)
      } catch {
        // ignore
      }
    }, INBOX_SPLASH_SESSION_NAV_KEY)
  }

  if (!options.forceStalePwaReset) {
    if (options.slowNetwork) await slowDocumentAndChunks(page)
    else if (options.delayDocumentMs) await delayDocumentResponse(page, options.delayDocumentMs)
    else await slowClientJs(page)
  } else {
    // Forced PWA reload + delayed chunks never reach `load`; keep navigation light.
    await slowClientJs(page, 60)
  }

  await page.goto(path, {
    waitUntil: 'commit',
    timeout: options.forceStalePwaReset ? 90_000 : 30_000,
  })

  if (options.forceStalePwaReset) {
    await page.waitForFunction(
      ({ sessionKey, version }) => {
        try {
          if (localStorage.getItem('inbox-sw-reset') !== version) return false
          const stored = sessionStorage.getItem(sessionKey)
          if (!stored) return false
          const n = Number(stored)
          if (Number.isNaN(n) || n <= 0) return false
          return performance.timeOrigin > n + 50
        } catch {
          return false
        }
      },
      {
        sessionKey: INBOX_SPLASH_SESSION_NAV_KEY,
        version: INBOX_PWA_RESET_VERSION_E2E,
      },
      { timeout: 90_000 },
    )
    await page.waitForLoadState('domcontentloaded')
  }

  await page.waitForFunction(
    ({ sessionKey, navKey }) => {
      try {
        const stored = sessionStorage.getItem(sessionKey)
        if (stored && !Number.isNaN(Number(stored))) return true
      } catch {
        // ignore
      }
      return typeof (window as unknown as Record<string, number | undefined>)[navKey] === 'number'
    },
    { sessionKey: INBOX_SPLASH_SESSION_NAV_KEY, navKey: INBOX_SPLASH_NAV_GLOBAL },
    { timeout: 25_000 },
  )

  await waitUntilNavigationDeadline(page)

  let elapsedAtUnblock = await page.evaluate(
    ({ sessionKey, navKey }) => {
      let base: number | undefined
      try {
        const stored = sessionStorage.getItem(sessionKey)
        if (stored) {
          const n = Number(stored)
          if (!Number.isNaN(n) && n > 0) base = n
        }
      } catch {
        // ignore
      }
      if (base === undefined) {
        const nav = (window as unknown as Record<string, number | undefined>)[navKey]
        base = typeof nav === 'number' ? nav : performance.timeOrigin
      }
      return Math.round(performance.timeOrigin + performance.now() - base)
    },
    { sessionKey: INBOX_SPLASH_SESSION_NAV_KEY, navKey: INBOX_SPLASH_NAV_GLOBAL },
  )

  let blocking = 'blocking'
  await expect
    .poll(
      async () => {
        blocking = await rootBlockingState(page)
        if (blocking !== 'blocking') {
          elapsedAtUnblock = await page.evaluate(
            ({ sessionKey, navKey }) => {
              let base: number | undefined
              try {
                const stored = sessionStorage.getItem(sessionKey)
                if (stored) {
                  const n = Number(stored)
                  if (!Number.isNaN(n) && n > 0) base = n
                }
              } catch {
                // ignore
              }
              if (base === undefined) {
                const nav = (window as unknown as Record<string, number | undefined>)[navKey]
                base = typeof nav === 'number' ? nav : performance.timeOrigin
              }
              return Math.round(performance.timeOrigin + performance.now() - base)
            },
            { sessionKey: INBOX_SPLASH_SESSION_NAV_KEY, navKey: INBOX_SPLASH_NAV_GLOBAL },
          )
        }
        return blocking
      },
      { timeout: 3_000 },
    )
    .toMatch(/gone|ok/)

  return { elapsedMs: elapsedAtUnblock, blocking }
}