import { expect, test } from '@playwright/test'
import {
  isOwnerPhoneWidth,
  openOwnerMoreSheet,
  waitForOwnerAuthHydrated,
} from './helpers/owner-panel.ts'

async function loginOwnerForChat(page: import('@playwright/test').Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok(), `owner login failed: ${res.status()}`).toBeTruthy()
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner/)
  await waitForOwnerAuthHydrated(page)
  await expect(page.getByRole('button', { name: 'روز', exact: true }).first()).toBeVisible({ timeout: 20_000 })
}

test('owner chat inbox opens from nav on phone and desktop', async ({ page }) => {
  await loginOwnerForChat(page)

  if (isOwnerPhoneWidth(page)) {
    await openOwnerMoreSheet(page)
    await page.locator('.canva-more-tile').filter({ hasText: 'پیام‌ها' }).click()
  } else {
    await expect(page.locator('aside nav').getByRole('link', { name: 'پیام‌ها', exact: true })).toBeVisible({ timeout: 20_000 })
    await page.locator('aside nav').getByRole('link', { name: 'پیام‌ها', exact: true }).click()
  }

  await page.waitForURL(/\/owner\/chats/)
  await expect(page.getByRole('heading', { name: 'پیام‌ها' })).toBeVisible({ timeout: 20_000 })
  await expect(
    page.getByText('هنوز گفتگویی ندارید').or(page.locator('.canva-list-card').first()),
  ).toBeVisible({ timeout: 20_000 })
})
