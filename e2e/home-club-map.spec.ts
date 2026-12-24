import { expect, test } from '@playwright/test'

test.describe.configure({ mode: 'serial' })

test('home map shows bookable red pins and list-only blue pins', async ({ page }) => {
  await page.goto('/')
  const map = page.locator('[data-home-club-map]')
  await expect(map).toBeVisible({ timeout: 20_000 })
  await expect(map.getByRole('heading', { name: 'نقشه باشگاه‌ها' })).toBeVisible()
  await expect(map.getByText('بدون رزرو آنلاین', { exact: true })).toBeVisible()
  await expect(map.locator('.home-club-map-pin.is-bookable').first()).toBeVisible()

  await map.locator('.home-club-map-stage .home-club-map-pin.is-bookable').first().click()
  await expect(map.locator('.home-club-map-card-cta')).toHaveText('رزرو')

  const insetList = map.locator('.home-club-map-inset .home-club-map-pin.is-list')
  const stageList = map.locator('.home-club-map-stage .home-club-map-pin.is-list')
  const listPin = (await insetList.count()) ? insetList.first() : stageList.first()
  if (await listPin.count()) {
    await listPin.scrollIntoViewIfNeeded()
    await listPin.evaluate((node) => (node as HTMLButtonElement).click())
    await expect(map.locator('.home-club-map-card-cta')).toHaveText('مشاهده')
  }
})

test('desktop home search spans the hero inner width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const search = page.locator('.home-m3 .canva-search-row')
  await expect(search).toBeVisible({ timeout: 20_000 })
  const searchBox = await search.boundingBox()
  const inner = page.locator('.home-m3-in')
  const innerBox = await inner.boundingBox()
  expect(searchBox).toBeTruthy()
  expect(innerBox).toBeTruthy()
  const pad = await inner.evaluate((el) => {
    const style = getComputedStyle(el)
    return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
  })
  expect(Math.abs((searchBox?.width || 0) - ((innerBox?.width || 0) - pad))).toBeLessThan(4)
})
