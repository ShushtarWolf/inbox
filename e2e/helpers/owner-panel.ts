import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { INBOX_SESSION_MAX_AGE_SEC } from '../../shared/session.ts'

export const OWNER_PANEL_PHONE_PROJECT = 'owner-panel-phone'
export const OWNER_PANEL_DESKTOP_PROJECT = 'owner-panel-desktop'

export function isOwnerPanelPhoneProject() {
  return test.info().project.name === OWNER_PANEL_PHONE_PROJECT
}

export function isOwnerPanelDesktopProject() {
  return test.info().project.name === OWNER_PANEL_DESKTOP_PROJECT
}

/** Idempotent owner calendar load — tolerates IB-114 cookie sync racing a second navigation. */
export async function gotoOwnerCalendarPage(page: Page) {
  if (page.url().includes('/owner/calendar')) {
    await waitForOwnerAuthHydrated(page)
    await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 25_000 })
    return
  }
  try {
    await page.goto('/owner/calendar', { waitUntil: 'domcontentloaded' })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!message.includes('interrupted')) throw error
  }
  await page.waitForURL(/\/owner\/calendar/, { timeout: 20_000 })
  await waitForOwnerAuthHydrated(page)
  await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 25_000 })
}

export function isOwnerPhoneWidth(page?: Page) {
  if (isOwnerPanelPhoneProject()) return true
  if (isOwnerPanelDesktopProject()) return false
  const fromPage = page?.viewportSize()?.width
  const fromProject = test.info().project.use.viewport?.width
  const w = fromPage ?? fromProject ?? 0
  return w > 0 && w <= 430
}

export async function loginOwnerPassword(page: Page) {
  let lastStatus = 0
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = await page.request.post('/api/auth/login', {
      data: { email: 'owner@inbox.local', password: 'demo1234' },
    })
    lastStatus = res.status()
    if (res.ok()) {
      await gotoOwnerCalendarPage(page)
      return
    }
    if (lastStatus === 429 && attempt < 9) {
      await page.waitForTimeout(800 * (attempt + 1))
      continue
    }
    break
  }
  expect(false, `owner login failed: ${lastStatus}`).toBeTruthy()
}

const PERSISTENT_COOKIE_DAYS = INBOX_SESSION_MAX_AGE_SEC / 86_400

/** Both auth cookies must carry ~30d Max-Age (not browser session cookies). */
export async function expectPersistentOwnerAuthCookies(context: BrowserContext) {
  const cookies = await context.cookies()
  for (const name of ['inbox-session', 'owner_club_id'] as const) {
    const row = cookies.find((c) => c.name === name)
    expect(row, `missing ${name}`).toBeTruthy()
    expect(row!.expires, `${name} must have Expires`).toBeGreaterThan(0)
    const secondsLeft = row!.expires - Date.now() / 1000
    expect(secondsLeft, `${name} seconds left`).toBeGreaterThan((PERSISTENT_COOKIE_DAYS - 5) * 86_400)
    expect(secondsLeft, `${name} seconds left`).toBeLessThan((PERSISTENT_COOKIE_DAYS + 2) * 86_400)
  }
}

/** API login does not hydrate Vue; wait for `/api/auth/me` on owner pages before tapping chrome. */
export async function waitForOwnerAuthHydrated(page: Page) {
  await page
    .waitForResponse(
      (r) => r.url().includes('/api/auth/me') && r.ok(),
      { timeout: 20_000 },
    )
    .catch(() => {})
  await page.waitForLoadState('networkidle').catch(() => {})
}

/** Hero avatar on phone; `.sot-rclubpill` in desktop rtop header. */
export async function openOwnerAccountDrawer(page: Page) {
  await waitForOwnerAuthHydrated(page)
  if (!isOwnerPhoneWidth(page)) {
    const pill = page.locator('.sot-rtop button.sot-rclubpill')
    await expect(pill).toBeVisible({ timeout: 15_000 })
    await expect(pill).toHaveAttribute('aria-expanded', 'false', { timeout: 10_000 })
    await pill.click()
  } else {
    const avatar = page.locator('.canva-photo-hero-top .canva-owner-avatar')
    await expect(avatar).toBeVisible({ timeout: 15_000 })
    await avatar.click()
  }
  await expect(page.locator('[data-account-drawer-overlay]')).toBeVisible({ timeout: 10_000 })
}

/** Open owner «بیشتر» on phone; on desktop use ?more=1 (no bottom tab). */
export async function openOwnerMoreSheet(page: Page) {
  await waitForOwnerAuthHydrated(page)
  if (!isOwnerPhoneWidth(page)) {
    await page.goto('/owner/calendar?more=1')
    await page.waitForURL(/\/owner\/calendar/)
  } else {
    const moreTab = page.getByRole('button', { name: 'بیشتر', exact: true })
    await expect(moreTab).toBeVisible({ timeout: 15_000 })
    await moreTab.click()
  }
  await expect(page.locator('.canva-more-tile').first()).toBeVisible({ timeout: 15_000 })
}

/** Bottom nav finance tab exists only on phone width. */
export async function gotoOwnerFinance(page: Page) {
  if (!isOwnerPhoneWidth(page)) {
    await page.locator('aside nav').getByRole('link', { name: 'مالی', exact: true }).click()
  } else {
    await page.getByRole('link', { name: 'مالی', exact: true }).click()
  }
  await page.waitForURL(/\/owner\/finance/, { timeout: 15_000 })
}