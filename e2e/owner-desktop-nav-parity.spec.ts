import { expect, test } from '@playwright/test'
import { loginOwnerPassword } from './helpers/owner-panel.ts'

/** SoT sidebar can include Material icon ligature text before the FA label. */
function normalizeNavLabel(raw: string) {
  return raw.replace(/^[a-z0-9_]+\s+/i, '').trim()
}

async function sidebarLinkLabels(page: import('@playwright/test').Page): Promise<string[]> {
  const sideNav = page.locator('aside nav').first()
  await expect(sideNav.getByRole('link', { name: 'تقویم', exact: true })).toBeVisible({ timeout: 20_000 })
  const labels = await sideNav.getByRole('link').allTextContents()
  return labels.map(normalizeNavLabel).filter(Boolean)
}

async function mobileNavLabels(page: import('@playwright/test').Page): Promise<string[]> {
  const bottomNav = page.locator('nav').filter({ has: page.getByRole('button', { name: 'بیشتر', exact: true }) })
  await expect(bottomNav.getByRole('link', { name: 'تقویم', exact: true })).toBeVisible({ timeout: 20_000 })
  const bottomLabels = (await bottomNav.getByRole('link').allTextContents()).map(normalizeNavLabel).filter(Boolean)
  await page.goto('/owner/calendar?more=1')
  await page.waitForURL(/\/owner\/calendar/)
  await expect(page.locator('.canva-more-tile').first()).toBeVisible({ timeout: 15_000 })
  const moreLabels = (await page.locator('.canva-more-tile').allTextContents()).map(normalizeNavLabel).filter(Boolean)
  return [...bottomLabels, ...moreLabels]
}

test('sidebar link list matches bottom nav plus more sheet', async ({ page }) => {
  await loginOwnerPassword(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner\/calendar/)
  const desktopLabels = await sidebarLinkLabels(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner\/calendar/)
  const mobileLabels = await mobileNavLabels(page)

  expect(desktopLabels).toEqual(mobileLabels)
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