import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const shotDir = process.env.IB117_SHOT_DIR || '/opt/cursor/artifacts'

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const

function assertPngHasTransparency(pngBytes: Buffer, label: string) {
  const png = PNG.sync.read(pngBytes)
  expect(png.colorType, `${label}: expected RGBA color type`).toBe(6)
  let transparentSamples = 0
  for (let y = 0; y < png.height; y += 2) {
    for (let x = 0; x < png.width; x += 2) {
      const idx = (png.width * y + x) * 4
      if (png.data[idx + 3] < 250) transparentSamples++
    }
  }
  expect(transparentSamples, `${label}: expected transparent pixels in logo PNG`).toBeGreaterThan(50)
}

function embeddedPngFromSvg(svg: string): Buffer {
  const match = svg.match(/base64,([A-Za-z0-9+/=]+)/)
  expect(match, 'SVG should embed base64 PNG').toBeTruthy()
  return Buffer.from(match![1], 'base64')
}

async function gotoHomeReady(page: import('@playwright/test').Page) {
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await expect(page.locator('.home-m3-hero .canva-hero-title')).toBeVisible({ timeout: 60_000 })
}

test.describe.configure({ mode: 'serial' })

test('IB-117 lockup PNG and embedded asset have transparency', () => {
  const pngPath = join(repoRoot, 'public/brand/inbox-logo-lockup.png')
  const svgPath = join(repoRoot, 'public/brand/inbox-logo-lockup.svg')
  assertPngHasTransparency(readFileSync(pngPath), 'lockup.png')
  const svg = readFileSync(svgPath, 'utf8')
  expect(svg).toMatch(/aria-label="Inboxs"/)
  expect(svg).not.toMatch(/aria-label="inbox"/i)
  assertPngHasTransparency(embeddedPngFromSvg(svg), 'embedded svg png')
})

for (const viewport of viewports) {
  test(`IB-117 home shows Inboxs hero title (${viewport.name})`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await gotoHomeReady(page)
    await expect(page.locator('.home-m3-hero .canva-hero-title')).toContainText('Inboxs')
  })

  test(`IB-117 header lockup on light and dark (${viewport.name})`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })

    await gotoHomeReady(page)
    const lightLockup = page.locator('.inbox-brand-lockup:visible').first()
    await expect(lightLockup).toBeVisible({ timeout: 20_000 })
    await expect(lightLockup).toHaveAttribute('src', /inbox-logo-lockup\.svg/)
    await expect(lightLockup).not.toHaveClass(/invert/)
    await lightLockup.screenshot({ path: join(shotDir, `ib117-lockup-light-${viewport.name}.png`) })

    await page.goto('/login', { waitUntil: 'domcontentloaded', timeout: 60_000 })
    const darkLockup = page.locator('.canva-auth-photo .inbox-brand-lockup').first()
    await expect(darkLockup).toBeVisible({ timeout: 30_000 })
    await expect(darkLockup).toHaveClass(/brightness-0/)
    await expect(darkLockup).toHaveClass(/invert/)
    await darkLockup.screenshot({ path: join(shotDir, `ib117-lockup-dark-${viewport.name}.png`) })
  })
}