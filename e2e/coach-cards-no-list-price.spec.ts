import { test, expect, type Page } from '@playwright/test'

let coachProductEnabled = true

test.beforeAll(async ({ request }) => {
  const probe = await request.get('/api/coaches?sort=rank')
  coachProductEnabled = probe.ok()
})

async function skipIfCoachProductFrozen(page: Page) {
  await page.goto('/coaches')
  await page.waitForURL(/\/(coaches|clubs)/, { timeout: 15_000 })
  if (page.url().includes('/clubs')) {
    test.skip(true, 'Coach product frozen (PILOT_NO_COACH)')
  }
}

/**
 * 2d3027c1 lists session price on coach discovery cards (tabular meta line).
 * Ensure price is not duplicated on a legacy `.canva-court-card-price` chrome.
 */
async function assertCoachesListingCards(page: Page, label: string) {
  await skipIfCoachProductFrozen(page)
  await page.goto('/coaches')
  const card = page.locator('.canva-court-card').first()
  await expect(card).toBeVisible({ timeout: 30_000 })

  const cardCount = await page.locator('.canva-court-card').count()
  expect(cardCount, `${label}: needs coach cards`).toBeGreaterThan(0)

  await expect(page.locator('.canva-court-card .canva-court-card-price')).toHaveCount(0)
  await expect(card.locator('.canva-court-card-meta.tabular-nums')).toContainText('تومان')

  await expect(card.locator('.canva-court-card-title')).not.toBeEmpty()
  await expect(card.locator('.canva-court-card-meta').first()).not.toBeEmpty()
  await expect(card.getByText('رزرو مربی', { exact: true })).toBeVisible()
}

async function assertHomeCoachRail(page: Page, label: string) {
  test.skip(!coachProductEnabled, 'coach product disabled (PILOT_NO_COACH)')

  await page.goto('/')
  const card = page.locator('.canva-coach-card').first()
  await expect(card).toBeVisible({ timeout: 30_000 })

  await expect(page.locator('.canva-coach-card .canva-court-card-price')).toHaveCount(0)
  await expect(card.locator('.canva-coach-card-meta').filter({ hasText: 'تومان' })).toHaveCount(0)

  await expect(card.locator('.canva-coach-card-title')).not.toBeEmpty()
  await expect(card.locator('.canva-coach-card-meta').first()).not.toBeEmpty()
  await expect(card.locator('.canva-coach-card-cta')).not.toBeEmpty()

  await page.screenshot({
    path: `/opt/cursor/artifacts/coach-cards-no-price-home-${label}.png`,
    fullPage: false,
  })
}

function registerViewportSuite(
  label: string,
  viewport: { width: number; height: number },
) {
  test.describe(`coach listing cards price chrome — ${label}`, () => {
    test.use({ viewport })
    test.setTimeout(90_000)

    test('coaches page: session price on meta line, not legacy price chip', async ({ page }) => {
      await assertCoachesListingCards(page, label)
      await page.screenshot({
        path: `/opt/cursor/artifacts/coach-cards-no-price-list-${label}.png`,
        fullPage: true,
      })
    })

    test('home مربی‌ها rail: no price on coach tiles', async ({ page }) => {
      await assertHomeCoachRail(page, label)
    })
  })
}

registerViewportSuite('mobile-390x844', { width: 390, height: 844 })
registerViewportSuite('desktop-1366x768', { width: 1366, height: 768 })