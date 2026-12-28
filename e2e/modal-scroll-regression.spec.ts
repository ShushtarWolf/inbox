import { test, expect, type Page } from '@playwright/test'
import { gotoAthletePastBookingCard } from './helpers/athlete-bookings-history.ts'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'
import {
  MODAL_SCROLL_VIEWPORTS,
  type ModalScrollViewportName,
  assertModalScrollSurface,
  unlockAdminSecret,
  E2E_ADMIN_SECRET,
} from './helpers/modal-scroll.ts'
import { pickFreeClubSlot } from './helpers/club-booking.ts'
import {
  gotoOwnerFinance,
  loginOwnerPassword,
  openOwnerAccountDrawer,
  openOwnerMoreSheet,
} from './helpers/owner-panel.ts'

type ModalCase = {
  id: string
  kind: 'sheet' | 'checkout' | 'centered' | 'drawer'
  actionSelector: string
  actionHasText?: string | RegExp
  open: (page: Page) => Promise<void>
  padTarget?: string
  skipViewports?: ModalScrollViewportName[]
  timeout?: number
}

async function openHomeDateSheet(page: Page) {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const dateBtn = page.locator('#home-date-btn')
  await expect(dateBtn).toBeVisible({ timeout: 20_000 })
  await dateBtn.scrollIntoViewIfNeeded()
  await dateBtn.click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

async function openAuthCentered(page: Page) {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'ورود/ثبت نام' }).click()
  await expect(page.locator('[data-app-modal-overlay] [role="dialog"]')).toBeVisible({ timeout: 15_000 })
  await page
    .locator('[data-app-modal-overlay] button.canva-gate-btn-primary')
    .filter({ hasText: 'ثبت‌نام' })
    .click()
  await expect(page.getByRole('button', { name: 'ادامه' })).toBeVisible({ timeout: 10_000 })
}

async function openAthleteCheckout(page: Page) {
  await loginAthleteViaApi(page)
  await page.goto('/clubs/padel-zone-tehran')
  await page.evaluate(() => window.scrollTo(0, 500))
  await expect(page.getByRole('heading', { name: 'انتخاب تاریخ و زمان' })).toBeVisible({ timeout: 25_000 })
  const freeSlot = await pickFreeClubSlot(page)
  await freeSlot.click()
  await page.locator('.canva-club-book-cta').click()
  await expect(page.locator('.canva-confirm-book')).toBeVisible({ timeout: 15_000 })
}

