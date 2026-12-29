import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { isOwnerPanelDesktopProject, loginOwnerPassword } from './helpers/owner-panel.ts'
import {
  installIosKeyboardViewportMock,
  pinIosKeyboardCssVars,
} from './helpers/ios-keyboard-viewport.ts'

async function simulateIosKeyboard(page: Page, vvHeight = 380, keyboardInset = 320) {
  await page.evaluate(
    ({ vvHeight, keyboardInset }) => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', `${keyboardInset}px`)
      document.documentElement.style.setProperty('--app-vv-height', `${vvHeight}px`)
    },
    { vvHeight, keyboardInset },
  )
}

async function openWalkInReserveSheet(page: Page) {
  await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 20_000 })
  const freeCell = page.locator(
    'button.canva-cal-grid-cell.slot-free, button.canva-cal-grid-cell.slot-past',
  ).first()
  await freeCell.click()
  await expect(page.locator('.canva-selection-bar')).toBeVisible({ timeout: 10_000 })
  await page.locator('.canva-selection-bar-btn-primary').click()
  await expect(page.locator('#owner-reserve-guest-name')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('.popup-redesign.canva-owner-slot-modal')).toBeVisible()
}

function visibleVvHeight(page: Page) {
  return page.evaluate(() => {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--app-vv-height')
  const parsed = Number.parseFloat(raw)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : window.innerHeight
  })
}

async function assertFieldAndSubmitInViewport(
  page: Page,
  fieldSelector: string,
  submitPattern: RegExp,
) {
  const field = page.locator(fieldSelector)
  await field.click()
  await page.waitForTimeout(400)
  await pinIosKeyboardCssVars(page, 380, 320)
  await page.waitForTimeout(80)
  const vvHeight = await visibleVvHeight(page)
  const metrics = await page.evaluate(({ fieldSel, submitSource }) => {
    document.documentElement.setAttribute('data-app-keyboard', 'open')
    document.documentElement.style.setProperty('--app-vv-height', '380px')
    const submitText = new RegExp(submitSource)
    const fieldEl = document.querySelector(fieldSel) as HTMLElement | null
    const submit = [...document.querySelectorAll('button')].find((btn) =>
      submitText.test(btn.textContent || ''),
    )
    const overlay = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
    const shell = document.querySelector('[data-app-modal-sheet-shell]') as HTMLElement | null
    const fieldRect = fieldEl?.getBoundingClientRect()
    const submitRect = submit?.getBoundingClientRect()
    const dialog = document.querySelector('.popup-redesign.canva-owner-slot-modal') as HTMLElement | null
    const dialogRect = dialog?.getBoundingClientRect()
    return {
      overlayScrollTop: overlay?.scrollTop ?? 0,
      shellAlign: shell ? getComputedStyle(shell).alignItems : '',
      fieldTop: fieldRect?.top ?? 999,
      fieldBottom: fieldRect?.bottom ?? 0,
      submitTop: submitRect?.top ?? 999,
      submitBottom: submitRect?.bottom ?? 0,
      dialogBottom: dialogRect?.bottom ?? 0,
    }
  }, { fieldSel: fieldSelector, submitSource: submitPattern.source })

  expect(metrics.overlayScrollTop).toBeLessThan(8)
  expect(metrics.fieldTop).toBeGreaterThan(4)
  expect(metrics.fieldBottom).toBeLessThanOrEqual(metrics.dialogBottom + 2)
  expect(metrics.submitBottom).toBeLessThanOrEqual(metrics.dialogBottom + 2)
  expect(metrics.dialogBottom).toBeLessThanOrEqual(vvHeight + 8)
  await expect(field).toBeVisible()

  await page.evaluate(() => {
    const body = document.querySelector(
      '.popup-redesign.canva-owner-slot-modal .venus-modal-panel-body',
    ) as HTMLElement | null
    if (body) body.scrollTop = body.scrollHeight
  })
  await page.waitForTimeout(120)
  await pinIosKeyboardCssVars(page, 380, 320)
  const submitBottom = await page.evaluate((submitSource) => {
    const submit = [...document.querySelectorAll('button')].find((btn) =>
      new RegExp(submitSource).test(btn.textContent || ''),
    )
    const dialog = document.querySelector('.popup-redesign.canva-owner-slot-modal')?.getBoundingClientRect()
    return {
      submitBottom: submit?.getBoundingClientRect().bottom ?? 999,
      dialogBottom: dialog?.bottom ?? 0,
    }
  }, submitPattern.source)
  expect(submitBottom.submitBottom).toBeLessThanOrEqual(submitBottom.dialogBottom + 2)
}

