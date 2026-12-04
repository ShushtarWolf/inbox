import { test, expect } from '@playwright/test'

/**
 * Guards audit P2: suggested club cards must keep sport/city search context.
 * Requires `buildHomeClubDetailQuery` on public home (fix/audit-home-suggested-club-search-context).
 */
test.describe('home search handoff on suggested clubs', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('suggested club link keeps city and sport query params', async ({ page }) => {
    await page.goto('/')

    const citySelect = page.locator('#home-city-select')
    const sportSelect = page.locator('#home-sport-select')
    await expect(citySelect).toBeVisible({ timeout: 30_000 })
    // Clubs load lazily after paint — wait for catalog-driven options, not a race on waitForResponse.
    await expect(citySelect.locator('option').filter({ hasNotText: '' }).first()).toHaveAttribute(
      'value',
      /./,
      { timeout: 60_000 },
    )

    const cityValue = await citySelect.evaluate((el) => {
      const select = el as HTMLSelectElement
      const option = [...select.options].find((o) => o.value && o.value !== '')
      return option?.value ?? ''
    })
    if (cityValue) await citySelect.selectOption(cityValue)

    const sportValue = await sportSelect.evaluate((el) => {
      const select = el as HTMLSelectElement
      const option = [...select.options].find((o) => /tennis|padel/.test(o.value))
      return option?.value ?? ''
    })
    if (sportValue) await sportSelect.selectOption(sportValue)

    const clubCard = page.locator('a[href*="/clubs/"]').first()
    await expect(clubCard).toBeVisible({ timeout: 15_000 })
    const href = await clubCard.getAttribute('href')
    expect(href).toBeTruthy()
    const url = new URL(href!, page.url())
    if (cityValue) expect(url.searchParams.get('city')).toBe(cityValue)
    if (sportValue) expect(url.searchParams.get('sport')).toBe(sportValue)
  })
})