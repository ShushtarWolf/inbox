import { test, expect, type Page } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

type BottomNavMetrics = {
  height: number
  scrollMode: boolean
  itemCount: number
  clippedLabels: string[]
}

async function bottomNavMetrics(page: Page): Promise<BottomNavMetrics | null> {
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="ناوبری اصلی پایین"]')
    if (!nav) return null
    const items = [...nav.querySelectorAll('a, button')].map((el) => {
      const rect = el.getBoundingClientRect()
      const label = (el.textContent || '').trim()
      const clipped = rect.left < -1 || rect.right > window.innerWidth + 1
      return { label, clipped }
    })
    return {
      height: Math.round(nav.getBoundingClientRect().height),
      scrollMode: !!nav.querySelector('.inline-flex'),
      itemCount: items.length,
      clippedLabels: items.filter((i) => i.clipped).map((i) => i.label),
    }
  })
}

async function topNavHeight(page: Page): Promise<number> {
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="ناوبری اصلی بالا"]')
    return nav ? Math.round(nav.getBoundingClientRect().height) : 0
  })
}

const viewports = [
  { label: 'mobile', width: 390, height: 844 },
  { label: 'desktop', width: 1366, height: 768 },
] as const

test.describe('IB-120 bottom nav stability', () => {
  test.setTimeout(180_000)

  test('home → clubs: stable bar on mobile and desktop top bar', async ({ page }) => {
    await loginAthleteViaApi(page)

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height })

      await page.goto('/')
      await expect(page.locator('.home-m3')).toBeVisible({ timeout: 60_000 })

      const homeBottom = vp.label === 'mobile' ? await bottomNavMetrics(page) : null
      const homeTop = vp.label === 'desktop' ? await topNavHeight(page) : 0
      if (vp.label === 'mobile') {
        await page.screenshot({ path: '/opt/cursor/artifacts/ib-120-before-home-mobile.png', fullPage: false })
      }

      await page.goto('/clubs')
      await expect(page.locator('.canva-clubs-chip-row, .canva-clubs-section-head').first()).toBeVisible({
        timeout: 60_000,
      })

      const clubsBottom = vp.label === 'mobile' ? await bottomNavMetrics(page) : null
      const clubsTop = vp.label === 'desktop' ? await topNavHeight(page) : 0
      if (vp.label === 'mobile') {
        await page.screenshot({ path: '/opt/cursor/artifacts/ib-120-after-clubs-mobile.png', fullPage: false })
      } else {
        await page.screenshot({ path: '/opt/cursor/artifacts/ib-120-desktop-clubs.png', fullPage: false })
      }

      if (vp.label === 'mobile' && homeBottom && clubsBottom) {
        expect(homeBottom.itemCount).toBeGreaterThanOrEqual(4)
        expect(clubsBottom.itemCount).toBe(homeBottom.itemCount)
        expect(clubsBottom.scrollMode).toBe(homeBottom.scrollMode)
        expect(Math.abs(clubsBottom.height - homeBottom.height)).toBeLessThanOrEqual(2)
        expect(clubsBottom.scrollMode).toBe(false)
        expect(clubsBottom.clippedLabels).toEqual([])
      }

      if (vp.label === 'desktop') {
        expect(homeTop).toBeGreaterThan(0)
        expect(clubsTop).toBe(homeTop)
      }
    }
  })
})