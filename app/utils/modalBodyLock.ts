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