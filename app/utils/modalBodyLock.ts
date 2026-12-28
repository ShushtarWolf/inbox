import { nextTick } from 'vue'

/**
 * Nested AppModal instances share one body scroll lock.
 * Clearing overflow when an inner sheet closes must not unlock while an outer modal is still open
 * (Safari can leave the page in a broken hit-test / scroll state after upload crop + failure sheets).
 *
 * iOS Safari ignores `overflow: hidden` on body for rubber-band scroll chaining while a sheet is open
 * (IB-85 athlete checkout). Pin the document with `position: fixed` and restore scrollY on release.
 */
let lockCount = 0
let savedScrollY = 0
let bodyStyleSnapshot: {
  position: string
  top: string
  left: string
  right: string
  width: string
  overflow: string
} | null = null
let htmlOverflowSnapshot = ''

function hasModalOverlayInDom(): boolean {
  if (typeof document === 'undefined') return false
  return Boolean(document.querySelector('[data-app-modal-overlay], [data-account-drawer-overlay], [data-dashboard-nav-overlay]'))
}

function isBodyPinned(): boolean {
  if (typeof document === 'undefined') return false
  return document.body.style.position === 'fixed'
    || document.documentElement.hasAttribute('data-app-modal-scroll-lock')
}

function clearOrphanBodyPin() {
  const body = document.body
  const scrollY = savedScrollY || Math.abs(Number.parseInt(body.style.top || '0', 10)) || 0
  body.style.position = ''
  body.style.top = ''
  body.style.left = ''
  body.style.right = ''
  body.style.width = ''
  body.style.overflow = ''
  document.documentElement.style.overflow = htmlOverflowSnapshot || ''
  document.documentElement.removeAttribute('data-app-modal-scroll-lock')
  bodyStyleSnapshot = null
  window.scrollTo(0, scrollY)
}

export function acquireModalBodyLock() {
  if (typeof window === 'undefined') return
  if (lockCount === 0) {
    savedScrollY = window.scrollY || document.documentElement.scrollTop || 0
    const body = document.body
    bodyStyleSnapshot = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    }
    htmlOverflowSnapshot = document.documentElement.style.overflow

    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${savedScrollY}px`
    body.style.left = '0'
    body.style.right = '0'
    body.style.width = '100%'
    document.documentElement.style.overflow = 'hidden'
    document.documentElement.setAttribute('data-app-modal-scroll-lock', '')
  }
  lockCount += 1
}

export function releaseModalBodyLock() {
  if (typeof window === 'undefined') return
  lockCount = Math.max(0, lockCount - 1)
  if (lockCount !== 0 || !bodyStyleSnapshot) return

  const body = document.body
  const scrollY = savedScrollY
  const snap = bodyStyleSnapshot
  body.style.position = snap.position
  body.style.top = snap.top
  body.style.left = snap.left
  body.style.right = snap.right
  body.style.width = snap.width
  body.style.overflow = snap.overflow
  document.documentElement.style.overflow = htmlOverflowSnapshot
  document.documentElement.removeAttribute('data-app-modal-scroll-lock')
  bodyStyleSnapshot = null
  window.scrollTo(0, scrollY)
}

/** Drop orphaned locks when no modal overlay remains (welcome/auth dismissed off-route). */
export function reconcileModalBodyLockWithDom() {
  if (typeof window === 'undefined') return
  if (hasModalOverlayInDom()) return

  while (lockCount > 0) {
    releaseModalBodyLock()
  }

  if (isBodyPinned()) {
    clearOrphanBodyPin()
  }
}

/** Run reconcile after AppModal leave transitions (overlay may still be mounted on nextTick). */
export function scheduleModalBodyLockReconcile() {
  if (typeof window === 'undefined') return
  const run = () => reconcileModalBodyLockWithDom()
  run()
  nextTick(() => {
    run()
    requestAnimationFrame(() => {
      run()
      window.setTimeout(run, 280)
    })
  })
}