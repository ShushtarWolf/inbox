import { expect, type Page } from '@playwright/test'

export const MODAL_SCROLL_VIEWPORTS = {
  mobile390: { width: 390, height: 844 },
  mobileShort: { width: 375, height: 667 },
  desktop: { width: 1366, height: 768 },
  desktopShort: { width: 1280, height: 620 },
} as const

export type ModalScrollViewportName = keyof typeof MODAL_SCROLL_VIEWPORTS

export type ModalScrollKind = 'sheet' | 'checkout' | 'centered' | 'drawer'

export type ModalScrollAssertOptions = {
  kind: ModalScrollKind
  /** CSS selector for the primary action control that must stay reachable after scrolling. */
  actionSelector: string
  /** Optional selector for the element to scroll to (last content). Defaults to tall-pad marker. */
  lastSelector?: string
}

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner/)
}

export { loginOwnerPassword }

/** Inject a tall block so every modal has scrollable overflow in tests. */
export async function injectModalTallPad(page: Page, padTarget?: string) {
  await page.evaluate((targetSel) => {
    const root = (targetSel
      ? document.querySelector(targetSel)
      : null) as HTMLElement | null
      ?? (document.querySelector('.canva-account-drawer') as HTMLElement | null)
      ?? (document.querySelector('.canva-sheet-dialog .canva-confirm-book .canva-auth-body') as HTMLElement | null)
      ?? (document.querySelector('.canva-sheet-dialog .app-modal-body-sheet') as HTMLElement | null)
      ?? (document.querySelector('[data-app-modal-overlay] [role="dialog"] .app-modal-body') as HTMLElement | null)
      ?? (document.querySelector('.canva-sheet-dialog') as HTMLElement | null)
      ?? (document.querySelector('[data-app-modal-overlay] [role="dialog"]') as HTMLElement | null)

    if (!root || root.querySelector('[data-test-tall-pad]')) return

    const pad = document.createElement('div')
    pad.setAttribute('data-test-tall-pad', '1')
    pad.style.height = `${Math.round(window.innerHeight * 1.5)}px`
    pad.style.flexShrink = '0'
    pad.style.pointerEvents = 'none'
    pad.textContent = 'test pad'
    root.appendChild(pad)
  }, padTarget ?? '')
}

export async function readModalScrollMetrics(page: Page, kind: ModalScrollKind) {
  return page.evaluate((scrollKind) => {
    const overlay = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
    const drawer = document.querySelector('.canva-account-drawer[role="dialog"]') as HTMLElement | null

    let scrollRoot: HTMLElement | null = null
    if (scrollKind === 'drawer' && drawer) {
      scrollRoot = drawer
    } else if (overlay) {
      const sheet = overlay.querySelector('.canva-sheet-dialog') as HTMLElement | null
      if (sheet?.querySelector('.canva-confirm-book')) {
        scrollRoot = sheet.querySelector('.canva-auth-body') as HTMLElement | null
      } else if (sheet) {
        scrollRoot = sheet
      } else {
        const dialog = overlay.querySelector('[role="dialog"]') as HTMLElement | null
        scrollRoot = dialog?.querySelector('.app-modal-body') as HTMLElement | null
          ?? dialog
      }
    }

    const bodyScrollY = window.scrollY
    const docScrollTop = document.documentElement.scrollTop

    const overlayStyle = overlay ? getComputedStyle(overlay).overflowY : ''
    const rootStyle = scrollRoot ? getComputedStyle(scrollRoot).overflowY : ''
    const scrollable = scrollRoot
      ? scrollRoot.scrollHeight > scrollRoot.clientHeight + 4
      : false

    return {
      bodyScrollY,
      docScrollTop,
      overlayScrollTop: overlay?.scrollTop ?? 0,
      overlayOverflow: overlayStyle,
      scrollRootOverflow: rootStyle,
      scrollable,
      rootScrollTop: scrollRoot?.scrollTop ?? 0,
      viewportHeight: window.innerHeight,
    }
  }, kind)
}

