import { expect, test } from '@playwright/test'
import { loginOwnerPassword } from './helpers/owner-panel'

test.describe('owner coaches affiliation desk', () => {
  test('loads coaches page with add CTA', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.goto('/owner/coaches')
    await page.waitForURL(/\/owner\/coaches/)
    await expect(page.getByRole('heading', { name: 'مربیان باشگاه' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'افزودن مربی' })).toBeVisible()
  })
})