test.describe('owner guest reserve sheet keyboard IB-127', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    const phoneProject = testInfo.project.name !== 'owner-panel-desktop'
    if (phoneProject) {
      await installIosKeyboardViewportMock(page, { vvHeight: 380 })
    }
    await loginOwnerPassword(page)
  })

  test('phone: guest sheet opens top-pinned before any field focus', async ({ page }) => {
    test.setTimeout(60_000)
    test.skip(isOwnerPanelDesktopProject(), 'phone-only')
    await page.setViewportSize({ width: 390, height: 844 })
    await openWalkInReserveSheet(page)
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector('[data-app-modal-sheet-shell]') as HTMLElement | null
      const dialog = document.querySelector('.popup-redesign.canva-owner-slot-modal') as HTMLElement | null
      const dialogRect = dialog?.getBoundingClientRect()
      return {
        shellAlign: shell ? getComputedStyle(shell).alignItems : '',
        dialogTop: dialogRect?.top ?? 999,
        dialogMarginTop: dialog ? getComputedStyle(dialog).marginTop : '',
      }
    })
    expect(metrics.shellAlign).toBe('flex-start')
    expect(metrics.dialogTop).toBeLessThan(96)
    expect(metrics.dialogMarginTop).toBe('0px')
    await expect(page.locator('[data-owner-reserve-season]')).toBeVisible()
  })

  test('phone: walk-in reserve (ثبت رزرو مهمان) keeps each field + CTA above keyboard', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    test.skip(isOwnerPanelDesktopProject(), 'iOS keyboard layout is phone-only')
    await page.setViewportSize({ width: 390, height: 844 })
    await openWalkInReserveSheet(page)
    await expect(page.getByRole('dialog')).toContainText('ثبت رزرو مهمان')

    await simulateIosKeyboard(page)

    const fields = [
      '#owner-reserve-guest-name',
      '#owner-reserve-guest-family',
      '#owner-reserve-guest-mobile',
    ]
    for (const selector of fields) {
      await assertFieldAndSubmitInViewport(page, selector, /ثبت رزرو/)
    }
  })

  test('phone: focus cycle does not jump sheet — booking stays reachable (IB-127 / msg 1502)', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    test.skip(isOwnerPanelDesktopProject(), 'iOS keyboard layout is phone-only')
    await page.setViewportSize({ width: 390, height: 844 })
    await openWalkInReserveSheet(page)
    await simulateIosKeyboard(page)

    const dialog = page.locator('.popup-redesign.canva-owner-slot-modal')
    await page.locator('#owner-reserve-guest-name').fill('بهناز')
    const tops: number[] = []
    for (const selector of ['#owner-reserve-guest-name', '#owner-reserve-guest-family', '#owner-reserve-guest-mobile']) {
      await page.locator(selector).click()
      await page.waitForTimeout(220)
      const snap = await page.evaluate(() => {
        const dialogEl = document.querySelector('.popup-redesign.canva-owner-slot-modal') as HTMLElement | null
        const overlay = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
        return {
          dialogTop: dialogEl?.getBoundingClientRect().top ?? 999,
          overlayScrollTop: overlay?.scrollTop ?? 0,
        }
      })
      tops.push(snap.dialogTop)
      expect(snap.overlayScrollTop).toBeLessThan(8)
    }
    const jump = Math.max(...tops) - Math.min(...tops)
    expect(jump).toBeLessThan(28)

    await page.locator('#owner-reserve-guest-mobile').fill('09121234567')
    const submit = page.locator('.canva-sheet-submit').filter({ hasText: /ثبت رزرو/ })
    await expect(submit).toBeVisible()
    await expect(dialog).toBeVisible()
  })

  test('phone: first focus pins sheet via :focus-within without faking keyboard flag', async ({
    page,
  }) => {
    test.setTimeout(60_000)
    test.skip(isOwnerPanelDesktopProject(), 'phone-only')
    await page.setViewportSize({ width: 390, height: 844 })
    await openWalkInReserveSheet(page)
    const shell = page.locator('[data-app-modal-sheet-shell]')
    await page.locator('#owner-reserve-guest-name').click()
    await page.waitForTimeout(100)
    await expect(shell).toBeVisible()
    expect(await shell.evaluate((el) => getComputedStyle(el).alignItems)).toBe('flex-start')
    const overlayScroll = await page.evaluate(() => {
      const overlay = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
      return overlay?.scrollTop ?? 0
    })
    expect(overlayScroll).toBeLessThan(8)
  })

  test('phone: legacy حضوری walk-in title path still uses popup-redesign sheet', async ({
    page,
  }) => {
    test.setTimeout(60_000)
    test.skip(isOwnerPanelDesktopProject(), 'phone-only')
    await page.setViewportSize({ width: 390, height: 844 })
    await openWalkInReserveSheet(page)
    await simulateIosKeyboard(page)
    await page.locator('#owner-reserve-guest-name').click()
    const shell = page.locator('[data-app-modal-sheet-shell]')
    await expect(shell).toBeVisible()
    const alignItems = await shell.evaluate((el) => getComputedStyle(el).alignItems)
    expect(alignItems).toBe('flex-start')
  })

  test('phone: fill guest walk-in and open pay confirm with keyboard up (IB-127 booking)', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    test.skip(isOwnerPanelDesktopProject(), 'phone-only')
    await page.setViewportSize({ width: 390, height: 844 })
    await openWalkInReserveSheet(page)
    await simulateIosKeyboard(page, 380, 320)

    await page.locator('#owner-reserve-guest-name').fill('بهناز')
    await page.locator('#owner-reserve-guest-family').fill('تست')
    await page.locator('#owner-reserve-guest-mobile').click()
    await page.locator('#owner-reserve-guest-mobile').fill('09121234567')
    await page.waitForTimeout(450)
    await pinIosKeyboardCssVars(page, 380, 320)

    const submit = page.locator('.canva-sheet-submit').filter({ hasText: /ثبت رزرو/ })
    await expect(submit).toBeVisible()
    const band = await page.evaluate(() => {
      const dialog = document.querySelector('.popup-redesign.canva-owner-slot-modal')?.getBoundingClientRect()
      const submitEl = [...document.querySelectorAll('button')].find((b) => /ثبت رزرو/.test(b.textContent || ''))
      const submitRect = submitEl?.getBoundingClientRect()
      const mobile = document.getElementById('owner-reserve-guest-mobile')?.getBoundingClientRect()
      return {
        dialogBottom: dialog?.bottom ?? 0,
        submitBottom: submitRect?.bottom ?? 999,
        mobileBottom: mobile?.bottom ?? 999,
        overlayScrollTop: (document.querySelector('[data-app-modal-overlay]') as HTMLElement | null)?.scrollTop ?? 0,
      }
    })
    expect(band.overlayScrollTop).toBeLessThan(8)
    expect(band.submitBottom).toBeLessThanOrEqual(band.dialogBottom + 2)
    expect(band.mobileBottom).toBeLessThanOrEqual(band.dialogBottom + 2)

    await submit.click()
    await expect(
      page.locator('.canva-desk-pay-panel').getByRole('heading', { name: 'تایید رزرو میز' }),
    ).toBeVisible({ timeout: 15_000 })
  })

  test('desktop: guest reserve sheet unchanged with usable fields', async ({ page }) => {
    test.skip(!isOwnerPanelDesktopProject(), 'desktop layout regression')
    await page.setViewportSize({ width: 1366, height: 768 })
    await openWalkInReserveSheet(page)
    const dialog = page.locator('.popup-redesign.canva-owner-slot-modal')
    await expect(dialog).toBeVisible()
    const box = await dialog.boundingBox()
    expect(box).not.toBeNull()
    if (box) {
      expect(box.y + box.height).toBeLessThanOrEqual(768 + 4)
      expect(box.y).toBeGreaterThan(-2)
    }
    await page.locator('#owner-reserve-guest-name').fill('تست')
    const topBefore = (await dialog.boundingBox())?.y ?? 0
    await page.locator('#owner-reserve-guest-family').fill('مهمان')
    await page.locator('#owner-reserve-guest-mobile').fill('09121234567')
    const topAfter = (await dialog.boundingBox())?.y ?? 0
    expect(Math.abs(topAfter - topBefore)).toBeLessThan(12)
    await expect(page.locator('.canva-sheet-submit').filter({ hasText: /ثبت رزرو/ })).toBeVisible()
  })
})