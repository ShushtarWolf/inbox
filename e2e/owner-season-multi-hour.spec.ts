import { test, expect, type Page } from '@playwright/test'

type CalSlot = {
  id: string
  courtId: string
  date: string
  startTime: string
  endTime: string
  displayStatus?: string | null
}

const VIEWPORTS = [
  { label: 'mobile', width: 390, height: 844 },
  { label: 'desktop', width: 1366, height: 768 },
] as const

function clock(value: string) {
  return String(value || '').slice(0, 5)
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

function weekdayFromIso(iso: string) {
  return DAY_NAMES[new Date(`${iso}T12:00:00Z`).getUTCDay()] ?? 'Sun'
}

function isoAddDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function seasonWizardUrl(pair: { date: string; first: CalSlot; second: CalSlot }) {
  const params = new URLSearchParams({
    start: pair.date,
    finish: isoAddDays(pair.date, 28),
    courtId: pair.first.courtId || '',
    startTime: clock(pair.first.startTime),
    endTime: clock(pair.second.endTime),
    weekday: weekdayFromIso(pair.date),
    guestName: 'تست',
    guestMobile: '09121234567',
  })
  return `/owner/reserve/season?${params.toString()}`
}

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
}

type CalendarDayBody = { slots?: CalSlot[] }

async function fetchOwnerCalendarDay(page: Page, date: string): Promise<CalendarDayBody | null> {
  return page.evaluate(async (isoDate) => {
    const res = await fetch(`/api/owner/calendar?date=${isoDate}`)
    if (!res.ok) return null
    return res.json()
  }, date)
}

/** Two back-to-back FREE hours on one court (same calendar day). */
async function findConsecutiveFreePair(page: Page): Promise<{ date: string; first: CalSlot; second: CalSlot } | null> {
  const anchor = new Date()
  for (let dayOffset = 0; dayOffset < 21; dayOffset += 1) {
    const d = new Date(anchor)
    d.setUTCDate(anchor.getUTCDate() + dayOffset)
    const date = d.toISOString().slice(0, 10)
    const body = await fetchOwnerCalendarDay(page, date)
    if (!body) continue
    const free = (body.slots || []).filter((slot) => String(slot.displayStatus || 'FREE') === 'FREE')
    const byCourt = new Map<string, CalSlot[]>()
    for (const slot of free) {
      if (!slot.courtId || !slot.id) continue
      const list = byCourt.get(slot.courtId) || []
      list.push(slot)
      byCourt.set(slot.courtId, list)
    }
    for (const list of byCourt.values()) {
      const sorted = [...list].sort((a, b) => clock(a.startTime).localeCompare(clock(b.startTime)))
      for (let i = 0; i < sorted.length - 1; i += 1) {
        const first = sorted[i]!
        const second = sorted[i + 1]!
        if (clock(first.endTime) === clock(second.startTime)) {
          return { date, first, second }
        }
      }
    }
  }
  return null
}

async function openCalendarOnDate(page: Page, date: string) {
  await page.goto(`/owner/calendar?date=${date}`)
  await page.waitForURL(/\/owner\/calendar/)
  await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 20_000 })
}

async function selectSlotsAndOpenSeasonWizard(page: Page, first: CalSlot, second: CalSlot) {
  const firstBtn = page.locator(`[data-owner-cal-slot="${first.id}"]`)
  const secondBtn = page.locator(`[data-owner-cal-slot="${second.id}"]`)
  await firstBtn.scrollIntoViewIfNeeded()
  await firstBtn.click()
  await expect(page.locator('.canva-selection-bar')).toBeVisible({ timeout: 10_000 })
  await secondBtn.scrollIntoViewIfNeeded()
  await secondBtn.click()
  await expect(page.locator('.canva-selection-bar')).toContainText('(2)', { timeout: 10_000 })

  await page.locator('.canva-selection-bar-btn-primary').click()
  await expect(page.locator('[data-app-modal-overlay]')).toBeVisible({ timeout: 10_000 })

  const seasonLink = page.locator('.canva-reserve-head-link', { hasText: 'رزرو فصلی' })
  await expect(seasonLink).toBeVisible({ timeout: 10_000 })
  await seasonLink.click()
  await page.waitForURL(/\/owner\/reserve\/season/, { timeout: 15_000 })
}

for (const viewport of VIEWPORTS) {
  test.describe(`IB-91 owner season multi-hour (${viewport.label})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } })

    test.beforeEach(async ({ page }) => {
      await loginOwnerPassword(page)
      await page.goto('/owner/calendar')
      await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 20_000 })
    })

    test('calendar multi-select merges into season URL endTime', async ({ page }) => {
      const pair = await findConsecutiveFreePair(page)
      test.skip(!pair, 'no consecutive FREE slot pair in fixture calendar')

      await openCalendarOnDate(page, pair.date)
      await selectSlotsAndOpenSeasonWizard(page, pair.first, pair.second)

      const url = new URL(page.url())
      expect(url.searchParams.get('startTime')).toBe(clock(pair.first.startTime))
      expect(url.searchParams.get('endTime')).toBe(clock(pair.second.endTime))
    })

    test('season wizard end time select allows multi-hour weekly range', async ({ page }) => {
      const pair = await findConsecutiveFreePair(page)
      test.skip(!pair, 'no consecutive FREE slot pair in fixture calendar')

      await page.goto(seasonWizardUrl(pair))
      await expect(page).toHaveURL(/\/owner\/reserve\/season/)
      await page.waitForResponse((res) => res.url().includes('/api/owner/courts') && res.ok())
      await page.locator('.season-wiz-p1').locator('xpath=..').getByRole('button', { name: 'بعدی', exact: true }).click()
      const endSelect = page.locator('.season-wiz-rule:visible select.neo-select').nth(1)
      await expect(endSelect).toBeVisible({ timeout: 15_000 })
      const mergedEnd = clock(pair.second.endTime)
      await expect(endSelect).toHaveValue(mergedEnd)
      await expect(endSelect.locator(`option[value="${mergedEnd}"]`)).toHaveCount(1)

      const laterOption = await endSelect.evaluate((el) => {
        const select = el as HTMLSelectElement
        const value = select.value
        const options = [...select.options].map((o) => o.value)
        return options.find((opt) => opt > value) || null
      })
      test.skip(!laterOption, 'no later end-time option in club hours')

      await endSelect.selectOption(laterOption)
      await expect(endSelect).toHaveValue(laterOption)
    })
  })
}