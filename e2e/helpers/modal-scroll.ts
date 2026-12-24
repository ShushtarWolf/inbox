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
  /** When multiple nodes match, pick the visible one containing this text. */
  actionHasText?: string | RegExp
  /** Optional selector for the element to scroll to (last content). Defaults to tall-pad marker. */
  lastSelector?: string
  /** Where to append synthetic tall content (defaults to modal scroll surface). */
  padTarget?: string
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
export const E2E_ADMIN_SECRET =
  process.env.ADMIN_PROVISION_SECRET || 'ci-admin-provision-secret-for-smoke-tests'

export async function unlockAdminSecret(page: Page, targetPath = '/admin') {
  await page.goto(targetPath, { waitUntil: 'networkidle' })
  const gate = page.locator('#admin-secret')
  if (await gate.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await gate.fill(E2E_ADMIN_SECRET)
    await page.locator('button[type="submit"]').click()
    await expect(gate).toBeHidden({ timeout: 40_000 })
  }
}

export async function injectModalTallPad(page: Page, padTarget?: string) {
  await page.evaluate((targetSel) => {
    const redesignDialog = document.querySelector('.canva-sheet-dialog.popup-redesign') as HTMLElement | null
    const redesignRoot = (() => {
      if (!redesignDialog) return null
      const panelBody = redesignDialog.querySelector('.venus-modal-panel-body') as HTMLElement | null
      if (panelBody && ['auto', 'scroll'].includes(getComputedStyle(panelBody).overflowY)) return panelBody
      const authBody = redesignDialog.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
      if (authBody) return authBody
      return redesignDialog.querySelector('.popup-redesign-body') as HTMLElement | null
    })()
    const requested = (targetSel ? document.querySelector(targetSel) : null) as HTMLElement | null
    const requestedScrolls = Boolean(
      requested && ['auto', 'scroll'].includes(getComputedStyle(requested).overflowY),
    )
    const root = (requestedScrolls ? requested : null)
      ?? redesignRoot
      ?? requested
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
    const sentinel = document.createElement('div')
    sentinel.setAttribute('data-test-scroll-end', '1')
    sentinel.style.height = '2px'
    sentinel.style.width = '100%'
    sentinel.style.flexShrink = '0'
    sentinel.style.pointerEvents = 'none'
    pad.appendChild(sentinel)
    root.appendChild(pad)
    void root.offsetHeight
  }, padTarget ?? '')
}

