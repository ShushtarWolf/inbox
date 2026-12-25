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

test('home map pins fill their button instead of collapsing to dots', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const pin = page.locator('.home-club-map-stage .home-club-map-pin.is-bookable').first()
  await expect(pin).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('[data-home-club-map]')).toBeVisible()
  const sizes = await pin.evaluate((node) => {
    const button = node.getBoundingClientRect()
    const svg = node.querySelector('svg')?.getBoundingClientRect()
    const style = getComputedStyle(node)
    return {
      padding: style.padding,
      buttonW: button.width,
      svgW: svg?.width || 0,
    }
  })
  expect(sizes.padding).toBe('0px')
  expect(sizes.svgW).toBeGreaterThan(sizes.buttonW * 0.85)
  await pin.click()
  await expect(page.locator('.home-club-map-card-cta')).toBeVisible()
})

test('mobile home search is compact with start-aligned labels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const search = page.locator('.home-m3 .canva-search-row')
  await expect(search).toBeVisible({ timeout: 20_000 })
  const searchBox = await search.boundingBox()
  expect(searchBox?.height || 0).toBeGreaterThan(160)
  expect(searchBox?.height || 0).toBeLessThan(200)
  const cityAlign = await page.locator('#home-city-select').evaluate((el) => getComputedStyle(el).textAlign)
  const sportAlign = await page.locator('#home-sport-select').evaluate((el) => getComputedStyle(el).textAlign)
  expect(['start', 'right']).toContain(cityAlign)
  expect(['start', 'right']).toContain(sportAlign)
})

test('home header-to-hero gap stays tight on phone and desktop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.home-m3-hero')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.home-m3 .canva-search-row')).toBeVisible()
  await expect(page.locator('.home-m3')).toHaveCSS('opacity', '1')
  const phoneGap = await page.evaluate(() => {
    const header = document.querySelector('header.canva-home-chrome')
    const hero = document.querySelector('.home-m3-hero')
    if (!header || !hero) return null
    return hero.getBoundingClientRect().top - header.getBoundingClientRect().bottom
  })
  expect(phoneGap).toBeGreaterThan(20)
  expect(phoneGap).toBeLessThan(32)

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.home-m3-hero')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.home-m3')).toHaveCSS('opacity', '1')
  const desktopGap = await page.evaluate(() => {
    const header = document.querySelector('.public-rhead')
    const hero = document.querySelector('.home-m3-hero')
    if (!header || !hero) return null
    return hero.getBoundingClientRect().top - header.getBoundingClientRect().bottom
  })
  expect(desktopGap).toBeGreaterThan(20)
  expect(desktopGap).toBeLessThan(32)
})
