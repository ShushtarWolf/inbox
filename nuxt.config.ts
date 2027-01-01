import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { normalizeCompetitionsPilotClubSlug } from './shared/competition'
import { openMatchFillCutoffMinutes, parseOpenMatchClubAllowlist } from './shared/openMatch'
import { PILOT_CLUB_ADDRESS_FA, PILOT_OWNER_NAME } from './shared/pilotClub'
import { getInboxPwaResetHeadScript, getInboxSplashHeadTags } from './shared/initialSplashHead.ts'
import { INBOX_SESSION_MAX_AGE_SEC } from './shared/session.ts'

const externalCalendarModuleDir = fileURLToPath(new URL('./modules/inbox-external-calendar', import.meta.url))

// Bump when modal/sheet keyboard CSS or client bundles must refresh on installed home-screen apps.
const PWA_RESET_VERSION = '74'

const inboxSplashHead = getInboxSplashHeadTags()

const siteUrl = (process.env.NUXT_PUBLIC_SITE_URL || '').replace(/\/$/, '')
const googleRedirectUrl = process.env.NUXT_OAUTH_GOOGLE_REDIRECT_URL || (siteUrl ? `${siteUrl}/auth/google` : '')

export default defineNuxtConfig({
  compatibilityDate: '2025-06-02',
  devtools: { enabled: false },

  // Stale-tab client navigation after deploy: reload immediately on missing route chunks
  // instead of landing on error.vue with a misleading HTTP 500 (IB-28).
  experimental: {
    emitRouteChunkError: 'automatic-immediate',
  },

  alias: {
    '#shared': fileURLToPath(new URL('./shared', import.meta.url)),
  },

  modules: [
    '@nuxtjs/tailwindcss',
    '@nuxtjs/i18n',
    'nuxt-auth-utils',
    '@vite-pwa/nuxt',
    ...(existsSync(externalCalendarModuleDir) ? ['./modules/inbox-external-calendar'] : []),
  ],

  hooks: {
    'nitro:config'(nitroConfig) {
      nitroConfig.handlers = (nitroConfig.handlers || []).filter((entry) => {
        if (typeof entry !== 'object' || !entry || entry.route !== '/api/_auth/session') return true
        if (entry.method !== 'get') return true
        const handlerRef = String(entry.handler ?? '')
        return !handlerRef.includes('nuxt-auth-utils')
      })
    },
  },

  css: ['~/assets/css/main.css'],

  // Reduce FSEvents pressure on macOS (EMFILE crashes were taking the local
  // dev server down). Polling is enabled by scripts/dev-stable.mjs; these
  // ignores still help when running plain `npm run dev`.
  vite: {
    optimizeDeps: {
      exclude: ['heic-to'],
    },
    server: {
      watch: {
        ignored: [
          '**/node_modules/**',
          '**/.git/**',
          '**/.nuxt/**',
          '**/.output/**',
          '**/.inbox-dev/**',
          '**/coverage/**',
          '**/test-results/**',
          '**/playwright-report/**',
        ],
      },
    },
  },

  app: {
    /** Ball-in-box splash until Vue hydrates (matches AppInboxLoader / inbox-loader.svg). */
    spaLoadingTemplate: true,
    head: {
      title: 'inboxs',
      style: [
        {
          key: 'inbox-splash-failsafe',
          textContent: inboxSplashHead.style,
        },
      ],
      script: [
        {
          key: 'inbox-pwa-reset',
          type: 'text/javascript',
          tagPosition: 'head',
          // Before splash bootstrap — stale clients reload before splash can block taps.
          textContent: getInboxPwaResetHeadScript(PWA_RESET_VERSION),
        },
        {
          key: 'inbox-splash-bootstrap',
          type: 'text/javascript',
          tagPosition: 'head',
          textContent: inboxSplashHead.script,
        },
      ],
      link: [
        { rel: 'icon', type: 'image/png', sizes: '64x64', href: '/icons/favicon.png' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/icons/apple-touch-icon.png' },
        // Critical for AppIcon ligatures — without this, slow phones flash "chevron_left".
        {
          rel: 'preload',
          href: '/fonts/material-symbols-rounded-subset.woff2',
          as: 'font',
          type: 'font/woff2',
          crossorigin: 'anonymous',
        },
        {
          rel: 'preload',
          href: '/brand/inbox-loader.svg',
          as: 'image',
          type: 'image/svg+xml',
        },
      ],
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#C41E1E' },
        { name: 'description', content: 'با اینباکس زمین پدل و تنیس را در تهران و ایران آنلاین رزرو کنید؛ سانس‌های آزاد باشگاه‌ها را ببینید و سریع رزرو ثبت کنید.' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
        { name: 'apple-mobile-web-app-title', content: 'inboxs' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { property: 'og:site_name', content: 'inboxs' },
        { property: 'og:locale', content: 'fa_IR' },
        { property: 'og:type', content: 'website' },
        ...(siteUrl
          ? [
              { property: 'og:url', content: siteUrl },
              { property: 'og:title', content: 'رزرو آنلاین زمین پدل و تنیس در تهران | اینباکس' },
              { property: 'og:description', content: 'با اینباکس زمین پدل و تنیس را در تهران و ایران آنلاین رزرو کنید؛ سانس‌های آزاد باشگاه‌ها را ببینید و سریع رزرو ثبت کنید.' },
              { property: 'og:image', content: `${siteUrl}/hero/tennis-court.jpg` },
              { name: 'twitter:card', content: 'summary_large_image' },
              { name: 'twitter:title', content: 'رزرو آنلاین زمین پدل و تنیس در تهران | اینباکس' },
              { name: 'twitter:description', content: 'با اینباکس زمین پدل و تنیس را در تهران و ایران آنلاین رزرو کنید؛ سانس‌های آزاد باشگاه‌ها را ببینید و سریع رزرو ثبت کنید.' },
              { name: 'twitter:image', content: `${siteUrl}/hero/tennis-court.jpg` },
            ]
          : [
              { name: 'twitter:card', content: 'summary_large_image' },
            ]),
      ],
    },
  },

  i18n: {
    // FA-only product. Files live in `i18n/locales` (module default layout).
    restructureDir: 'i18n',
    langDir: 'locales',
    locales: [
      { code: 'fa', language: 'fa-IR', name: 'فارسی', dir: 'rtl', file: 'fa.json' },
    ],
    defaultLocale: 'fa',
    strategy: 'no_prefix',
    detectBrowserLanguage: false,
    // Messages are always lazy in v10; preload keeps them present on first paint
    // so `t()` can never fall back to rendering raw key paths.
    experimental: { preload: true },
  },

  routeRules: {
    '/**': {
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        'X-Frame-Options': 'SAMEORIGIN',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      },
    },
    '/_nuxt/**': {
      headers: {
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    },
    '/api/**': {
      cors: true,
    },
  },

  pwa: {
    disable: process.env.NUXT_PUBLIC_ENABLE_PWA !== 'true',
    minify: false,
    registerType: 'autoUpdate',
    // PWA stays off unless NUXT_PUBLIC_ENABLE_PWA=true; FA copy ready when enabled.
    manifest: {
      id: '/',
      name: 'inboxs — رزرو زمین',
      short_name: 'inboxs',
      description: 'پدل و تنیس — رزرو زمین و باشگاه در inboxs',
      lang: 'fa',
      dir: 'rtl',
      theme_color: '#C41E1E',
      background_color: '#F4EFE9',
      display: 'standalone',
      display_override: ['standalone', 'minimal-ui'],
      orientation: 'portrait',
      scope: '/',
      start_url: '/',
      categories: ['sports', 'lifestyle'],
      icons: [
        { src: '/icons/favicon.png', sizes: '64x64', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    workbox: {
      mode: process.env.NODE_ENV === 'production' ? 'production' : 'development',
      navigateFallback: '/offline',
      navigateFallbackDenylist: [/^\/api\//],
      globPatterns: ['**/*.{js,css,svg,png,ico,woff2}'],
      globIgnores: ['**/videos/**', '**/planning/**'],
      maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      cleanupOutdatedCaches: true,
      skipWaiting: true,
      clientsClaim: true,
    },
    // Production Liara: no active SW (`/sw.js` 404). Cache bust = hashed `_nuxt/*` + head
    // `inbox-sw-reset` (purges legacy SW + Cache Storage when version bumps).
    client: {
      installPrompt: false,
      register: false,
    } as { installPrompt?: boolean | string },
    devOptions: { enabled: process.env.NUXT_PUBLIC_ENABLE_PWA === 'true' },
  },

  defaults: {
    nuxtLink: {
      prefetchOn: { visibility: false, interaction: true },
    },
  },

  nitro: {
    // Vitest *.it.ts / *.test.ts under server/ are not HTTP handlers (IB-119 desk SMS IT lived in api/).
    ignore: ['**/*.test.ts', '**/*.it.ts'],
    compressPublicAssets: { gzip: true, brotli: false },
    storage: {
      cache: { driver: 'memory' },
      ...(process.env.REDIS_URL
        ? { redis: { driver: 'redis', url: process.env.REDIS_URL } }
        : {}),
    },
  },

  runtimeConfig: {
    oauth: {
      google: {
        clientId: process.env.NUXT_OAUTH_GOOGLE_CLIENT_ID || '',
        clientSecret: process.env.NUXT_OAUTH_GOOGLE_CLIENT_SECRET || '',
        redirectURL: googleRedirectUrl,
      },
    },
    public: {
      // Used at runtime for OAuth redirect fallback and email/sitemap links.
      siteUrl: siteUrl || process.env.NUXT_PUBLIC_SITE_URL || '',
      enablePwa: process.env.NUXT_PUBLIC_ENABLE_PWA === 'true',
      // Behnaz pilot: hide coach discovery/register UX (coach model + APIs stay).
      // Prefer PILOT_NO_COACH on Liara; NUXT_PUBLIC_ also works. Nitro plugin syncs at runtime.
      pilotNoCoach:
        process.env.NUXT_PUBLIC_PILOT_NO_COACH === 'true'
        || process.env.PILOT_NO_COACH === 'true',
      // Competition pilot: off by default; optional single-club slug when enabled.
      competitionsEnabled:
        process.env.NUXT_PUBLIC_COMPETITIONS_ENABLED === 'true'
        || process.env.COMPETITIONS_ENABLED === 'true',
      competitionsPilotClubSlug:
        normalizeCompetitionsPilotClubSlug(
          process.env.NUXT_PUBLIC_COMPETITIONS_PILOT_CLUB_SLUG
          || process.env.COMPETITIONS_PILOT_CLUB_SLUG
          || '',
        ) || '',
      // Owner «کارکنان» nav + /owner/workers page only — settings staff blocks always on. Default off.
      ownerStaffEnabled:
        process.env.NUXT_PUBLIC_OWNER_STAFF_ENABLED === 'true'
        || process.env.OWNER_STAFF_ENABLED === 'true',
      // Class packages (owner + coach create). Default off; independent of recurring desk reserve.
      packagesEnabled:
        process.env.NUXT_PUBLIC_PACKAGES_ENABLED === 'true'
        || process.env.PACKAGES_ENABLED === 'true',
      // Season/package recurring desk reserve. Default off; set on Liara to unlock calendar sheets.
      recurringReserveEnabled:
        process.env.NUXT_PUBLIC_RECURRING_RESERVE_ENABLED === 'true'
        || process.env.RECURRING_RESERVE_ENABLED === 'true',
      // Athlete "repeat this slot weekly" on club confirm. Default off; independent of desk/packages.
      athleteSeasonEnabled:
        process.env.NUXT_PUBLIC_ATHLETE_SEASON_ENABLED === 'true'
        || process.env.ATHLETE_SEASON_ENABLED === 'true',
      openMatchEnabled:
        process.env.NUXT_PUBLIC_OPEN_MATCH_ENABLED === 'true'
        || process.env.OPEN_MATCH_ENABLED === 'true',
      // HOST_PAYS-only pilot default; set true to unlock SPLIT_ONLINE create/browse UI.
      openMatchSplitEnabled:
        process.env.NUXT_PUBLIC_OPEN_MATCH_SPLIT_ENABLED === 'true'
        || process.env.OPEN_MATCH_SPLIT_ENABLED === 'true',
      openMatchFillCutoffMinutes: openMatchFillCutoffMinutes(process.env),
      openMatchClubAllowlist: parseOpenMatchClubAllowlist(process.env),
      // Prefer PAYMENTS_MODE on Liara; NUXT_PUBLIC_PAYMENTS_MODE also works (runtime sync).
      paymentsMode:
        process.env.NUXT_PUBLIC_PAYMENTS_MODE
        || process.env.PAYMENTS_MODE
        || 'pay_at_club',
      // Iran MVP: Google OAuth is hidden from product UI (phone OTP is primary).
      // Keep false even if OAuth env is set; routes remain fail-closed when unset.
      googleAuthEnabled: false,
      sentryDsn: process.env.SENTRY_DSN || '',
      sentryEnvironment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
      sentryRelease: process.env.GIT_COMMIT_SHA || process.env.GITHUB_SHA || '',
      // Microsoft Clarity (session replay / heatmaps). Set on Liara only; client plugin loads in production.
      clarityId: process.env.NUXT_PUBLIC_CLARITY_ID || '',
      // Public contact details for Enamad / legal pages (override on Liara as needed).
      contactAddress: process.env.NUXT_PUBLIC_CONTACT_ADDRESS || PILOT_CLUB_ADDRESS_FA,
      contactLandline: process.env.NUXT_PUBLIC_CONTACT_LANDLINE || '',
      contactMobile: process.env.NUXT_PUBLIC_CONTACT_MOBILE || '09124777927',
      contactEmail: process.env.NUXT_PUBLIC_CONTACT_EMAIL || 'info@inboxs.ir',
      contactOwnerName: process.env.NUXT_PUBLIC_CONTACT_OWNER_NAME || PILOT_OWNER_NAME,
      contactPostalCode: process.env.NUXT_PUBLIC_CONTACT_POSTAL_CODE || '',
      // Enamad post-signup: set these on Liara without a code change.
      enamadMetaContent: process.env.NUXT_PUBLIC_ENAMAD_META_CONTENT || '',
      enamadVerifyFile: process.env.NUXT_PUBLIC_ENAMAD_VERIFY_FILE || '',
      enamadTitleOverride: process.env.NUXT_PUBLIC_ENAMAD_TITLE_OVERRIDE || '',
      enamadId: process.env.NUXT_PUBLIC_ENAMAD_ID || '',
      enamadCode: process.env.NUXT_PUBLIC_ENAMAD_CODE || '',
    },
    session: {
      name: 'inbox-session',
      password: process.env.NUXT_SESSION_PASSWORD || 'inbox-demo-session-password-change-me',
      // Persistent cookie (not a browser “session” cookie). iOS Safari / home-screen PWA drops session cookies when the process ends.
      maxAge: INBOX_SESSION_MAX_AGE_SEC,
      // Declared so CI can set NUXT_SESSION_COOKIE_SECURE=false: Playwright WebKit drops Secure cookies on http://127.0.0.1.
      cookie: {
        sameSite: 'lax',
        secure: process.env.NUXT_SESSION_COOKIE_SECURE !== 'false',
      },
    },
  },
})
