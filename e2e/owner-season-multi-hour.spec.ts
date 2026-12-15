import { test, expect, type Page, type Response } from '@playwright/test'
import { loginOwnerPassword } from './helpers/owner-panel.ts'

type CalSlot = {
  id: string
  courtId: string
  date: string
  startTime: string
  endTime: string
  displayStatus?: string | null
}

const CONSECUTIVE_N = [1, 2, 3, 5] as const

const TEHRAN_TZ = 'Asia/Tehran'

/** Optional `E2E_FAKE_NOW_TEHRAN` ISO instant for deterministic local/CI time probes. */
function testNow() {
  const fake = process.env.E2E_FAKE_NOW_TEHRAN
  return fake ? new Date(fake) : new Date()
}

function clock(value: string) {
  return String(value || '').slice(0, 5)
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

function weekdayFromIso(iso: string) {
  return DAY_NAMES[new Date(`${iso}T12:00:00Z`).getUTCDay()] ?? 'Sun'
}

function formatTehranIso(date: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TEHRAN_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

/** Product + slot search anchor (honours optional E2E_FAKE_NOW_TEHRAN). */
function todayIsoTehran(): string {
  return formatTehranIso(testNow())
}

/** Grid day nav must match owner calendar `today()` (always real clock). */
function todayIsoTehranOnGrid(): string {
  return formatTehranIso(new Date())
}

function addDaysIso(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map((part) => Number(part))
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days))
  return dt.toISOString().slice(0, 10)
}

function dayOffsetFromGridToday(targetIso: string) {
  const start = todayIsoTehranOnGrid()
  const a = new Date(`${start}T12:00:00Z`).getTime()
  const b = new Date(`${targetIso}T12:00:00Z`).getTime()
  return Math.round((b - a) / 86_400_000)
}

function timeToMinutes(value: string) {
  const [h, m] = clock(value).split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

function nowMinutesTehran() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TEHRAN_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(testNow()).split(':')
  return timeToMinutes(`${parts[0]}:${parts[1]}`)
}

/** Slot start is strictly after now in Asia/Tehran (still bookable on the live grid). */
function isSlotStartFutureInTehran(date: string, startTime: string) {
  const today = todayIsoTehran()
  if (date < today) return false
  if (date > today) return true
  return timeToMinutes(startTime) > nowMinutesTehran()
}

function seasonWizardUrl(run: { date: string; slots: CalSlot[] }) {
  const first = run.slots[0]!
  const last = run.slots[run.slots.length - 1]!
  const params = new URLSearchParams({
    start: run.date,
    finish: addDaysIso(run.date, 28),
    courtId: first.courtId || '',
    startTime: clock(first.startTime),
    endTime: clock(last.endTime),
    weekday: weekdayFromIso(run.date),
    guestName: 'تست',
    guestMobile: '09121234567',
  })
  return `/owner/reserve/season?${params.toString()}`
}

type CalendarDayBody = { slots?: CalSlot[] }

function ownerCalendarGetMatcher() {
  return (res: Response) =>
    res.url().includes('/api/owner/calendar') && res.request().method() === 'GET' && res.ok()
}

/** Close reserve modal, selection bar, and expanded phone chrome before day-nav taps. */
async function dismissOwnerCalendarChrome(page: Page) {
  const overlay = page.locator('[data-app-modal-overlay]')
  if (await overlay.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape')
    await expect(overlay).toBeHidden({ timeout: 15_000 })
  }

  const clearBtn = page.getByRole('button', { name: 'پاک کردن انتخاب', exact: true })
  if (await clearBtn.isVisible().catch(() => false)) {
    await clearBtn.click()
    await expect(page.locator('.canva-selection-bar')).toHaveCount(0, { timeout: 15_000 })
  }

  const detailsToggle = page.locator('.canva-selection-bar-details-toggle')
  if (await detailsToggle.isVisible().catch(() => false)) {
    const bar = page.locator('.canva-selection-bar-expanded')
    if (await bar.isVisible().catch(() => false)) {
      await detailsToggle.click()
      await expect(bar).toBeHidden({ timeout: 10_000 })
    }
  }
}

async function waitForOwnerCalendarGrid(page: Page) {
  const matcher = ownerCalendarGetMatcher()
  await page.waitForResponse(matcher, { timeout: 45_000 }).catch(() => {})
  await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 30_000 })
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
}

