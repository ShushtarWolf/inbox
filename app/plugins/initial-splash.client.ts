import { INBOX_INITIAL_SPLASH_MIN_MS } from '#shared/initialSplash.ts'

/**
 * SSR home/public pages inject `spa-loading-template.html` in `render:html`.
 * SPA (`ssr: false`) shells use Nuxt's `__nuxt-loader` wrapper; timing is patched inline in the template.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const root = document.getElementById('nuxt-spa-loading')
  if (!root || document.getElementById('__nuxt-loader')) return

  const shownAt = Date.now()
  let finished = false

  function removeSplash() {
    if (finished || !root.isConnected) return
    finished = true
    const remaining = INBOX_INITIAL_SPLASH_MIN_MS - (Date.now() - shownAt)
    const doRemove = () => {
      root.remove()
    }
    if (remaining <= 0) doRemove()
    else setTimeout(doRemove, remaining)
  }

  nuxtApp.hook('app:suspense:resolve', removeSplash)
  nuxtApp.hook('app:mounted', () => {
    void nextTick(removeSplash)
  })
})