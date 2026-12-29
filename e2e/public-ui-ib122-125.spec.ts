import { test, expect, type Page } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const MOBILE = { width: 390, height: 844 }
const DESKTOP = { width: 1366, height: 768 }

const MAP_COORDS_CLUB = 'padel-zone-tehran'
const MAP_COORDS_LAT = '35.805'
const MAP_NO_COORDS_CLUB = 'e2e-map-no-coords'

async function expectNoRawLinkLigature(page: Page) {
  const social = page.locator('.canva-club-social')
  if (!(await social.count())) return
  await expect(social.getByText(/^LINK$/i)).toHaveCount(0)
  await expect(social.locator('.club-social-link-icon svg').first()).toBeVisible()
}

for (const viewport of [MOBILE, DESKTOP] as const) {
  test.describe(`public UI IB-122–125 @ ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport })

    test('IB-122 club social links use icons and captions (no LINK ligature)', async ({ page, request }) => {
      const apiClub = await request.get('/api/clubs/padel-zone-tehran')
      expect(apiClub.ok()).toBeTruthy()
      const club = await apiClub.json() as { instagram?: string | null }
      await page.goto('/clubs/padel-zone-tehran', { waitUntil: 'load' })
      await expect(page.locator('.canva-club-social')).toBeVisible({ timeout: 30_000 })
      await expectNoRawLinkLigature(page)
      if (club.instagram) {
        await expect(page.locator('.canva-club-social-link-caption', { hasText: '@' }).first()).toBeVisible()
      }
      const whatsappRow = page.locator('.canva-club-social-link').filter({ hasText: 'واتساپ' })
      if (await whatsappRow.count()) {
        await expect(whatsappRow.locator('.canva-club-social-link-caption')).toHaveCount(0)
      }
    })

    test('IB-123a open-map uses OSM pin when club has lat/lng', async ({ page }) => {
      await page.goto(`/clubs/${MAP_COORDS_CLUB}`, { waitUntil: 'load' })
      const openMap = page.getByRole('link', { name: 'باز کردن نقشه' })
      await expect(openMap).toBeVisible({ timeout: 60_000 })
      const href = await openMap.getAttribute('href')
      expect(href).toMatch(new RegExp(`mlat=${MAP_COORDS_LAT}`))
      expect(href).not.toMatch(/google\.com\/maps\/search/)
    })

    test('IB-123b open-map uses Google Maps when club has no coordinates', async ({ page, request }) => {
      const probe = await request.get(`/api/clubs/${MAP_NO_COORDS_CLUB}`)
      expect(probe.ok(), `seeded club ${MAP_NO_COORDS_CLUB} required (CI db:seed)`).toBeTruthy()
      await page.goto(`/clubs/${MAP_NO_COORDS_CLUB}`, { waitUntil: 'load' })
      const openMap = page.getByRole('link', { name: 'باز کردن نقشه' })
      await expect(openMap).toBeVisible({ timeout: 60_000 })
      const href = await openMap.getAttribute('href')
      expect(href).toMatch(/^https:\/\/www\.google\.com\/maps\/search/)
      expect(href).not.toMatch(/openstreetmap\.org/)
      expect(decodeURIComponent(href || '')).toContain('دانشگاه علم و صنعت')
    })

    test('IB-124 footer enamad badge loads from same-origin proxy', async ({ page, request }) => {
      const logoRes = await request.get('/enamad/logo', {
        failOnStatusCode: false,
        headers: { 'Accept-Encoding': 'identity' },
      })
      expect(
        logoRes.ok(),
        `Enamad proxy must return image (status ${logoRes.status()}); set NUXT_PUBLIC_ENAMAD_ID/CODE in CI e2e`,
      ).toBeTruthy()
      expect(logoRes.headers()['content-type'] || '').toMatch(/^image\//)
      const logoBody = await logoRes.body()
      expect(logoBody.byteLength).toBeGreaterThan(50)

      await page.goto('/about', { waitUntil: 'load' })
      const badgeLink = page.locator('a.enamad-badge')
      await expect(badgeLink).toBeVisible()
      await expect(badgeLink).toHaveAttribute('href', /trustseal\.enamad\.ir/)
      const img = badgeLink.locator('img')
      await expect(img).toBeVisible()
      await expect(img).toHaveAttribute('src', /\/enamad\/logo/)
      await expect(img).toHaveAttribute('code', /.+/ )
      const naturalWidth = await img.evaluate((el: HTMLImageElement) => el.naturalWidth)
      expect(naturalWidth).toBeGreaterThan(0)
    })

    test('IB-124b footer trust badge fallback when upstream unavailable', async ({ page, context, request }) => {
      const bundledRes = await request.get('/enamad/fallback-badge.png')
      expect(bundledRes.ok(), 'bundled fallback asset must ship under public/enamad').toBeTruthy()
      const bundledBody = await bundledRes.body()
      expect(bundledBody.byteLength).toBeGreaterThan(500)

      // Same bytes the server serves at /enamad/logo when upstream is down and cache is cold.
      await context.route('**/enamad/logo**', route =>
        route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: bundledBody,
          headers: { 'X-Enamad-Logo-Source': 'bundled' },
        }),
      )

      await page.goto('/about', { waitUntil: 'load' })
      const badgeLink = page.locator('a.enamad-badge')
      const img = badgeLink.locator('img')
      await img.scrollIntoViewIfNeeded()
      await expect(badgeLink).toBeVisible()
      await expect(img).toBeVisible()
      await expect(img).toHaveAttribute('src', /\/enamad\/logo/)
      await expect.poll(async () =>
        img.evaluate((el: HTMLImageElement) => el.naturalWidth),
      ).toBeGreaterThan(0)

      const footer = page.locator('.canva-public-footer')
      await footer.scrollIntoViewIfNeeded()
      await footer.screenshot({
        path: `/opt/cursor/artifacts/ib124-enamad-fallback-footer-${viewport.width}x${viewport.height}.png`,
      })
    })

    test('IB-125 mobile greeting shows role in parentheses', async ({ page }) => {
      test.skip(viewport.width > 430, 'Greeting chrome is phone-only (CanvaPublicChrome)')
      await loginAthleteViaApi(page)
      await page.goto('/', { waitUntil: 'load' })
      const greeting = page.locator('a.canva-home-greeting')
      await expect(greeting).toBeVisible({ timeout: 20_000 })
      await expect(greeting.locator('.canva-home-greeting-role')).toHaveText(/\(.+\)/)
      const text = (await greeting.textContent()) || ''
      expect(text).not.toMatch(/\s·\s/)
      expect(text).toMatch(/سلام،/)
    })
  })
}