export async function scrollModalToEnd(page: Page, kind: ModalScrollKind) {
  await page.evaluate((scrollKind) => {
    const overlay = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
    const drawer = document.querySelector('.canva-account-drawer[role="dialog"]') as HTMLElement | null

    let scrollRoot: HTMLElement | null = null
    if (scrollKind === 'drawer' && drawer) {
      scrollRoot = drawer
    } else if (overlay) {
      const sheet = overlay.querySelector('.canva-sheet-dialog') as HTMLElement | null
      if (sheet?.querySelector('.canva-confirm-book')) {
        scrollRoot = sheet.querySelector('.canva-auth-body') as HTMLElement | null
      } else if (sheet) {
        scrollRoot = sheet
      } else {
        const dialog = overlay.querySelector('[role="dialog"]') as HTMLElement | null
        scrollRoot = dialog?.querySelector('.app-modal-body') as HTMLElement | null
          ?? dialog
      }
    }
    if (scrollRoot) {
      scrollRoot.scrollTop = Math.max(0, scrollRoot.scrollHeight - scrollRoot.clientHeight)
    }
  }, kind)
}

export async function assertActionInViewport(page: Page, actionSelector: string) {
  await expect(page.locator(actionSelector).first()).toBeInViewport({ ratio: 0.15 })
}

export async function assertLastMarkerReachable(page: Page, lastSelector: string) {
  const reachable = await page.evaluate((sel) => {
    const marker = document.querySelector(sel) as HTMLElement | null
    if (!marker) return { ok: false, reason: 'no-marker' }
    const sheet = marker.closest('.canva-sheet-dialog') as HTMLElement | null
    const checkoutBody = marker.closest('.canva-confirm-book .canva-auth-body') as HTMLElement | null
    const centeredBody = marker.closest('[data-app-modal-overlay] .app-modal-body') as HTMLElement | null
    const drawer = marker.closest('.canva-account-drawer') as HTMLElement | null
    const scrollRoot = checkoutBody ?? sheet ?? centeredBody ?? drawer
    if (!scrollRoot) return { ok: false, reason: 'no-scroll-root' }
    const m = marker.getBoundingClientRect()
    const r = scrollRoot.getBoundingClientRect()
    const atEnd = scrollRoot.scrollTop + scrollRoot.clientHeight >= scrollRoot.scrollHeight - 8
    const inRoot = m.bottom <= r.bottom + 6 && m.top >= r.top - 6
    const inViewport = m.bottom <= window.innerHeight + 2 && m.top >= -2
    return {
      ok: atEnd && inRoot && inViewport,
      atEnd,
      inRoot,
      inViewport,
      scrollTop: scrollRoot.scrollTop,
      clientHeight: scrollRoot.clientHeight,
      scrollHeight: scrollRoot.scrollHeight,
    }
  }, lastSelector)
  expect(reachable.ok, JSON.stringify(reachable)).toBe(true)
}

/**
 * Full scroll regression check: page must not scroll, inner surface scrolls, CTA reachable at end.
 */
export async function assertModalScrollSurface(
  page: Page,
  options: ModalScrollAssertOptions,
) {
  const metricsBefore = await readModalScrollMetrics(page, options.kind)
  expect(metricsBefore.bodyScrollY).toBeLessThan(4)
  expect(metricsBefore.docScrollTop).toBeLessThan(4)
  expect(metricsBefore.scrollable).toBe(true)

  if (options.kind === 'drawer') {
    expect(metricsBefore.scrollRootOverflow).toMatch(/auto|scroll/)
  } else {
    expect(metricsBefore.overlayOverflow).toMatch(/hidden|clip|auto/)
    expect(metricsBefore.scrollRootOverflow).toMatch(/auto|scroll/)
  }

  const lastSel = options.lastSelector ?? '[data-test-tall-pad]'
  await page.locator(lastSel).scrollIntoViewIfNeeded()
  await page.waitForTimeout(80)

  const metricsAfter = await readModalScrollMetrics(page, options.kind)
  expect(metricsAfter.bodyScrollY).toBeLessThan(4)
  expect(metricsAfter.overlayScrollTop).toBeLessThan(8)
  if (options.kind !== 'checkout') {
    expect(metricsAfter.rootScrollTop).toBeGreaterThan(8)
  }

  if (options.actionSelector !== lastSel) {
    await page.locator(options.actionSelector).first().scrollIntoViewIfNeeded()
  }
  await assertActionInViewport(page, options.actionSelector)

  await assertLastMarkerReachable(page, lastSel)
}