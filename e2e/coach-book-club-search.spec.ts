import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { toPersianDigits } from '../shared/jalali.ts'

function coachClubUiLabel(club: { nameFa: string; city: string }) {
  return `${toPersianDigits(club.nameFa)} — ${toPersianDigits(club.city)}`
}

async function loginCoachPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'coach@inbox.local', password: 'demo1234' },
  })
  expect(res.ok(), `coach login failed: ${res.status()} ${await res.text()}`).toBeTruthy()
}

async function skipIfCoachProductFrozen(page: Page) {
  await page.goto('/coaches')
  await page.waitForURL(/\/(coaches|clubs)/, { timeout: 15_000 })
  if (page.url().includes('/clubs')) {
    test.skip(true, 'Coach product frozen (PILOT_NO_COACH)')
  }
}

async function fetchCoachClubs(request: APIRequestContext) {
  const res = await request.get('/api/coach/clubs')
  expect(res.ok(), `GET /api/coach/clubs failed: ${res.status()} ${await res.text()}`).toBeTruthy()
  const body = (await res.json()) as { clubs: Array<{ id: string; nameFa: string; city: string }> }
  return body.clubs
}

async function pickClubFromCombobox(
  page: Page,
  query: string,
  clubId: string,
  expectedLabel: string,
) {
  const input = page.locator('#coach-book-club')
  await input.click()
  await input.fill(query)
  const listbox = page.locator(`[id="${await input.getAttribute('aria-controls')}"]`)
  await expect(listbox).toBeVisible({ timeout: 10_000 })
  await listbox.locator(`[data-club-id="${clubId}"]`).click()
  await expect(input).toHaveValue(expectedLabel)
}

function registerIb115Suite(label: string, viewport: { width: number; height: number }) {
  test.describe(`IB-115 coach book club combobox — ${label}`, () => {
    test.use({ viewport })

    test('API club list excludes unlisted and list-only markers', async ({ page }) => {
      test.setTimeout(90_000)
      await skipIfCoachProductFrozen(page)
      await loginCoachPassword(page)
      const clubs = await fetchCoachClubs(page.request)
      const directoryRes = await page.request.get('/api/clubs')
      expect(directoryRes.ok()).toBeTruthy()
      const directory = (await directoryRes.json()) as Array<{ id: string; listOnly?: boolean; slug: string }>
      const listOnlyIds = new Set(directory.filter((row) => row.listOnly).map((row) => row.id))
      for (const club of clubs) {
        expect(listOnlyIds.has(club.id), `list-only club ${club.nameFa} must not appear for coach book`).toBe(false)
      }
    })

    test('search by city and load court slots', async ({ page }) => {
      test.setTimeout(120_000)
      await skipIfCoachProductFrozen(page)
      await loginCoachPassword(page)
      const clubs = await fetchCoachClubs(page.request)
      test.skip(!clubs.length, 'no coach-bookable clubs in seed')

      const switchTarget = clubs.length > 1 ? clubs[1]! : clubs[0]!
      const uiLabel = coachClubUiLabel(switchTarget)
      const searchQuery =
        switchTarget.nameFa.trim().length >= 3
          ? switchTarget.nameFa.trim().slice(0, Math.min(8, switchTarget.nameFa.trim().length))
          : switchTarget.city.replace('ی', 'ي').slice(0, Math.min(3, switchTarget.city.length))

      const clubsLoaded = page.waitForResponse(
        (r) => r.url().includes('/api/coach/clubs') && r.request().method() === 'GET' && r.ok(),
        { timeout: 30_000 },
      )
      await page.goto('/coach/book', { waitUntil: 'domcontentloaded' })
      await clubsLoaded
      await page.waitForResponse(
        (r) => r.url().includes('/api/coach/court-slots') && r.request().method() === 'GET',
        { timeout: 30_000 },
      )

      if (clubs.length > 1) {
        const slotsLoaded = page.waitForResponse(
          (r) => r.url().includes('/api/coach/court-slots') && r.request().method() === 'GET',
          { timeout: 30_000 },
        )
        await pickClubFromCombobox(page, searchQuery, switchTarget.id, uiLabel)
        const slotsRes = await slotsLoaded
        expect(slotsRes.ok()).toBeTruthy()
        expect(new URL(slotsRes.url()).searchParams.get('clubId')).toBe(switchTarget.id)
      } else {
        await pickClubFromCombobox(page, searchQuery, switchTarget.id, uiLabel)
      }
      await expect(page.getByRole('heading', { name: 'انتخاب زمین و ساعت' })).toBeVisible()
    })

    test('shows no-results message for nonsense query', async ({ page }) => {
      test.setTimeout(90_000)
      await skipIfCoachProductFrozen(page)
      await loginCoachPassword(page)
      const clubsLoaded = page.waitForResponse(
        (r) => r.url().includes('/api/coach/clubs') && r.request().method() === 'GET' && r.ok(),
        { timeout: 30_000 },
      )
      await page.goto('/coach/book', { waitUntil: 'domcontentloaded' })
      await clubsLoaded

      const input = page.locator('#coach-book-club')
      await input.click()
      await input.fill('zzzz-not-a-club-zzzz')
      await expect(page.getByText('باشگاهی با این عبارت پیدا نشد.')).toBeVisible()
    })
  })
}

registerIb115Suite('phone', { width: 390, height: 844 })
registerIb115Suite('desktop', { width: 1366, height: 768 })