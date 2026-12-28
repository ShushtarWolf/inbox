import { getSsrInitialSplashHtml } from '../utils/spaSplashHtml'

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:html', (html) => {
    const splash = getSsrInitialSplashHtml()
    if (!splash || !html.body?.length) return
    if (html.body.some((chunk) => chunk.includes('id="nuxt-spa-loading"'))) return
    html.body[0] = splash + html.body[0]
  })
})