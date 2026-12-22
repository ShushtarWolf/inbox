import { expect, type Locator, type Page } from '@playwright/test'

const TIME_FILTER_GROUP = 'بازه زمانی رزروها'

/** Open athlete bookings, switch to گذشته, and ensure at least one history card is visible. */
export async function gotoAthletePastBookingCard(page: Page): Promise<Locator> {
  await page.goto('/athlete/bookings', { waitUntil: 'networkidle' })
  await page
    .getByRole('group', { name: TIME_FILTER_GROUP })
    .getByRole('button', { name: 'گذشته', exact: true })
    .click()

  const card = page.locator('.canva-history-card').first()
  const prevMonth = page.getByRole('button', { name: 'ماه قبل' })

  // History list is scoped to the visible Jalali month; seed past booking may sit in the prior month on day 1 of a month.
  const visible = await card.isVisible({ timeout: 8_000 }).catch(() => false)
  if (!visible) {
    await prevMonth.click()
  }
  await expect(card).toBeVisible({ timeout: 30_000 })
  return card
}