async function gotoOwnerCalendarWithGrid(page: Page) {
  await dismissOwnerCalendarChrome(page)
  const calResponse = page.waitForResponse(ownerCalendarGetMatcher(), { timeout: 45_000 })
  await page.goto('/owner/calendar', { waitUntil: 'domcontentloaded' })
  await page.waitForURL(/\/owner\/calendar/, { timeout: 20_000 })
  await calResponse
  await waitForOwnerCalendarGrid(page)
}

async function fetchOwnerCalendarDay(page: Page, date: string): Promise<CalendarDayBody | null> {
  return page.evaluate(async (isoDate) => {
    const res = await fetch(`/api/owner/calendar?date=${isoDate}`)
    if (!res.ok) return null
    return res.json()
  }, date)
}

function consecutiveChains(free: CalSlot[], count: number): CalSlot[][] {
  const byCourt = new Map<string, CalSlot[]>()
  for (const slot of free) {
    if (!slot.courtId || !slot.id) continue
    const list = byCourt.get(slot.courtId) || []
    list.push(slot)
    byCourt.set(slot.courtId, list)
  }
  const chains: CalSlot[][] = []
  for (const list of byCourt.values()) {
    const sorted = [...list].sort((a, b) => clock(a.startTime).localeCompare(clock(b.startTime)))
    for (let i = 0; i <= sorted.length - count; i += 1) {
      const chain: CalSlot[] = [sorted[i]!]
      let ok = true
      for (let j = 1; j < count; j += 1) {
        const prev = chain[chain.length - 1]!
        const next = sorted[i + j]
        if (!next || clock(prev.endTime) !== clock(next.startTime)) {
          ok = false
          break
        }
        chain.push(next)
      }
      if (ok && chain.length === count) chains.push(chain)
    }
  }
  return chains
}

function chainSlotsAreFuture(chain: CalSlot[]) {
  return chain.every((slot) => isSlotStartFutureInTehran(slot.date, slot.startTime))
}

async function chainOnGrid(page: Page, chain: CalSlot[]) {
  for (const slot of chain) {
    const loc = calendarSlotLocator(page, slot)
    if (await loc.count() !== 1) return false
    if (!(await loc.isEnabled())) return false
  }
  return true
}

/** API-only: first N consecutive FREE hours (no grid navigation). */
async function findConsecutiveFreeRunFromApi(
  page: Page,
  count: number,
): Promise<{ date: string; slots: CalSlot[] } | null> {
  if (count < 1) return null
  const anchor = todayIsoTehran()
  for (let dayOffset = 0; dayOffset < 21; dayOffset += 1) {
    const date = addDaysIso(anchor, dayOffset)
    const body = await fetchOwnerCalendarDay(page, date)
    if (!body) continue
    const free = (body.slots || [])
      .map((slot) => ({ ...slot, date: slot.date || date }))
      .filter((slot) => String(slot.displayStatus || 'FREE') === 'FREE')
    const chains = consecutiveChains(free, count).filter(chainSlotsAreFuture)
    if (chains[0]) return { date, slots: chains[0] }
  }
  return null
}

/** Owner calendar ignores `?date=` — advance day nav until the grid matches the booking date. */
async function openCalendarOnDate(page: Page, date: string) {
  await gotoOwnerCalendarWithGrid(page)

  const delta = dayOffsetFromGridToday(date)
  if (delta === 0) return

  const navBtn = delta > 0
    ? page.getByRole('button', { name: 'ماه بعد' })
    : page.getByRole('button', { name: 'ماه قبل' })
  const steps = Math.abs(delta)
  for (let i = 0; i < steps; i += 1) {
    await dismissOwnerCalendarChrome(page)
    await navBtn.scrollIntoViewIfNeeded()
    await expect(navBtn).toBeVisible({ timeout: 15_000 })
    const calRefresh = page.waitForResponse(ownerCalendarGetMatcher(), { timeout: 30_000 })
    await navBtn.click()
    await calRefresh
    await waitForOwnerCalendarGrid(page)
  }
}

