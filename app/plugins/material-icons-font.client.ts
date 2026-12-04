/**
 * Avoid flashing raw Material ligature names (e.g. "chevron_left") before the
 * self-hosted subset finishes loading.
 */
export default defineNuxtPlugin(() => {
  const markReady = () => {
    document.documentElement.classList.add('material-icons-ready')
  }

  if (typeof document === 'undefined') return

  if (!document.fonts) {
    markReady()
    return
  }

  void document.fonts.load('24px "Material Symbols Rounded"').then(markReady).catch(markReady)
  void document.fonts.ready.then(markReady)
})