/**
 * Specs that CI runs on **both** phone (390×844) and desktop (1366×768) — IB-121.
 */
export const INITIAL_SPLASH_DUAL_VIEWPORT_SPECS = [
  'initial-splash-loader-ib121.spec.ts',
  'initial-splash-failsafe-ib126.spec.ts',
] as const

export function initialSplashSpecRegex() {
  return new RegExp(
    INITIAL_SPLASH_DUAL_VIEWPORT_SPECS.map((f) => f.replace('.', '\\.')).join('|'),
  )
}

export const INITIAL_SPLASH_PHONE_PROJECT = 'initial-splash-phone'
export const INITIAL_SPLASH_DESKTOP_PROJECT = 'initial-splash-desktop'