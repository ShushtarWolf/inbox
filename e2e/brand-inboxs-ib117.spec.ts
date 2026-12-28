import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const

async function gotoHomeReady(page: import('@playwright/test').Page) {
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await expect(page.locator('.home-m3-hero .canva-hero-title')).toBeVisible({ timeout: 60_000 })
}

test.describe.configure({ mode: 'serial' })

for (const viewport of viewports) {
  test(`IB-117 home shows Inboxs hero title and logo lockup (${viewport.name})`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await gotoHomeReady(page)
    await expect(page.locator('.home-m3-hero .canva-hero-title')).toContainText('Inboxs')
  })

  test(`IB-117 header lockup asset spells Inboxs (${viewport.name})`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await gotoHomeReady(page)
    const lockup = page.locator('.inbox-brand-lockup:visible').first()
    await expect(lockup).toBeVisible({ timeout: 20_000 })
    await expect(lockup).toHaveAttribute('src', /inbox-logo-lockup\.svg/)

    const svg = readFileSync(join(repoRoot, 'public/brand/inbox-logo-lockup.svg'), 'utf8')
    expect(svg).toMatch(/aria-label="Inboxs"/)
    expect(svg).not.toMatch(/aria-label="inbox"/i)
  })
}