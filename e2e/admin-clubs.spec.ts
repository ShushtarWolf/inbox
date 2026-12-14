import { test, expect } from '@playwright/test'

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const

const ADMIN_SECRET =
  process.env.ADMIN_PROVISION_SECRET || 'ci-admin-provision-secret-for-smoke-tests'

async function unlockAdmin(page: import('@playwright/test').Page, baseURL: string) {
  await page.goto(new URL('/admin', baseURL).href, { waitUntil: 'networkidle' })
  const gate = page.locator('#admin-secret')
  await gate.waitFor({ state: 'visible', timeout: 30_000 })
  await gate.click()
  await gate.pressSequentially(ADMIN_SECRET, { delay: 5 })
  await page.locator('button[type="submit"]').click()
  await page.waitForSelector('.admin-overview-hero, .admin-a3', { timeout: 40_000 })
}

for (const vp of viewports) {
  test.describe(`admin clubs list (${vp.name})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    test('loads club table after unlock (no generic error)', async ({ page, baseURL }) => {
      await unlockAdmin(page, baseURL!)
      const clubsLink = page.locator('a[href$="/admin/clubs"], a[href*="/admin/clubs?"]').first()
      await clubsLink.evaluate((el) => el.click())
      await page.waitForURL((u) => u.pathname.endsWith('/admin/clubs'), { timeout: 30_000 })

      await expect(page.locator('table')).toBeVisible({ timeout: 20_000 })
      await expect(page.getByText('مشکلی پیش آمد')).toHaveCount(0)
      await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 20_000 })
    })
  })
}

test('GET /api/admin/clubs returns clubs and honors search', async ({ request }) => {
  const headers = { 'x-admin-secret': ADMIN_SECRET }
  const list = await request.get('/api/admin/clubs', { headers })
  expect(list.ok()).toBeTruthy()
  const body = await list.json()
  expect(Array.isArray(body.clubs)).toBe(true)
  expect(body.clubs.length).toBeGreaterThan(0)

  const search = await request.get('/api/admin/clubs?q=tennis', { headers })
  expect(search.ok()).toBeTruthy()
  const searched = await search.json()
  expect(Array.isArray(searched.clubs)).toBe(true)
  for (const club of searched.clubs as Array<{ slug?: string; nameEn?: string }>) {
    const blob = `${club.slug || ''} ${club.nameEn || ''}`.toLowerCase()
    expect(blob).toContain('tennis')
  }
})