import { getInboxSplashHeadTags } from '#shared/initialSplashHead.ts'
import { getSsrInitialSplashHtml } from '../utils/spaSplashHtml'

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:html', (html) => {
    const { style, script } = getInboxSplashHeadTags()
    if (!html.head.some((chunk) => chunk.includes('inbox-splash-bootstrap'))) {
      html.head.unshift(`<style id="inbox-splash-failsafe">${style}</style>`)
      html.head.unshift(`<script id="inbox-splash-bootstrap">${script}</script>`)
    }

    const splash = getSsrInitialSplashHtml()
    if (!splash || !html.body?.length) return
    if (html.body.some((chunk) => chunk.includes('id="nuxt-spa-loading"'))) return
    html.body.unshift(splash)
  })
})