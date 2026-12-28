import { test, expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'
import { loginCoachWithPassword } from './helpers/coach-password-login.ts'

/** Matches production inboxs.ir: coach + competitions tabs on public nav (ci-e2e defaults). */
const LIVE_PUBLIC_BOTTOM_NAV_ITEMS = 6

type BottomNavMetrics = {
  height: number
  scrollMode: boolean
  itemCount: number
  clippedLabels: string[]
  stackedVertically: boolean
}

function bottomNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'ناوبری اصلی پایین' })
}

async function readBottomNavMetrics(page: Page): Promise<BottomNavMetrics> {
  const nav = bottomNav(page)
  await expect(nav, 'bottom nav must be visible on signed-in phone routes').toBeVisible({ timeout: 30_000 })
  return nav.evaluate((el) => {
    const items = [...el.querySelectorAll('a, button')].map((item) => {
      const rect = item.getBoundingClientRect()
      const label = (item.textContent || '').trim()
      const clipped = rect.left < -1 || rect.right > window.innerWidth + 1
      return { label, clipped, top: Math.round(rect.top) }
    })
    const tops = new Set(items.map((i) => i.top))
    return {
      height: Math.round(el.getBoundingClientRect().height),
      scrollMode: !!el.querySelector('.inline-flex'),
      itemCount: items.length,
      clippedLabels: items.filter((i) => i.clipped).map((i) => i.label),
      stackedVertically: tops.size > 1,
    }
  })
}

async function attachNavScreenshot(page: Page, testInfo: TestInfo, name: string) {
  const nav = bottomNav(page)
  await expect(nav).toBeVisible()
  const box = await nav.boundingBox()
  if (!box) throw new Error('bottom nav bounding box missing')
  await testInfo.attach(name, {
    body: await page.screenshot({
      clip: { x: box.x, y: box.y, width: box.width, height: box.height },
    }),
    contentType: 'image/png',
  })
}

function assertNotStacked(metrics: BottomNavMetrics, context: string) {
  expect(metrics.stackedVertically, `${context}: tabs must stay in one horizontal row`).toBe(false)
}

async function assertPublicProductNav(metrics: BottomNavMetrics, width: number) {
  expect(
    metrics.itemCount,
    'IB-120 public nav needs PILOT_NO_COACH=false and COMPETITIONS_ENABLED=true (see scripts/ci-e2e.mjs)',
  ).toBe(LIVE_PUBLIC_BOTTOM_NAV_ITEMS)
  expect(metrics.scrollMode, `public nav must not scroll at ${width}px`).toBe(false)
  expect(metrics.clippedLabels, `tabs must not clip at ${width}px`).toEqual([])
  assertNotStacked(metrics, `public nav at ${width}px`)
}

async function assertCoachOverflowNav(metrics: BottomNavMetrics) {
  expect(metrics.itemCount, 'coach shell should expose more than six bottom tabs').toBeGreaterThan(6)
  expect(metrics.scrollMode, 'coach nav must use horizontal scroll, not a broken grid').toBe(true)
  assertNotStacked(metrics, 'coach nav')
}

async function topNavHeight(page: Page): Promise<number> {
  const topNav = page.getByRole('navigation', { name: 'ناوبری اصلی بالا' })
  await expect(topNav).toBeVisible({ timeout: 30_000 })
  return topNav.evaluate((el) => Math.round(el.getBoundingClientRect().height))
}

const mobileWidths = [390, 360] as const

test.describe('IB-120 bottom nav stability', () => {
  test.setTimeout(240_000)

  test('public: tap home → clubs → greeting hub at live six-tab config', async ({ page }, testInfo) => {
    await loginAthleteViaApi(page)

    let publicBarHeight = 0

    for (const width of mobileWidths) {
      await page.setViewportSize({ width, height: 844 })

      await page.goto('/')
      await expect(page.locator('.home-m3')).toBeVisible({ timeout: 60_000 })
      const home = await readBottomNavMetrics(page)
      await assertPublicProductNav(home, width)
      publicBarHeight = home.height

      await bottomNav(page).getByRole('link', { name: 'باشگاه‌ها', exact: true }).click()
      await expect(page).toHaveURL(/\/clubs/)
      await expect(page.locator('.canva-clubs-chip-row, .canva-clubs-section-head').first()).toBeVisible({
        timeout: 60_000,
      })

      const clubs = await readBottomNavMetrics(page)
      await assertPublicProductNav(clubs, width)
      expect(Math.abs(clubs.height - publicBarHeight)).toBeLessThanOrEqual(2)

      if (width === 390) {
        await attachNavScreenshot(page, testInfo, `ib-120-six-tab-clubs-${width}px`)
      }

      await page.goto('/')
      await expect(page.locator('.home-m3')).toBeVisible({ timeout: 60_000 })
      await page.locator('.canva-home-login').first().click()
      await expect(page).toHaveURL(/\/athlete(\/home)?\/?$/, { timeout: 60_000 })

      const athlete = await readBottomNavMetrics(page)
      expect(athlete.scrollMode).toBe(false)
      expect(athlete.clippedLabels).toEqual([])
      assertNotStacked(athlete, 'athlete hub')
      expect(Math.abs(athlete.height - publicBarHeight)).toBeLessThanOrEqual(2)
    }

    await page.setViewportSize({ width: 1366, height: 768 })
    await page.goto('/')
    await expect(page.locator('.home-m3')).toBeVisible({ timeout: 60_000 })
    const homeTop = await topNavHeight(page)
    await page.goto('/clubs')
    await expect(page.locator('.canva-clubs-chip-row, .canva-clubs-section-head').first()).toBeVisible({
      timeout: 60_000,
    })
    const clubsTop = await topNavHeight(page)
    expect(clubsTop).toBe(homeTop)
    await expect(bottomNav(page)).toBeHidden()
  })

  test('coach dashboard: overflow bottom nav stays horizontal (mobile + desktop shell)', async ({ page }, testInfo) => {
    await loginCoachWithPassword(page)

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/coach/schedule')
    await expect(page).toHaveURL(/\/coach\/schedule/)

    const coachMobile = await readBottomNavMetrics(page)
    await assertCoachOverflowNav(coachMobile)
    await attachNavScreenshot(page, testInfo, 'ib-120-coach-overflow-nav-390px')

    await page.setViewportSize({ width: 1366, height: 768 })
    await page.reload()
    await expect(page).toHaveURL(/\/coach\/schedule/)
    await expect(bottomNav(page)).toBeHidden()
    await expect(page.locator('main')).toBeVisible()
    await expect(page.getByRole('link', { name: 'برنامه', exact: true }).first()).toBeVisible()
  })
})