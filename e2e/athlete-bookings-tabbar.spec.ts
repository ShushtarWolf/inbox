import { expect, test } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

test.use({ viewport: { width: 390, height: 844 } })

test('athlete reservation card stays above the phone tab bar', async ({ page }) => {
  await loginAthleteViaApi(page)
  await page.goto('/athlete/bookings', { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { name: 'تاریخچه رزروها' })).toBeVisible({ timeout: 20_000 })

  await page.getByRole('group', { name: 'بازه زمانی رزروها' }).getByRole('button', { name: 'همه زمان‌ها', exact: true }).click()
  const card = page.locator('.canva-history-card').first()
  await expect(card).toBeVisible({ timeout: 20_000 })

  const nav = page.locator('nav.fixed')
  await expect(nav).toBeVisible()
  const cardBox = await card.boundingBox()
  const navBox = await nav.boundingBox()
  expect(cardBox, 'booking card box').toBeTruthy()
  expect(navBox, 'tab bar box').toBeTruthy()
  expect(cardBox!.y + cardBox!.height).toBeLessThanOrEqual(navBox!.y + 1)

  const reviewOrDetails = card.locator('.canva-history-card-acts, .canva-history-card-foot').first()
  await expect(reviewOrDetails).toBeVisible()
  const actionBox = await reviewOrDetails.boundingBox()
  expect(actionBox).toBeTruthy()
  expect(actionBox!.y + actionBox!.height).toBeLessThanOrEqual(navBox!.y + 1)
})
