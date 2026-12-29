/** Min time the ball-in-box splash stays visible (matches `MIN_LOADING_VISIBLE_MS`). */
export const INBOX_INITIAL_SPLASH_MIN_MS = 550

/** Pure-CSS + inline-script auto-dismiss if JS never hydrates (see `shared/initialSplashHtml.ts`). */
export const INBOX_SPLASH_FAILSAFE_SEC = 5

export const INBOX_SPLASH_FAILSAFE_MS = INBOX_SPLASH_FAILSAFE_SEC * 1000

/** Set in inline splash script at parse time; client plugin uses it for min-visible timing. */
export const INBOX_SPLASH_START_GLOBAL = '__INBOX_SPLASH_START_MS__' as const

export const INBOX_SPLASH_SELECTOR = '#nuxt-spa-loading.inbox-spa-splash, #__nuxt-loader .inbox-spa-splash'

export const INBOX_SPLASH_ROOT_SELECTOR = '#__nuxt-loader, #nuxt-spa-loading.inbox-spa-splash'