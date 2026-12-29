/** Min time the ball-in-box splash stays visible (matches `MIN_LOADING_VISIBLE_MS`). */
export const INBOX_INITIAL_SPLASH_MIN_MS = 550

/** Pure-CSS auto-dismiss if JS never hydrates (see `shared/initialSplashHtml.ts`). */
export const INBOX_SPLASH_FAILSAFE_SEC = 5

export const INBOX_SPLASH_SELECTOR = '#nuxt-spa-loading.inbox-spa-splash, #__nuxt-loader .inbox-spa-splash'