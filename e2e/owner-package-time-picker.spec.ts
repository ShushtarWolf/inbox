import { test, expect, type Page } from '@playwright/test'

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner/)
}

async function openBlockSeasonTimeFields(page: Page) {
  await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 20_000 })
  const freeCells = page.locator(
    'button.canva-cal-grid-cell.slot-free[data-owner-cal-slot], button.canva-cal-grid-cell.slot-past[data-owner-cal-slot]',
  )
  const courtCount = await page.locator('.canva-cal-grid-court').count()
  test.skip(await freeCells.count() < courtCount + 2 || courtCount < 1, 'need two hourly rows on one court')

  await freeCells.nth(0).click()
  await freeCells.nth(courtCount).click()
  await expect(page.locator('.canva-selection-bar')).toContainText('(2)', { timeout: 10_000 })

  await page.getByRole('button', { name: 'مسدود', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'مسدود کردن سانس' })).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'مسدودیت فصلی', exact: true }).click()

  const weekday = page.getByRole('button', { name: /پنج‌شنبه|پنجشنبه|چهارشنبه/, exact: true }).first()
  await weekday.click()
}

async function assertPersianTimeSelect(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'مسدود کردن سانس' })
  await expect(dialog.locator('input[type="time"]')).toHaveCount(0)
  const timeSelect = dialog.locator('[data-app-time-select]').first()
  await expect(timeSelect).toBeVisible({ timeout: 10_000 })
  const display = await timeSelect.evaluate((el) => {
    const select = el as HTMLSelectElement
    const opt = select.selectedOptions[0]
    return opt?.textContent?.trim() ?? ''
  })
  expect(display).toMatch(/[۰-۹]/)
  expect(display).not.toMatch(/AM|PM/i)
}

const viewports = [
  { label: 'mobile', width: 390, height: 844 },
  { label: 'desktop', width: 1366, height: 768 },
] as const

for (const vp of viewports) {
  test.describe(`IB-96 owner recurring Persian time picker (${vp.label})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    test.beforeEach(async ({ page }) => {
      await loginOwnerPassword(page)
    })

    test('block season sheet uses styled time selects (no native type=time)', async ({ page }) => {
      await openBlockSeasonTimeFields(page)
      await assertPersianTimeSelect(page)
    })
  })
}

test.describe('IB-96 owner packages create form', () => {
  test('uses Persian time selects when packages pilot is on', async ({ page }) => {
    const res = await page.request.post('/api/auth/login', {
      data: { email: 'owner@inbox.local', password: 'demo1234' },
    })
    expect(res.ok()).toBeTruthy()
    await page.goto('/owner/packages')
    const addBtn = page.getByRole('button', { name: '+ پکیج' })
    if (!(await addBtn.isVisible().catch(() => false))) {
      test.skip(true, 'packages pilot not enabled in this env')
    }
    await addBtn.click()
    const sheet = page.locator('[data-app-modal-overlay]')
    await expect(sheet.locator('input[type="time"]')).toHaveCount(0)
    const dayChip = sheet.getByRole('button', { name: 'پ', exact: true })
    await dayChip.click()
    await expect(sheet.locator('[data-app-time-select]').first()).toBeVisible()
    await expect(sheet.getByText('مرحله ۱ از ۳')).toBeVisible()
  })
})