/** Min time the ball-in-box splash stays visible (matches `MIN_LOADING_VISIBLE_MS`). */
export const INBOX_INITIAL_SPLASH_MIN_MS = 550

/** Pure-CSS + inline-script auto-dismiss if JS never hydrates (see `shared/initialSplashHtml.ts`). */
export const INBOX_SPLASH_FAILSAFE_SEC = 5

export const INBOX_SPLASH_FAILSAFE_MS = INBOX_SPLASH_FAILSAFE_SEC * 1000

/** Navigation origin (`performance.timeOrigin`) — failsafe deadline anchor. */
export const INBOX_SPLASH_NAV_GLOBAL = '__INBOX_SPLASH_NAV_MS__' as const

/** First full navigation in this tab (`sessionStorage`), survives PWA reset reload. */
export const INBOX_SPLASH_SESSION_NAV_KEY = 'inbox-splash-first-nav-ms' as const

/** Set before PWA reset `location.reload()` — next load skips painting the splash. */
export const INBOX_SPLASH_SKIP_PWA_RELOAD_KEY = 'inbox-splash-skip-pwa-reload' as const

/** First document while stale PWA reset is purging SW — do not paint a blocking splash. */
export const INBOX_PWA_RESET_IN_FLIGHT_KEY = 'inbox-pwa-reset-in-flight' as const

/** Min-visible + legacy readers; equals nav origin once head bootstrap runs. */
export const INBOX_SPLASH_START_GLOBAL = '__INBOX_SPLASH_START_MS__' as const

/** Assert splash is non-blocking by this many ms after navigation (tests allow 500ms slack). */
export const INBOX_SPLASH_NAV_DEADLINE_MS = INBOX_SPLASH_FAILSAFE_MS + 500

export const INBOX_SPLASH_SELECTOR = '#nuxt-spa-loading.inbox-spa-splash, #__nuxt-loader .inbox-spa-splash'

export const INBOX_SPLASH_ROOT_SELECTOR = '#__nuxt-loader, #nuxt-spa-loading.inbox-spa-splash'