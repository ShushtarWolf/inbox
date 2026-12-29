import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const shotDir = process.env.IB117_SHOT_DIR || '/opt/cursor/artifacts'

/** Pre–#346 (d352a1c2) lockup PNG — logo must stay until designer approves Inboxs mark. */
const ORIGINAL_LOCKUP_PNG_SHA256 = '949b26eee456d8dad97ec6b184d66986747375759b624a9322521e658b25bda4'

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const

async function gotoHomeReady(page: import('@playwright/test').Page) {
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await expect(page.locator('.home-m3-hero .canva-hero-title')).toBeVisible({ timeout: 60_000 })
}

test.describe.configure({ mode: 'serial' })

test('IB-117 lockup still uses pre-#346 logo asset (name is Inboxs elsewhere)', () => {
  const pngPath = join(repoRoot, 'public/brand/inbox-logo-lockup.png')
  const svgPath = join(repoRoot, 'public/brand/inbox-logo-lockup.svg')
  const pngSha = createHash('sha256').update(readFileSync(pngPath)).digest('hex')
  expect(pngSha, 'lockup PNG must match pre-#346 bytes').toBe(ORIGINAL_LOCKUP_PNG_SHA256)
  const svg = readFileSync(svgPath, 'utf8')
  expect(svg, 'SVG lockup is the original inbox mark+wordmark embed').toMatch(/aria-label="inbox"/)
  expect(svg).not.toMatch(/aria-label="Inboxs"/)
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