export async function readModalScrollMetrics(page: Page, kind: ModalScrollKind) {
  return page.evaluate(({ scrollKind }) => {
    const overlay = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
    const drawer = document.querySelector('.canva-account-drawer[role="dialog"]') as HTMLElement | null

    let scrollRoot: HTMLElement | null = null
    if (scrollKind === 'drawer' && drawer) {
      scrollRoot = drawer
    } else if (overlay) {
      const sheet = overlay.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const redesignRoot = sheet?.classList.contains('popup-redesign')
        ? (() => {
            const panelBody = sheet.querySelector('.venus-modal-panel-body') as HTMLElement | null
            if (panelBody && ['auto', 'scroll'].includes(getComputedStyle(panelBody).overflowY)) return panelBody
            const authBody = sheet.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
            if (authBody) return authBody
            return sheet.querySelector('.popup-redesign-body') as HTMLElement | null
          })()
        : null
      if (redesignRoot) {
        scrollRoot = redesignRoot
      } else if (sheet?.querySelector('.canva-confirm-book')) {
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
  }, { scrollKind: kind })
}

export async function scrollModalToStart(page: Page, kind: ModalScrollKind) {
  await page.evaluate(({ scrollKind }) => {
    const overlay = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
    const drawer = document.querySelector('.canva-account-drawer[role="dialog"]') as HTMLElement | null

    let scrollRoot: HTMLElement | null = null
    if (scrollKind === 'drawer' && drawer) {
      scrollRoot = drawer
    } else if (overlay) {
      const sheet = overlay.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const redesignRoot = sheet?.classList.contains('popup-redesign')
        ? (() => {
            const panelBody = sheet.querySelector('.venus-modal-panel-body') as HTMLElement | null
            if (panelBody && ['auto', 'scroll'].includes(getComputedStyle(panelBody).overflowY)) return panelBody
            const authBody = sheet.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
            if (authBody) return authBody
            return sheet.querySelector('.popup-redesign-body') as HTMLElement | null
          })()
        : null
      if (redesignRoot) {
        scrollRoot = redesignRoot
      } else if (sheet?.querySelector('.canva-confirm-book')) {
        scrollRoot = sheet.querySelector('.canva-auth-body') as HTMLElement | null
      } else if (sheet) {
        scrollRoot = sheet
      } else {
        const dialog = overlay.querySelector('[role="dialog"]') as HTMLElement | null
        scrollRoot = dialog?.querySelector('.app-modal-body') as HTMLElement | null
          ?? dialog
      }
    }
    if (scrollRoot) scrollRoot.scrollTop = 0
  }, { scrollKind: kind })
}

export async function scrollModalToEnd(page: Page, kind: ModalScrollKind) {
  await page.evaluate(({ scrollKind }) => {
    const marker = document.querySelector('[data-test-scroll-end]')
    const overlay = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
    const drawer = document.querySelector('.canva-account-drawer[role="dialog"]') as HTMLElement | null

    let scrollRoot: HTMLElement | null = null
    if (scrollKind === 'drawer' && drawer) {
      scrollRoot = drawer
    } else if (overlay) {
      const sheetFromMarker = marker?.closest('.canva-sheet-dialog') as HTMLElement | null
      const sheet = sheetFromMarker ?? (overlay.querySelector('.canva-sheet-dialog') as HTMLElement | null)
      const redesignRoot = sheet?.classList.contains('popup-redesign')
        ? (() => {
            const panelBody = sheet.querySelector('.venus-modal-panel-body') as HTMLElement | null
            if (panelBody && ['auto', 'scroll'].includes(getComputedStyle(panelBody).overflowY)) return panelBody
            const authBody = sheet.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
            if (authBody) return authBody
            return sheet.querySelector('.popup-redesign-body') as HTMLElement | null
          })()
        : null
      if (redesignRoot) {
        scrollRoot = redesignRoot
      } else if (sheet?.querySelector('.canva-confirm-book')) {
        scrollRoot = sheet.querySelector('.canva-auth-body') as HTMLElement | null
      } else if (sheet) {
        scrollRoot = sheet
      } else {
        const dialog = overlay.querySelector('[role="dialog"]') as HTMLElement | null
        scrollRoot = dialog?.querySelector('.app-modal-body') as HTMLElement | null
          ?? dialog
      }
    }
    if (!scrollRoot) return
    if (marker && scrollRoot.contains(marker)) {
      marker.scrollIntoView({ block: 'end', inline: 'nearest' })
    }
    scrollRoot.scrollTop = Math.max(0, scrollRoot.scrollHeight - scrollRoot.clientHeight)
    void scrollRoot.offsetHeight
  }, { scrollKind: kind })
}

export async function scrollModalActionIntoView(page: Page, actionSelector: string, kind: ModalScrollKind) {
  await page.evaluate(({ actionSel, scrollKind }) => {
    const overlay = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
    const drawer = document.querySelector('.canva-account-drawer[role="dialog"]') as HTMLElement | null

    let scrollRoot: HTMLElement | null = null
    if (scrollKind === 'drawer' && drawer) {
      scrollRoot = drawer
    } else if (overlay) {
      const sheet = overlay.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const redesignRoot = sheet?.classList.contains('popup-redesign')
        ? (() => {
            const panelBody = sheet.querySelector('.venus-modal-panel-body') as HTMLElement | null
            if (panelBody && ['auto', 'scroll'].includes(getComputedStyle(panelBody).overflowY)) return panelBody
            const authBody = sheet.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
            if (authBody) return authBody
            return sheet.querySelector('.popup-redesign-body') as HTMLElement | null
          })()
        : null
      if (redesignRoot) {
        scrollRoot = redesignRoot
      } else if (sheet?.querySelector('.canva-confirm-book')) {
        scrollRoot = sheet.querySelector('.canva-auth-body') as HTMLElement | null
      } else if (sheet) {
        scrollRoot = sheet
      } else {
        const dialog = overlay.querySelector('[role="dialog"]') as HTMLElement | null
        scrollRoot = dialog?.querySelector('.app-modal-body') as HTMLElement | null
          ?? dialog
      }
    }
    const action = Array.from(document.querySelectorAll(actionSel)).find((el) => {
      const style = getComputedStyle(el as HTMLElement)
      return style.display !== 'none' && style.visibility !== 'hidden' && (el as HTMLElement).offsetParent !== null
    }) as HTMLElement | undefined
    if (!scrollRoot || !action) return
    if (!scrollRoot.contains(action)) {
      const innerBody = action.closest('.app-modal-body') as HTMLElement | null
      if (innerBody && scrollRoot.contains(innerBody)) scrollRoot = innerBody
    }
    if (!scrollRoot.contains(action)) return
    const er = action.getBoundingClientRect()
    const rr = scrollRoot.getBoundingClientRect()
    const nextTop = scrollRoot.scrollTop + (er.top - rr.top) - 12
    scrollRoot.scrollTop = Math.max(0, Math.min(
      scrollRoot.scrollHeight - scrollRoot.clientHeight,
      nextTop,
    ))
  }, { actionSel: actionSelector, scrollKind: kind })
}

function actionLocator(page: Page, actionSelector: string, actionHasText?: string | RegExp) {
  let loc = page.locator(actionSelector).filter({ visible: true })
  if (actionHasText) loc = loc.filter({ hasText: actionHasText })
  return loc.first()
}

export async function assertActionInViewport(
  page: Page,
  actionSelector: string,
  actionHasText?: string | RegExp,
  kind: ModalScrollKind = 'sheet',
) {
  const action = actionLocator(page, actionSelector, actionHasText)
  const inModal = await action.evaluate((el, scrollKind) => {
    if (scrollKind === 'checkout' && el.closest('.canva-confirm-book-footer')) {
      const rect = el.getBoundingClientRect()
      return rect.height > 0 && rect.width > 0
    }
    // Redesign pins the primary action in the footer, outside the scroll body.
    if (el.closest('.popup-redesign-foot, .popup-redesign .venus-modal-footer')) {
      const rect = el.getBoundingClientRect()
      return rect.height > 0 && rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight
    }
    const overlay = el.closest('[data-app-modal-overlay]') as HTMLElement | null
    const drawer = el.closest('.canva-account-drawer') as HTMLElement | null
    let scrollRoot: HTMLElement | null = null
    if (drawer) {
      scrollRoot = drawer
    } else if (overlay) {
      const sheet = el.closest('.canva-sheet-dialog') as HTMLElement | null
        ?? overlay.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const redesignRoot = sheet?.classList.contains('popup-redesign')
        ? (() => {
            const panelBody = sheet.querySelector('.venus-modal-panel-body') as HTMLElement | null
            if (panelBody && ['auto', 'scroll'].includes(getComputedStyle(panelBody).overflowY)) return panelBody
            const authBody = sheet.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
            if (authBody) return authBody
            return sheet.querySelector('.popup-redesign-body') as HTMLElement | null
          })()
        : null
      if (redesignRoot) {
        scrollRoot = redesignRoot
      } else if (sheet?.querySelector('.canva-confirm-book')) {
        scrollRoot = sheet.querySelector('.canva-auth-body') as HTMLElement | null
      } else if (sheet) {
        scrollRoot = sheet
      } else {
        const dialog = overlay.querySelector('[role="dialog"]') as HTMLElement | null
        scrollRoot = dialog?.querySelector('.app-modal-body') as HTMLElement | null
          ?? dialog
      }
    }
    if (!scrollRoot) return false
    const m = el.getBoundingClientRect()
    const r = scrollRoot.getBoundingClientRect()
    const visible = m.height > 0 && m.width > 0
    const topPad = scrollKind === 'centered' ? 0 : 8
    const intersects = m.bottom > r.top + topPad && m.top < r.bottom - 8
    return visible && intersects
  }, kind)
  expect(inModal, 'action control should be visible inside modal scroll surface').toBe(true)
  try {
    await expect(action).toBeInViewport({ ratio: 0.1 })
  } catch {
    // Centered dialogs can clip Playwright viewport hits while still being visible in the modal root.
    if (kind !== 'centered') throw new Error('action not in viewport')
  }
}

export async function assertLastMarkerReachable(page: Page, lastSelector: string) {
  const reachable = await page.evaluate((sel) => {
    const marker = document.querySelector(sel) as HTMLElement | null
    if (!marker) return { ok: false, reason: 'no-marker' }

    const drawer = marker.closest('.canva-account-drawer') as HTMLElement | null
    const overlay = marker.closest('[data-app-modal-overlay]') as HTMLElement | null

    let scrollRoot: HTMLElement | null = null
    if (drawer) {
      scrollRoot = drawer
    } else if (overlay) {
      const sheet = marker.closest('.canva-sheet-dialog') as HTMLElement | null
        ?? overlay.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const redesignRoot = sheet?.classList.contains('popup-redesign')
        ? (() => {
            const panelBody = sheet.querySelector('.venus-modal-panel-body') as HTMLElement | null
            if (panelBody && ['auto', 'scroll'].includes(getComputedStyle(panelBody).overflowY)) return panelBody
            const authBody = sheet.querySelector('.canva-confirm-book .canva-auth-body') as HTMLElement | null
            if (authBody) return authBody
            return sheet.querySelector('.popup-redesign-body') as HTMLElement | null
          })()
        : null
      if (redesignRoot) {
        scrollRoot = redesignRoot
      } else if (sheet?.querySelector('.canva-confirm-book')) {
        scrollRoot = sheet.querySelector('.canva-auth-body') as HTMLElement | null
      } else if (sheet) {
        scrollRoot = sheet
      } else {
        const dialog = overlay.querySelector('[role="dialog"]') as HTMLElement | null
        scrollRoot = dialog?.querySelector('.app-modal-body') as HTMLElement | null
          ?? dialog
      }
    }
    if (!scrollRoot) return { ok: false, reason: 'no-scroll-root' }

    const atEnd = scrollRoot.scrollTop + scrollRoot.clientHeight >= scrollRoot.scrollHeight - 8
    return {
      ok: atEnd,
      atEnd,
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
  await scrollModalActionIntoView(page, options.actionSelector, options.kind)
  await assertActionInViewport(page, options.actionSelector, options.actionHasText, options.kind)

  await injectModalTallPad(page, options.padTarget)
  await expect.poll(async () => (await readModalScrollMetrics(page, options.kind)).scrollable, {
    timeout: 5_000,
  }).toBe(true)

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

  const lastSel = options.lastSelector ?? '[data-test-scroll-end]'

  await scrollModalToEnd(page, options.kind)
  await page.waitForTimeout(80)

  const metricsAfter = await readModalScrollMetrics(page, options.kind)
  expect(metricsAfter.bodyScrollY).toBeLessThan(4)
  expect(metricsAfter.overlayScrollTop).toBeLessThan(8)
  expect(metricsAfter.rootScrollTop).toBeGreaterThan(8)

  await assertLastMarkerReachable(page, lastSel)

  await scrollModalToStart(page, options.kind)
  await scrollModalActionIntoView(page, options.actionSelector, options.kind)
  await page.waitForTimeout(50)
  expect((await readModalScrollMetrics(page, options.kind)).bodyScrollY).toBeLessThan(4)
  await assertActionInViewport(page, options.actionSelector, options.actionHasText, options.kind)
}