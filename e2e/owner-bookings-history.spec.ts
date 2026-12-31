import { expect, test } from '@playwright/test'
import {
  isOwnerPhoneWidth,
  loginOwnerPassword,
  openOwnerMoreSheet,
} from './helpers/owner-panel.ts'

test('owner reservation history opens from nav and keeps the phone card above the tab bar', async ({ page }) => {
  await loginOwnerPassword(page)

  if (isOwnerPhoneWidth(page)) {
    await openOwnerMoreSheet(page)
    await page.locator('.canva-more-tile').filter({ hasText: 'رزروها' }).click()
  } else {
    await page.locator('aside nav').getByRole('link', { name: 'رزروها', exact: true }).click()
  }

  await page.waitForURL(/\/owner\/bookings/)
  await expect(page.getByRole('heading', { name: 'تاریخچه رزروها' })).toBeVisible({ timeout: 20_000 })

  await expect(page.getByText('بازه زمانی رزروها', { exact: true })).toBeVisible()
  await expect(page.getByText('فیلتر وضعیت رزرو', { exact: true })).toBeVisible()
  await page.getByRole('group', { name: 'بازه زمانی رزروها' }).getByRole('button', { name: 'همه زمان‌ها', exact: true }).click()
  const card = page.locator('.canva-history-card').first()
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.canva-history-card .canva-finance-method-badge').first()).toBeVisible()

  if (isOwnerPhoneWidth(page)) {
    const nav = page.locator('nav.fixed')
    await expect(nav).toBeVisible()
    const cardBox = await card.boundingBox()
    const navBox = await nav.boundingBox()
    expect(cardBox, 'booking card box').toBeTruthy()
    expect(navBox, 'tab bar box').toBeTruthy()
    expect(cardBox!.y + cardBox!.height).toBeLessThanOrEqual(navBox!.y + 1)
  }

  await card.click()
  await expect(page.getByRole('link', { name: 'مشاهده در تقویم' })).toBeVisible({ timeout: 10_000 })
})
