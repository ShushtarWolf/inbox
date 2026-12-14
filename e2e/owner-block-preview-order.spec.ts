import { test, expect, type Page } from '@playwright/test'

type BlockSlotRow = { date: string; startTime: string }

function assertChronological(rows: BlockSlotRow[]) {
  for (let i = 1; i < rows.length; i += 1) {
    const prev = `${rows[i - 1]!.date}T${rows[i - 1]!.startTime.slice(0, 5)}`
    const cur = `${rows[i]!.date}T${rows[i]!.startTime.slice(0, 5)}`
    expect(cur.localeCompare(prev), `row ${i} must be after row ${i - 1}`).toBeGreaterThanOrEqual(0)
  }
}

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner/)
}

async function openWeeklyBlockPreview(page: Page) {
  await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 20_000 })

  const freeCells = page.locator(
    'button.canva-cal-grid-cell.slot-free[data-owner-cal-slot], button.canva-cal-grid-cell.slot-past[data-owner-cal-slot]',
  )
  const cellCount = await freeCells.count()
  const courtCount = await page.locator('.canva-cal-grid-court').count()
  test.skip(cellCount < courtCount + 2 || courtCount < 1, 'need two hourly rows on one court')

  await freeCells.nth(0).click()
  await freeCells.nth(courtCount).click()
  await expect(page.locator('.canva-selection-bar')).toContainText('(2)', { timeout: 10_000 })

  await page.getByRole('button', { name: 'مسدود', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'مسدود کردن سانس' })).toBeVisible({ timeout: 10_000 })

  const weeksPlus = page.locator('.canva-qty-step-btn', { hasText: '+' })
  await weeksPlus.click()
  await expect(page.locator('.canva-qty-step .tabular-nums')).toContainText('۲')

  const previewResponse = page.waitForResponse((res) =>
    res.url().includes('/api/owner/block-preview')
    && res.request().method() === 'POST'
    && res.ok(),
  )
  await page.getByRole('button', { name: 'پیش‌نمایش مسدودیت', exact: true }).click()
  const response = await previewResponse
  const body = await response.json() as { willBlock?: BlockSlotRow[]; willBlockCount?: number }
  expect(body.willBlockCount ?? 0).toBeGreaterThan(0)
  assertChronological(body.willBlock ?? [])

  const listItems = page
    .getByText('سانس‌هایی که مسدود می‌شوند', { exact: true })
    .locator('..')
    .locator('ul li')
  await expect(listItems.first()).toBeVisible({ timeout: 15_000 })
  await expect(listItems).toHaveCount(body.willBlock?.length ?? 0)

  return body
}

const viewports = [
  { label: 'mobile', width: 390, height: 844 },
  { label: 'desktop', width: 1366, height: 768 },
] as const

for (const vp of viewports) {
  test.describe(`IB-93 block preview chronological order (${vp.label})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    test.beforeEach(async ({ page }) => {
      await loginOwnerPassword(page)
    })

    test('weekly block preview lists slots date-first then time', async ({ page }) => {
      await openWeeklyBlockPreview(page)
    })
  })
}