import { expect, test } from '@playwright/test'

test('home map shows bookable and list-only club pins', async ({ page }) => {
  await page.goto('/')
  const map = page.locator('[data-home-club-map]')
  await expect(map).toBeVisible({ timeout: 20000 })
  await expect(map.getByRole('heading', { name: 'نقشه باشگاه‌ها' })).toBeVisible()
  await expect(map.locator('.home-club-map-marker.is-bookable').first()).toBeVisible()
  await expect(map.locator('.leaflet-container')).toBeVisible()

  await map.locator('.leaflet-marker-icon').filter({ has: page.locator('.home-club-map-marker.is-bookable') }).first().click({ force: true })
  await expect(map.locator('.home-club-map-card-cta')).toHaveText('رزرو')

  const listOnly = map.locator('.leaflet-marker-icon').filter({ has: page.locator('.home-club-map-marker.is-list') })
  if (await listOnly.count()) {
    await listOnly.first().click({ force: true })
    await expect(map.locator('.home-club-map-card-cta')).toHaveText('مشاهده')
  }
})
