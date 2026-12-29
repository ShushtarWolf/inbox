import {
  INBOX_INITIAL_SPLASH_MIN_MS,
  INBOX_SPLASH_NAV_GLOBAL,
  INBOX_SPLASH_START_GLOBAL,
} from '#shared/initialSplash.ts'

declare global {
  interface Window {
    [key: string]: number | undefined
  }
}

function splashRemoveTarget() {
  return document.getElementById('__nuxt-loader') ?? document.getElementById('nuxt-spa-loading')
}

function splashShownAtMs() {
  const nav = window[INBOX_SPLASH_NAV_GLOBAL]
  if (typeof nav === 'number') return nav
  const fromInline = window[INBOX_SPLASH_START_GLOBAL]
  return typeof fromInline === 'number' ? fromInline : Date.now()
}

/**
 * SSR pages inject splash in `render:html`; SPA shells use `#__nuxt-loader` + inline timing patch.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const removeTarget = splashRemoveTarget()
  if (!removeTarget) return

  const shownAt = splashShownAtMs()
  let finished = false

  function removeSplash() {
    if (finished || !removeTarget.isConnected) return
    finished = true
    const remaining = INBOX_INITIAL_SPLASH_MIN_MS - (Date.now() - shownAt)
    const doRemove = () => {
      removeTarget.remove()
    }
    if (remaining <= 0) doRemove()
    else setTimeout(doRemove, remaining)
  }

  nuxtApp.hook('app:suspense:resolve', removeSplash)
  nuxtApp.hook('app:mounted', () => {
    void nextTick(removeSplash)
  })
})