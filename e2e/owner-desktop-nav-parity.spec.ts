import { expect, test } from '@playwright/test'
import { loginOwnerPassword } from './helpers/owner-panel.ts'

function normalizeNavPath(href: string | null) {
  if (!href) return ''
  try {
    const path = new URL(href, 'http://local.test').pathname.replace(/^\/fa(?=\/|$)/, '')
    return path || '/'
  } catch {
    return href
  }
}

async function sidebarLinkPaths(page: import('@playwright/test').Page): Promise<string[]> {
  const sideNav = page.locator('aside nav').first()
  await expect(sideNav.getByRole('link', { name: 'تقویم', exact: true })).toBeVisible({ timeout: 20_000 })
  const hrefs = await sideNav.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  return hrefs.map(normalizeNavPath).filter(Boolean)
}

async function mobileNavPaths(page: import('@playwright/test').Page): Promise<string[]> {
  const bottomNav = page.locator('nav').filter({ has: page.getByRole('button', { name: 'بیشتر', exact: true }) })
  await expect(bottomNav.getByRole('link', { name: 'تقویم', exact: true })).toBeVisible({ timeout: 20_000 })
  const bottomHrefs = await bottomNav.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  await page.goto('/owner/calendar?more=1')
  await page.waitForURL(/\/owner\/calendar/)
  await expect(page.locator('.canva-more-tile').first()).toBeVisible({ timeout: 15_000 })
  const moreHrefs = await page.locator('.canva-more-tile').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  return [...bottomHrefs, ...moreHrefs].map(normalizeNavPath).filter(Boolean)
}

test('sidebar link list matches bottom nav plus more sheet', async ({ page }) => {
  await loginOwnerPassword(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner\/calendar/)
  const desktopPaths = await sidebarLinkPaths(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner\/calendar/)
  const mobilePaths = await mobileNavPaths(page)

  expect(desktopPaths).toEqual(mobilePaths)
})

test.describe('owner desktop primary nav', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('sidebar includes calendar, finance, and settings', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.goto('/owner/calendar')
    const sideNav = page.locator('aside nav').first()
    await expect(sideNav.getByRole('link', { name: 'تقویم', exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(sideNav.getByRole('link', { name: 'مالی', exact: true })).toBeVisible()
    await expect(sideNav.getByRole('link', { name: 'تنظیمات', exact: true })).toBeVisible()
  })
})