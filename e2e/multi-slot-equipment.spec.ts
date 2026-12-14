import { test, expect, type Page } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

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

type AvailSlot = {
  id: string
  courtId: string
  startTime: string
  endTime: string
}

const mobileViewport = { width: 390, height: 844 }
const desktopViewport = { width: 1366, height: 768 }

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
}

async function fetchFreeConsecutivePair(page: Page, date: string) {
  const res = await page.request.get(`/api/slots/available?club=${CLUB_SLUG}&date=${date}`)
  expect(res.ok()).toBeTruthy()
  const slots = await res.json() as AvailSlot[]
  const byCourt = new Map<string, AvailSlot[]>()
  for (const slot of slots) {
    const list = byCourt.get(slot.courtId) || []
    list.push(slot)
    byCourt.set(slot.courtId, list)
  }
  for (const list of byCourt.values()) {
    list.sort((a, b) => a.startTime.localeCompare(b.startTime))
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i]!
      const b = list[i + 1]!
      if (a.endTime.slice(0, 5) === b.startTime.slice(0, 5)) {
        return { date, slotA: a, slotB: b }
      }
    }
  }
  return null
}

async function loadClubRacket(page: Page) {
  const clubRes = await page.request.get(`/api/clubs/${CLUB_SLUG}`)
  expect(clubRes.ok()).toBeTruthy()
  const club = await clubRes.json() as {
    equipment?: Array<{ id: string; nameFa?: string; price?: number }>
  }
  return (club.equipment || []).find((e) => (e.nameFa || '').includes('راکت'))
}

async function findBookablePair(page: Page) {
  for (const offset of [2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const date = addDaysIso(todayIsoTehran(), offset)
    const pair = await fetchFreeConsecutivePair(page, date)
    if (pair) return pair
  }
  return null
}

async function assertOwnerDrawerShowsRacket(page: Page) {
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 })
  const racketRow = page.locator('label').filter({ hasText: 'راکت' })
  await expect(racketRow.first()).toBeVisible()
  await expect(racketRow.first().locator('input[type="checkbox"]')).toBeChecked()
}

test('IB-94 multi-slot racket charge + owner drawer (390×844 and 1366×768)', async ({ page }) => {
  test.setTimeout(180_000)

  await loginAthleteViaApi(page)
  const pair = await findBookablePair(page)
  test.skip(!pair, 'no consecutive free slots in the next week')

  const racket = await loadClubRacket(page)
  test.skip(!racket?.id, 'seed racket equipment missing')
  const equipmentPrice = Number(racket.price || 0)

  const bookRes = await page.request.post('/api/bookings/court', {
    data: {
      slotIds: [pair!.slotA.id, pair!.slotB.id],
      equipmentIds: [racket.id],
      equipmentQuantities: { [racket.id]: 1 },
    },
  })
  const booked = await bookRes.json() as { totalAmount?: number; bookingIds?: string[] }
  expect(bookRes.ok(), JSON.stringify(booked)).toBeTruthy()
  expect(booked.bookingIds?.length).toBe(2)
  if (equipmentPrice > 0) {
    expect(booked.totalAmount).toBeGreaterThanOrEqual(equipmentPrice * 2)
  }

  await loginOwnerPassword(page)

  const calRes = await page.request.get(`/api/owner/calendar?date=${pair!.date}`)
  expect(calRes.ok()).toBeTruthy()
  const cal = await calRes.json() as {
    slots?: Array<{
      id: string
      booking?: { bookingEquipments?: Array<{ equipmentId: string }> } | null
    }>
  }
  for (const slotId of [pair!.slotA.id, pair!.slotB.id]) {
    const row = (cal.slots || []).find((s) => s.id === slotId)
    expect(row?.booking?.bookingEquipments?.some((be) => be.equipmentId === racket.id)).toBe(true)
  }

  for (const size of [mobileViewport, desktopViewport]) {
    await page.setViewportSize(size)
    await page.goto(`/owner/calendar?date=${pair!.date}`)
    await page.waitForURL(/\/owner\/calendar/)
    await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 25_000 })

    for (const slotId of [pair!.slotA.id, pair!.slotB.id]) {
      await page.locator(`[data-owner-cal-slot="${slotId}"]`).click()
      await assertOwnerDrawerShowsRacket(page)
      await page.keyboard.press('Escape')
    }
  }
})