/** N back-to-back FREE hours tappable on the owner day grid (for calendar UI handoff). */
async function findConsecutiveFreeRunOnGrid(
  page: Page,
  count: number,
): Promise<{ date: string; slots: CalSlot[] } | null> {
  if (count < 1) return null
  const anchor = todayIsoTehran()
  const candidates: Array<{ date: string; slots: CalSlot[] }> = []
  for (let dayOffset = 0; dayOffset < 21; dayOffset += 1) {
    const date = addDaysIso(anchor, dayOffset)
    const body = await fetchOwnerCalendarDay(page, date)
    if (!body) continue
    const free = (body.slots || [])
      .map((slot) => ({ ...slot, date: slot.date || date }))
      .filter((slot) => String(slot.displayStatus || 'FREE') === 'FREE')
    for (const slots of consecutiveChains(free, count)) {
      if (!chainSlotsAreFuture(slots)) continue
      candidates.push({ date, slots })
    }
  }
  for (const candidate of candidates) {
    await openCalendarOnDate(page, candidate.date)
    if (await chainOnGrid(page, candidate.slots)) {
      return candidate
    }
    await dismissOwnerCalendarChrome(page)
  }
  return null
}

function calendarSlotLocator(page: Page, slot: CalSlot) {
  return page.locator(`button[data-owner-cal-slot="${slot.id}"]`)
}

async function waitForReserveModalSettled(page: Page) {
  const overlay = page.locator('[data-app-modal-overlay]')
  await expect(overlay).toBeVisible({ timeout: 15_000 })
  const panel = overlay.locator('.venus-modal-panel, .canva-sheet-dialog').first()
  await expect(panel).toBeVisible({ timeout: 15_000 })
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
}

async function selectSlotsAndOpenSeasonWizard(page: Page, slots: CalSlot[]) {
  const countLabel = `(${slots.length})`
  for (let i = 0; i < slots.length; i += 1) {
    const btn = calendarSlotLocator(page, slots[i]!)
    await expect(btn).toHaveCount(1, { timeout: 15_000 })
    await btn.scrollIntoViewIfNeeded()
    await btn.click()
    if (i === 0) {
      await expect(page.locator('.canva-selection-bar')).toBeVisible({ timeout: 10_000 })
    }
  }
  await expect(page.locator('.canva-selection-bar')).toContainText(countLabel, { timeout: 10_000 })

  await page.locator('.canva-selection-bar-btn-primary').click()
  await waitForReserveModalSettled(page)

  const seasonLink = page.locator('[data-owner-reserve-season]')
  await expect(seasonLink).toBeVisible({ timeout: 10_000 })
  await seasonLink.click()
  await page.waitForURL(/\/owner\/reserve\/season/, { timeout: 15_000 })
}

async function goToSeasonStep2(page: Page) {
  await expect(page.locator('.season-wiz-p1')).toBeVisible({ timeout: 15_000 })
  await page.waitForResponse(
    (res) => res.url().includes('/api/owner/courts') && res.ok(),
    { timeout: 20_000 },
  ).catch(() => {})
  const next = page.getByRole('button', { name: 'بعدی', exact: true })
  await next.scrollIntoViewIfNeeded()
  await next.click()
  await expect(page.locator('.season-wiz-rule:visible').first()).toBeVisible({ timeout: 15_000 })
}

test.describe('IB-91 owner season N-hour', () => {
  test.describe.configure({ mode: 'serial' })

  for (const n of CONSECUTIVE_N) {
    test(`${n} consecutive hour(s): calendar URL + wizard end time`, async ({ page }) => {
      test.setTimeout(n >= 5 ? 120_000 : 90_000)
      await loginOwnerPassword(page)

      let run: { date: string; slots: CalSlot[] } | null
      if (n >= 5) {
        run = await findConsecutiveFreeRunFromApi(page, n)
        expect(run, `fixture must expose ${n} consecutive FREE hours in calendar API`).toBeTruthy()
        if (!run) return
        await page.goto(seasonWizardUrl(run))
      }
      else {
        run = await findConsecutiveFreeRunOnGrid(page, n)
        expect(run, `fixture calendar must expose ${n} consecutive FREE slot(s) on grid`).toBeTruthy()
        if (!run) return

        await selectSlotsAndOpenSeasonWizard(page, run.slots)

        const url = new URL(page.url())
        expect(url.searchParams.get('startTime')).toBe(clock(run.slots[0]!.startTime))
        expect(url.searchParams.get('endTime')).toBe(clock(run.slots[run.slots.length - 1]!.endTime))

        await page.goto(seasonWizardUrl(run))
      }

      const mergedEnd = clock(run.slots[run.slots.length - 1]!.endTime)
      await expect(page).toHaveURL(/\/owner\/reserve\/season/)
      await goToSeasonStep2(page)

      const endSelect = page.locator('.season-wiz-rule:visible select.neo-select').nth(1)
      await expect(endSelect).toHaveValue(mergedEnd)
      await expect(endSelect.locator(`option[value="${mergedEnd}"]`)).toHaveCount(1)
    })
  }
})