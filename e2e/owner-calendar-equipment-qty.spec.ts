import { test, expect, type Page } from '@playwright/test'
import { loginOwnerPassword } from './helpers/owner-panel.ts'

const CLUB_SLUG = 'padel-zone-tehran'

test.describe.configure({ mode: 'serial' })

function addDaysIso(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map((part) => Number(part))
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days))
  return dt.toISOString().slice(0, 10)
}

function todayIsoTehran(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function dayOffsetFromToday(targetIso: string) {
  const start = todayIsoTehran()
  const a = new Date(`${start}T12:00:00Z`).getTime()
  const b = new Date(`${targetIso}T12:00:00Z`).getTime()
  return Math.round((b - a) / 86_400_000)
}

type AvailSlot = { id: string; courtId: string; startTime: string; endTime: string }

async function openOwnerCalendarOnDate(page: Page, targetIso: string) {
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner\/calendar/)
  await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 25_000 })

  const delta = dayOffsetFromToday(targetIso)
  if (delta === 0) return

  const navBtn = delta > 0
    ? page.getByRole('button', { name: 'ماه بعد' })
    : page.getByRole('button', { name: 'ماه قبل' })
  const steps = Math.abs(delta)
  for (let i = 0; i < steps; i++) {
    const calRefresh = page.waitForResponse(
      (res) => res.url().includes('/api/owner/calendar') && res.request().method() === 'GET',
      { timeout: 20_000 },
    )
    await navBtn.click()
    await calRefresh
  }
}

async function clickOwnerCalendarSlot(page: Page, slotId: string) {
  const cell = page.locator(`button[data-owner-cal-slot="${slotId}"]`)
  await expect(cell).toBeVisible({ timeout: 20_000 })
  await cell.scrollIntoViewIfNeeded()
  await cell.click({ timeout: 15_000 })
}

async function loadClubRacket(page: Page) {
  const clubRes = await page.request.get(`/api/clubs/${CLUB_SLUG}`)
  expect(clubRes.ok()).toBeTruthy()
  const club = await clubRes.json() as {
    equipment?: Array<{ id: string; nameFa?: string }>
  }
  return (club.equipment || []).find((e) => (e.nameFa || '').includes('راکت'))
}

async function findBookableSlot(page: Page) {
  for (const offset of [2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const date = addDaysIso(todayIsoTehran(), offset)
    const res = await page.request.get(`/api/slots/available?club=${CLUB_SLUG}&date=${date}`)
    if (!res.ok()) continue
    const slots = await res.json() as AvailSlot[]
    if (slots[0]) return { date, slot: slots[0] }
  }
  return null
}

test('IB-101 owner رزرو فعلی shows racket quantity 2 (API + drawer)', async ({ page }) => {
  test.setTimeout(180_000)

  await loginOwnerPassword(page)
  const bookable = await findBookableSlot(page)
  test.skip(!bookable, 'no free slot in the next week')

  const racket = await loadClubRacket(page)
  test.skip(!racket?.id, 'seed racket equipment missing')

  const booked = await page.evaluate(async ({ slotId, racketId }) => {
    const body = {
      slotId,
      guestName: 'تست',
      guestFamily: 'تجهیزات',
      guestMobile: '09129998877',
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
      equipmentIds: [racketId],
      equipmentQuantities: { [racketId]: 2 },
      displayStatus: 'RESERVED',
    }
    const res = await fetch('/api/owner/reserve', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, json }
  }, { slotId: bookable!.slot.id, racketId: racket.id })
  expect(booked.ok, JSON.stringify(booked)).toBeTruthy()

  const cal = await page.evaluate(async (date) => {
    const res = await fetch(`/api/owner/calendar?date=${encodeURIComponent(date)}`, { credentials: 'include' })
    return res.json()
  }, bookable!.date) as {
    slots?: Array<{
      id: string
      booking?: { bookingEquipments?: Array<{ equipmentId: string; quantity?: number }> } | null
    }>
  }
  const row = (cal.slots || []).find((s) => s.id === bookable!.slot.id)
  const equip = row?.booking?.bookingEquipments?.find((be) => be.equipmentId === racket.id)
  expect(equip?.quantity).toBe(2)

  await page.goto('/owner/calendar')
  await openOwnerCalendarOnDate(page, bookable!.date)

  const cell = page.locator(`button[data-owner-cal-slot="${bookable!.slot.id}"]`)
  await expect(cell).toBeVisible({ timeout: 20_000 })
  await expect(cell.locator('.canva-cal-grid-cell-label')).toContainText('تست تجهیزات')
  await expect(cell.locator('.canva-cal-grid-equip')).toContainText(/×۲/)

  // Regression: note body copy must stay in-flow (old canva-cal-grid-note was absolute ★ chrome).
  await expect(cell.locator('.canva-cal-grid-note')).toHaveCount(0)
  const labelBox = await cell.locator('.canva-cal-grid-cell-label').boundingBox()
  const equipBox = await cell.locator('.canva-cal-grid-equip').boundingBox()
  expect(labelBox && equipBox).toBeTruthy()
  if (labelBox && equipBox) {
    expect(equipBox.y).toBeGreaterThanOrEqual(labelBox.y + labelBox.height - 1)
    // Same logical start edge (no staircase indent).
    expect(Math.abs(equipBox.x - labelBox.x)).toBeLessThanOrEqual(2)
  }

  // Short intentional pay chip — must not truncate to an unreadable stub like «پرداخ…».
  const payChip = cell.locator('.canva-slot-pay-chip')
  await expect(payChip).toBeVisible()
  await expect(payChip).toHaveText(/^(پرداخت|بدهی|در انتظار)$/)
  const payText = ((await payChip.textContent()) || '').trim()
  expect(payText.includes('…') || payText.endsWith('...')).toBeFalsy()

  await clickOwnerCalendarSlot(page, bookable!.slot.id)

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible({ timeout: 15_000 })
  await expect(dialog.getByText('تجهیزات', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/×۲/)).toBeVisible()

  const side = page.locator('.canva-cal-side')
  if (await side.isVisible()) {
    await expect(side.getByText(/×۲/)).toBeVisible()
  }
})