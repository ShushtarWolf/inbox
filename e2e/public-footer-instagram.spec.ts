import { test, expect } from '@playwright/test'

const INSTAGRAM_URL = 'https://www.instagram.com/inboxs.ir'

test('public footer links to official Inbox Instagram (FA)', async ({ page }) => {
  await page.goto('/')
  const link = page.getByRole('link', { name: 'اینستاگرام اینباکس' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', INSTAGRAM_URL)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', /noopener/)
})