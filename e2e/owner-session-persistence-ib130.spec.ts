import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import {
  expectPersistentOwnerAuthCookies,
  gotoOwnerCalendarPage,
  loginOwnerPassword,
  waitForOwnerAuthHydrated,
} from './helpers/owner-panel.ts'

/** Playwright API context (not in-page fetch) — WebKit phone rejects evaluate+fetch early. */
async function expectAnonymousSessionProbesNoSetCookie(page: Page) {
  for (const path of ['/api/auth/me', '/api/_auth/session'] as const) {
    const res = await page.request.get(path, {
      headers: path === '/api/_auth/session' ? { accept: 'application/json' } : undefined,
    })
    expect(res.ok(), `${path} should respond`).toBeTruthy()
    expect(res.headers()['set-cookie'], `${path} must not Set-Cookie`).toBeFalsy()
  }
}

test.describe('owner session persistence (IB-130)', () => {
  test('logged-out visitor browsing does not receive inbox-session', async ({ browser }) => {
    // Fresh context per route — WebKit phone can redirect /clubs → / when PWA reset races navigation.
    for (const path of ['/', '/clubs'] as const) {
      const context = await browser.newContext()
      const page = await context.newPage()
      await page.goto(path, { waitUntil: 'domcontentloaded' })
      await expectAnonymousSessionProbesNoSetCookie(page)
      const cookies = await context.cookies()
      expect(cookies.some((c) => c.name === 'inbox-session')).toBe(false)
      await context.close()
    }
  })

  test('reload and new tab keep owner calendar after API login', async ({ page, context }) => {
    await loginOwnerPassword(page)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForURL(/\/owner\/calendar/, { timeout: 25_000 })
    await waitForOwnerAuthHydrated(page)
    await expect(page).toHaveURL(/\/owner\/calendar/)
    await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 25_000 })

    const second = await context.newPage()
    await second.goto('/owner/calendar', { waitUntil: 'domcontentloaded' })
    await waitForOwnerAuthHydrated(second)
    await expect(second).toHaveURL(/\/owner\/calendar/)
    await expect(second.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 25_000 })
    await second.close()
  })

  test('transient 502 on an owner API does not redirect to login', async ({ page }) => {
    await loginOwnerPassword(page)
    let failOnce = true
    await page.route('**/api/owner/sms-status', async (route) => {
      if (failOnce) {
        failOnce = false
        await route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":true}' })
        return
      }
      await route.continue()
    })
    await gotoOwnerCalendarPage(page)
    await page.waitForTimeout(800)
    await expect(page).toHaveURL(/\/owner\/calendar/)
    await expect(page).not.toHaveURL(/\/login/)
  })

  test('login and club switch set ~30-day inbox-session and owner_club_id', async ({ page, context }) => {
    await loginOwnerPassword(page)
    await page.goto('/owner/settings', { waitUntil: 'domcontentloaded' })
    await waitForOwnerAuthHydrated(page)

    const switcher = page.locator('#owner-club-switcher')
    const switcherVisible = await switcher.isVisible().catch(() => false)
    if (switcherVisible) {
      const optionValues = await switcher.locator('option').evaluateAll((nodes) =>
        nodes.map((n) => (n as HTMLOptionElement).value).filter(Boolean),
      )
      expect(optionValues.length).toBeGreaterThan(0)
      const current = await switcher.inputValue()
      const targetClub = optionValues.find((id) => id !== current) || optionValues[0]!
      const switchDone = page.waitForResponse(
        (r) => r.url().includes('/api/owner/clubs/switch') && r.ok(),
      )
      await switcher.selectOption(targetClub)
      await switchDone
    } else {
      const clubId = (await context.cookies()).find((c) => c.name === 'owner_club_id')?.value
      expect(clubId, 'owner_club_id after login').toBeTruthy()
      const switchRes = await page.request.post('/api/owner/clubs/switch', { data: { clubId } })
      expect(switchRes.ok(), await switchRes.text()).toBeTruthy()
    }

    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForOwnerAuthHydrated(page)
    await expectPersistentOwnerAuthCookies(context)
  })

  test('stray 401 while /api/auth/me still valid does not kick owner to login', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.route('**/api/owner/sms-status', async (route) => {
      await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' })
    })
    await page.goto('/owner/support', { waitUntil: 'domcontentloaded' })
    await waitForOwnerAuthHydrated(page)
    await page.waitForTimeout(600)
    await expect(page).not.toHaveURL(/\/login/)
    await expect(page.locator('main')).toBeVisible()
  })
})