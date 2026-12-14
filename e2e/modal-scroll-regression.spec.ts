import { test, expect, type Page } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'
import {
  MODAL_SCROLL_VIEWPORTS,
  type ModalScrollViewportName,
  assertModalScrollSurface,
  injectModalTallPad,
  loginOwnerPassword,
} from './helpers/modal-scroll.ts'
import { pickFreeClubSlot } from './helpers/club-booking.ts'

type ModalCase = {
  id: string
  kind: 'sheet' | 'checkout' | 'centered' | 'drawer'
  actionSelector: string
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
  await addBtn.click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

async function openOwnerMoreSheet(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/calendar')
  await page.getByRole('button', { name: 'بیشتر' }).click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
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
  await page.getByRole('button', { name: '+ افزودن' }).click()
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
  await page.goto('/owner/finance')
  const rowBtn = page.locator('.canva-finance-table tbody button').first()
  if (!(await rowBtn.isVisible().catch(() => false))) {
    test.skip()
    return
  }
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

async function openOwnerAccountDrawer(page: Page) {
  await loginOwnerPassword(page)
  await page.goto('/owner/calendar')
  await page.locator('.canva-owner-avatar').first().click()
  await expect(page.locator('.canva-account-drawer[role="dialog"]')).toBeVisible({ timeout: 10_000 })
}

async function openCoachScheduleDateSheet(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'coach@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
  await page.goto('/coach/schedule')
  await page.locator('button.canva-cal-date-nav-label').click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

async function openAdminApplicationSheet(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'admin@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
  await page.goto('/admin/applications')
  const approveBtn = page.getByRole('button', { name: 'تأیید' }).first()
  if (!(await approveBtn.isVisible().catch(() => false))) {
    test.skip()
    return
  }
  await approveBtn.click()
  await expect(page.locator('[data-app-modal-overlay]')).toBeVisible({ timeout: 15_000 })
}

async function openAthleteBookingDetail(page: Page) {
  await loginAthleteViaApi(page)
  await page.goto('/athlete/bookings')
  const card = page.locator('.canva-history-card').first()
  if (!(await card.isVisible().catch(() => false))) {
    test.skip()
    return
  }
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
    actionSelector: '[data-test-tall-pad]',
    open: openHomeDateSheet,
  },
  {
    id: 'auth-otp-centered',
    kind: 'centered',
    actionSelector: '[data-app-modal-overlay] button[type="submit"]',
    open: openAuthCentered,
  },
  {
    id: 'athlete-booking-confirm',
    kind: 'checkout',
    actionSelector: '.canva-confirm-book-footer .canva-confirm-book-cta',
    open: openAthleteCheckout,
    timeout: 120_000,
  },
  {
    id: 'owner-equipment-form',
    kind: 'sheet',
    actionSelector: '[data-test-tall-pad]',
    open: openOwnerEquipmentSheet,
  },
  {
    id: 'owner-packages-create',
    kind: 'sheet',
    actionSelector: '.canva-sheet-dialog .canva-owner-save-cta, .canva-sheet-dialog button[type="submit"]',
    open: openOwnerPackagesSheet,
  },
  {
    id: 'owner-more-sheet',
    kind: 'sheet',
    actionSelector: '.canva-more-tile:last-of-type',
    open: openOwnerMoreSheet,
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
    actionSelector: '.canva-account-drawer-close',
    open: openOwnerAccountDrawer,
    padTarget: '.canva-account-menu',
  },
  {
    id: 'coach-schedule-date',
    kind: 'sheet',
    actionSelector: '[data-test-tall-pad]',
    open: openCoachScheduleDateSheet,
  },
  {
    id: 'admin-application-review',
    kind: 'sheet',
    actionSelector: '[data-app-modal-overlay] .canva-black-cta, [data-app-modal-overlay] button[type="submit"]',
    open: openAdminApplicationSheet,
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
        await injectModalTallPad(page, modalCase.padTarget)
        await assertModalScrollSurface(page, {
          kind: modalCase.kind,
          actionSelector: modalCase.actionSelector,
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