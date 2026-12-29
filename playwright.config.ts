import { defineConfig, devices } from '@playwright/test'
import { ownerPanelSpecRegex } from './e2e/owner-panel-specs.ts'
import { studentVerifySpecRegex } from './e2e/student-verify-specs.ts'
import { initialSplashSpecRegex } from './e2e/initial-splash-specs.ts'

/** Local macOS 12 cannot install Playwright WebKit — force Chromium+iPhone for smoke. */
const iosTapUseChromium = process.env.IOS_TAP_BROWSER === 'chromium'

const ownerPanelMatch = ownerPanelSpecRegex()
const studentVerifyMatch = studentVerifySpecRegex()
const initialSplashMatch = initialSplashSpecRegex()
const dualViewportIgnore = new RegExp(
  `${ownerPanelMatch.source}|${studentVerifyMatch.source}|${initialSplashMatch.source}`,
)
const iosSafariTaps = /ios-safari-taps\.spec\.ts/
const ownerGuestSheetKeyboard = /owner-guest-sheet-keyboard-ib127\.spec\.ts/

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: [dualViewportIgnore, iosSafariTaps],
    },
    {
      name: 'owner-panel-phone',
      testMatch: ownerPanelMatch,
      use: {
        ...devices['iPhone 13'],
        viewport: { width: 390, height: 844 },
        ...(iosTapUseChromium ? { browserName: 'chromium' as const } : {}),
      },
    },
    {
      name: 'owner-panel-desktop',
      testMatch: ownerPanelMatch,
      use: {
        browserName: 'chromium',
        viewport: { width: 1366, height: 768 },
        deviceScaleFactor: 1,
        isMobile: false,
        hasTouch: false,
      },
    },
    {
      name: 'student-verify-phone',
      testMatch: studentVerifyMatch,
      use: {
        ...devices['iPhone 13'],
        viewport: { width: 390, height: 844 },
        ...(iosTapUseChromium ? { browserName: 'chromium' as const } : {}),
      },
    },
    {
      name: 'student-verify-desktop',
      testMatch: studentVerifyMatch,
      use: {
        browserName: 'chromium',
        viewport: { width: 1366, height: 768 },
        deviceScaleFactor: 1,
        isMobile: false,
        hasTouch: false,
      },
    },
    {
      name: 'initial-splash-phone',
      testMatch: initialSplashMatch,
      use: {
        ...devices['iPhone 13'],
        viewport: { width: 390, height: 844 },
        ...(iosTapUseChromium ? { browserName: 'chromium' as const } : {}),
      },
    },
    {
      name: 'initial-splash-desktop',
      testMatch: initialSplashMatch,
      use: {
        browserName: 'chromium',
        viewport: { width: 1366, height: 768 },
        deviceScaleFactor: 1,
        isMobile: false,
        hasTouch: false,
      },
    },
    {
      name: 'webkit-mobile',
      use: {
        ...devices['iPhone 13'],
        ...(iosTapUseChromium ? { browserName: 'chromium' as const } : {}),
      },
      testMatch: [iosSafariTaps, ownerGuestSheetKeyboard],
    },
  ],
})