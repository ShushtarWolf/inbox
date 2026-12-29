/** Min time the ball-in-box splash stays visible (matches `MIN_LOADING_VISIBLE_MS`). */
export const INBOX_INITIAL_SPLASH_MIN_MS = 550

/** Pure-CSS + inline-script auto-dismiss if JS never hydrates (see `shared/initialSplashHtml.ts`). */
export const INBOX_SPLASH_FAILSAFE_SEC = 5

export const INBOX_SPLASH_FAILSAFE_MS = INBOX_SPLASH_FAILSAFE_SEC * 1000

/** Navigation origin (`performance.timeOrigin`) — failsafe deadline anchor. */
export const INBOX_SPLASH_NAV_GLOBAL = '__INBOX_SPLASH_NAV_MS__' as const

/** Min-visible + legacy readers; equals nav origin once head bootstrap runs. */
export const INBOX_SPLASH_START_GLOBAL = '__INBOX_SPLASH_START_MS__' as const

/** Assert splash is non-blocking by this many ms after navigation (tests allow 500ms slack). */
export const INBOX_SPLASH_NAV_DEADLINE_MS = INBOX_SPLASH_FAILSAFE_MS + 500

export const INBOX_SPLASH_SELECTOR = '#nuxt-spa-loading.inbox-spa-splash, #__nuxt-loader .inbox-spa-splash'

export const INBOX_SPLASH_ROOT_SELECTOR = '#__nuxt-loader, #nuxt-spa-loading.inbox-spa-splash'