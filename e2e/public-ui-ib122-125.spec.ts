import { test, expect, type Page } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const MOBILE = { width: 390, height: 844 }
const DESKTOP = { width: 1366, height: 768 }

/** Seed club with lat/lng (prisma/seed.ts CLUBS). */
const MAP_CLUB_SLUG = 'padel-zone-tehran'
const MAP_CLUB_LAT = '35.805'

async function expectNoRawLinkLigature(page: Page) {
  const social = page.locator('.canva-club-social')
  if (!(await social.count())) return
  await expect(social.getByText(/^LINK$/i)).toHaveCount(0)
  await expect(social.locator('.club-social-link-icon svg').first()).toBeVisible()
}

for (const viewport of [MOBILE, DESKTOP] as const) {
  test.describe(`public UI IB-122–125 @ ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport })

    test('IB-122 club social links use icons and captions, not LINK ligature', async ({ page }) => {
      await page.goto('/clubs/padel-zone-tehran', { waitUntil: 'load' })
      await expect(page.locator('.canva-club-social')).toBeVisible({ timeout: 30_000 })
      await expectNoRawLinkLigature(page)
      const caption = page.locator('.canva-club-social-link-caption').first()
      if (await caption.count()) {
        await expect(caption).toContainText(/@|\+|\d/)
      }
    })

    test('IB-123 open-map uses coordinate pin when club has lat/lng', async ({ page }) => {
      await page.goto(`/clubs/${MAP_CLUB_SLUG}`, { waitUntil: 'load' })
      const openMap = page.getByRole('link', { name: 'باز کردن نقشه' })
      await expect(openMap).toBeVisible({ timeout: 60_000 })
      const href = await openMap.getAttribute('href')
      expect(href).toMatch(new RegExp(`mlat=${MAP_CLUB_LAT}`))
      expect(href).not.toMatch(/search\?query=/)
    })

    test('IB-124 footer enamad uses same-origin badge proxy when configured', async ({ page }) => {
      await page.goto('/about', { waitUntil: 'load' })
      const badgeLink = page.locator('a.enamad-badge')
      if (!(await badgeLink.count())) {
        test.skip(true, 'Enamad env not configured in this environment')
      }
      await expect(badgeLink).toBeVisible()
      await expect(badgeLink).toHaveAttribute('href', /trustseal\.enamad\.ir/)
      const img = badgeLink.locator('img')
      await expect(img).toHaveAttribute('src', /\/enamad\/logo/)
    })

    test('IB-125 mobile greeting omits middle dot before role', async ({ page }) => {
      test.skip(viewport.width > 430, 'Greeting chrome is phone-only (CanvaPublicChrome)')
      await loginAthleteViaApi(page)
      await page.goto('/', { waitUntil: 'load' })
      const greeting = page.locator('a.canva-home-login-soft')
      await expect(greeting).toBeVisible({ timeout: 20_000 })
      const text = (await greeting.textContent())?.trim() || ''
      expect(text).not.toMatch(/\s·\s/)
      expect(text).toMatch(/سلام،/)
      expect(text).toMatch(/ورزشکار/)
    })
  })
}