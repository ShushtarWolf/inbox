import { test, expect } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'
import { PILOT_CLUB_SLUG } from '../shared/pilotClub.ts'

type GateResponse = {
  enabled?: boolean
  athleteNavVisible?: boolean
  allowlist?: string[]
  splitEnabled?: boolean
}

/**
 * Open-match (هم‌بازی) smoke — soft-skips when the product gate is off in this env.
 * When enabled: list + create picker + future slots API must work for the pilot club.
 */
test.describe('open-match smoke', () => {
  test('gate, list, create slots picker', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAthleteViaApi(page)

    const gateRes = await page.request.get('/api/open-matches/gate')
    if (!gateRes.ok()) {
      test.skip(true, `open-match gate HTTP ${gateRes.status()} — product off or auth issue`)
    }
    const gate = await gateRes.json() as GateResponse
    if (!gate.enabled) {
      test.skip(true, 'OPEN_MATCH_ENABLED is off in this environment')
    }

    await page.goto('/athlete/open-match')
    await expect(page.locator('body')).toBeVisible()
    // Either the list chrome or an empty/allowlist message — must not 404 shell.
    await expect(page.locator('body')).not.toContainText(/404|Not Found/i)

    const club = (gate.allowlist && gate.allowlist[0]) || PILOT_CLUB_SLUG
    const slotsRes = await page.request.get(
      `/api/open-matches/slots?club=${encodeURIComponent(club)}`,
    )
    expect(slotsRes.ok(), `slots API ${slotsRes.status()}: ${await slotsRes.text()}`).toBeTruthy()
    const slotsBody = await slotsRes.json() as {
      slots?: Array<{ id: string, date: string, startTime: string }>
      today?: string
    }
    expect(Array.isArray(slotsBody.slots)).toBe(true)
    const today = slotsBody.today || ''
    for (const row of slotsBody.slots || []) {
      // No past calendar days; morning-today past times filtered server-side.
      if (today) expect(row.date >= today).toBe(true)
    }

    await page.goto(`/athlete/open-match/new?club=${encodeURIComponent(club)}`)
    await expect(page.locator('body')).toBeVisible()
    // Create chrome: title, slot picker, or empty future-slots state.
    await expect(
      page.getByText(/ساخت هم‌بازی|انتخاب سانس|سانس آینده/i).first(),
    ).toBeVisible({ timeout: 20_000 })
  })
})