async function openOwnerEquipmentSheet(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/equipments')
  await page.waitForURL(/\/owner\/equipments/)
  await page.waitForLoadState('networkidle')
  await page.locator('button.canva-equip-add').first().click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

async function openOwnerPackagesSheet(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/packages')
  const addBtn = page.getByRole('button', { name: '+ پکیج' })
  if (!(await addBtn.isVisible().catch(() => false))) {
    test.skip()
    return
  }
  const sheet = page.locator('[data-app-modal-overlay] .canva-sheet-dialog')
  await expect(async () => {
    await addBtn.click()
    await expect(sheet).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 15_000 })
}

async function openOwnerMoreSheetForScroll(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/calendar')
  await page.waitForURL(/\/owner\/calendar/)
  await openOwnerMoreSheet(page)
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.canva-more-sheet-body .canva-more-tile').first()).toBeVisible({ timeout: 20_000 })
}

async function openOwnerDiscountSheet(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/discounts')
  await page.getByRole('button', { name: '+ افزودن' }).first().click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

async function openOwnerCompetitionSheet(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/competitions')
  await page.waitForLoadState('networkidle')
  const addBtn = page.locator('button.canva-equip-add').first()
  await expect(addBtn, 'owner competitions add control (requires COMPETITIONS_ENABLED like CI)').toBeVisible({
    timeout: 20_000,
  })
  await addBtn.click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

async function openOwnerCrmWizard(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/crm')
  await page.locator('button.canva-black-cta').click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

async function openOwnerFinanceTxSheet(page: Page) {
  await loginOwnerPassword(page)
  const financeLoaded = page.waitForResponse(
    (res) => res.url().includes('/api/owner/finance') && res.ok(),
    { timeout: 40_000 },
  )
  await gotoOwnerFinance(page)
  await financeLoaded
  await page.getByRole('tab', { name: 'پرداخت‌ها' }).click()
  await expect(page.locator('#owner-finance-tx')).toBeVisible({ timeout: 20_000 })
  const sessionAll = page
    .locator('#owner-finance-tx .canva-session-filter-row')
    .first()
    .getByRole('button', { name: 'همه' })
  if (await sessionAll.isVisible().catch(() => false)) {
    await sessionAll.click()
  }
  const rowBtn = page
    .locator('button.canva-finance-table-btn, button.canva-finance-tx-card')
    .filter({ visible: true })
    .first()
  await expect(rowBtn).toBeVisible({ timeout: 30_000 })
  await rowBtn.scrollIntoViewIfNeeded()
  await rowBtn.click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

async function openOwnerCalendarReserveSheet(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/calendar')
  await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 20_000 })
  await page.locator('button.canva-cal-grid-cell.slot-free, button.canva-cal-grid-cell.slot-past').first().click()
  await expect(page.locator('.canva-selection-bar')).toBeVisible({ timeout: 10_000 })
  await page.locator('.canva-selection-bar-btn-primary').click()
  await expect(page.locator('.canva-owner-slot-modal')).toBeVisible({ timeout: 15_000 })
}

async function openOwnerAccountDrawerForScroll(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/calendar')
  await openOwnerAccountDrawer(page)
  await expect(page.locator('.canva-account-drawer[role="dialog"]')).toBeVisible({ timeout: 10_000 })
}

async function openOwnerCalendarDateSheet(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/calendar')
  await page.waitForLoadState('networkidle')
  const dateLabel = page.locator('button.canva-cal-date-nav-label')
  await expect(dateLabel).toBeVisible({ timeout: 25_000 })
  await dateLabel.click()
  await expect(page.locator('[data-app-modal-overlay] .canva-owner-date-body')).toBeVisible({ timeout: 15_000 })
}

async function openAdminApplicationSheet(page: Page) {
  const stamp = Date.now()
  const create = await page.request.post('/api/admin/clubs/applications', {
    headers: { 'x-admin-secret': E2E_ADMIN_SECRET },
    data: {
      clubName: `E2E Modal Club ${stamp}`,
      city: 'تهران',
      contactName: 'تست مدال',
      contactEmail: `e2e-modal-${stamp}@inbox.local`,
      sport: 'padel',
    },
  })
  expect(create.ok()).toBeTruthy()
  await unlockAdminSecret(page, '/admin/applications')
  await expect
    .poll(async () => page.locator('table').getByRole('button', { name: 'تأیید' }).count(), {
      timeout: 40_000,
    })
    .toBeGreaterThan(0)
  const approveBtn = page.locator('table').getByRole('button', { name: 'تأیید' }).first()
  await expect(approveBtn).toBeVisible({ timeout: 25_000 })
  await approveBtn.click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

async function openAthleteBookingDetail(page: Page) {
  await loginAthleteViaApi(page)
  const card = await gotoAthletePastBookingCard(page)
  await card.click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

async function openCanvaConfirmEquipmentDelete(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/equipments')
  await page.waitForURL(/\/owner\/equipments/)
  const row = page.locator('button.canva-equip-row').first()
  if (!(await row.isVisible().catch(() => false))) {
    test.skip()
    return
  }
  await row.click()
  await page.getByRole('button', { name: 'حذف' }).click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

const MODAL_CASES: ModalCase[] = [
  {
    id: 'home-date-picker',
    kind: 'sheet',
    actionSelector: '[data-app-modal-overlay] button[type="button"]',
    open: openHomeDateSheet,
    padTarget: '.canva-sheet-dialog',
  },
  {
    id: 'auth-otp-centered',
    kind: 'centered',
    actionSelector: '[data-app-modal-overlay] button.canva-gate-btn-primary',
    actionHasText: 'ادامه',
    open: openAuthCentered,
    padTarget: '[data-app-modal-overlay] [role="dialog"] .app-modal-body',
  },
  {
    id: 'athlete-booking-confirm',
    kind: 'checkout',
    actionSelector: '.canva-confirm-book-footer .canva-confirm-book-cta',
    open: openAthleteCheckout,
    padTarget: '.canva-confirm-book .canva-auth-body',
    timeout: 120_000,
  },
  {
    id: 'owner-equipment-form',
    kind: 'sheet',
    actionSelector: '.canva-sheet-dialog .canva-black-cta, .canva-sheet-dialog .canva-gate-btn-primary, .canva-sheet-dialog button[type="submit"]',
    open: openOwnerEquipmentSheet,
    padTarget: '.canva-sheet-dialog .app-modal-body-sheet',
  },
  {
    id: 'owner-packages-create',
    kind: 'sheet',
    actionSelector: '.canva-sheet-dialog .canva-cta, .canva-sheet-dialog .canva-owner-save-cta, .canva-sheet-dialog button[type="submit"]',
    open: openOwnerPackagesSheet,
  },
  {
    id: 'owner-more-sheet',
    kind: 'sheet',
    actionSelector: '.canva-more-sheet-body .canva-more-tile',
    open: openOwnerMoreSheetForScroll,
    padTarget: '.canva-more-sheet-body',
  },
  {
    id: 'owner-discount-form',
    kind: 'sheet',
    actionSelector: '.canva-sheet-dialog .canva-black-cta, .canva-sheet-dialog button[type="submit"]',
    open: openOwnerDiscountSheet,
  },
  {
    id: 'owner-competition-form',
    kind: 'sheet',
    actionSelector: '.canva-sheet-dialog .canva-black-cta',
    open: openOwnerCompetitionSheet,
  },
  {
    id: 'owner-crm-wizard',
    kind: 'sheet',
    actionSelector: '.canva-sheet-dialog .canva-black-cta, .canva-sheet-dialog button[type="submit"]',
    open: openOwnerCrmWizard,
  },
  {
    id: 'owner-finance-tx-detail',
    kind: 'sheet',
    actionSelector: '.canva-sheet-dialog .canva-black-cta',
    open: openOwnerFinanceTxSheet,
  },
  {
    id: 'owner-calendar-reserve',
    kind: 'sheet',
    actionSelector: '.canva-owner-slot-modal .canva-sheet-submit',
    open: openOwnerCalendarReserveSheet,
  },
  {
    id: 'owner-account-drawer',
    kind: 'drawer',
    actionSelector: '.canva-account-drawer-close, .canva-account-drawer .popup-redesign-close',
    open: openOwnerAccountDrawerForScroll,
    padTarget: '.canva-account-menu',
  },
  {
    id: 'owner-calendar-date',
    kind: 'centered',
    actionSelector: '.canva-owner-date-body button.jalali-calendar-today-footer',
    open: openOwnerCalendarDateSheet,
    padTarget: '[data-app-modal-overlay] .app-modal-body',
  },
  {
    id: 'admin-application-review',
    kind: 'sheet',
    actionSelector: '.canva-sheet-dialog button.canva-gate-btn-primary',
    actionHasText: 'تأیید',
    open: openAdminApplicationSheet,
    padTarget: '.canva-sheet-dialog .canva-auth-body',
  },
  {
    id: 'athlete-booking-detail',
    kind: 'sheet',
    actionSelector: '.canva-sheet-dialog .canva-gate-btn-primary, .canva-sheet-dialog .canva-gate-btn-secondary',
    open: openAthleteBookingDetail,
  },
  {
    id: 'canva-confirm-delete',
    kind: 'sheet',
    actionSelector: '.canva-sheet-dialog .canva-gate-btn-primary',
    open: openCanvaConfirmEquipmentDelete,
  },
]

for (const modalCase of MODAL_CASES) {
  test.describe(`modal scroll: ${modalCase.id}`, () => {
    for (const [vpName, size] of Object.entries(MODAL_SCROLL_VIEWPORTS)) {
      const vp = vpName as ModalScrollViewportName
      if (modalCase.skipViewports?.includes(vp)) continue

      test(`${vp} (${size.width}x${size.height})`, async ({ page }) => {
        test.setTimeout(modalCase.timeout ?? 90_000)
        await page.setViewportSize(size)
        await modalCase.open(page)
        await assertModalScrollSurface(page, {
          kind: modalCase.kind,
          actionSelector: modalCase.actionSelector,
          actionHasText: modalCase.actionHasText,
          padTarget: modalCase.padTarget,
        })
      })
    }
  })
}

test.describe('modal scroll: keyboard-open athlete discount', () => {
  test('mobileShort uses dialog scroll surface', async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize(MODAL_SCROLL_VIEWPORTS.mobileShort)
    await openAthleteCheckout(page)
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '280px')
      document.documentElement.style.setProperty('--app-vv-height', '390px')
    })
    const discount = page.locator('#confirm-discount')
    await discount.scrollIntoViewIfNeeded()
    await discount.click()
    await expect(discount).toBeVisible()
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(4)
  })
})