/**
 * Nested AppModal instances share one body scroll lock.
 * Clearing overflow when an inner sheet closes must not unlock while an outer modal is still open
 * (Safari can leave the page in a broken hit-test / scroll state after upload crop + failure sheets).
 *
 * iOS Safari scrolls the layout/visual viewport when an input inside position:fixed modals
 * gets focus unless the document scroll position is pinned (overflow:hidden alone is not enough).
 */
let lockCount = 0
let savedScrollY = 0
let savedPaddingRight = ''

export function acquireModalBodyLock() {
  if (!import.meta.client) return
  if (lockCount === 0) {
    savedScrollY = window.scrollY
    const scrollbarGap = Math.max(0, window.innerWidth - document.documentElement.clientWidth)
    savedPaddingRight = document.body.style.paddingRight
    document.body.style.overflow = 'hidden'
    document.body.style.position = 'fixed'
    document.body.style.top = `-${savedScrollY}px`
    document.body.style.left = '0'
    document.body.style.right = '0'
    document.body.style.width = '100%'
    if (scrollbarGap > 0) {
      document.body.style.paddingRight = `${scrollbarGap}px`
    }
  }
  lockCount += 1
}

export function releaseModalBodyLock() {
  if (!import.meta.client) return
  lockCount = Math.max(0, lockCount - 1)
  if (lockCount === 0) {
    const restoreY = savedScrollY
    document.body.style.overflow = ''
    document.body.style.position = ''
    document.body.style.top = ''
    document.body.style.left = ''
    document.body.style.right = ''
    document.body.style.width = ''
    document.body.style.paddingRight = savedPaddingRight
    window.scrollTo(0, restoreY)
  }
}