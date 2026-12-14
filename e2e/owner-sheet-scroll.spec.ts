import { test, expect } from '@playwright/test'
import {
  isOwnerPanelDesktopProject,
  loginOwnerPassword,
  waitForOwnerAuthHydrated,
} from './helpers/owner-panel.ts'

/**
 * IB-82 — owner bottom sheets: one phone scroll surface (dialog), not overlay + nested bodies.
 * IB-89 — sheet scroll regression bucket (owner equipment focus path).
 */
test.describe('owner sheet scroll (IB-82 / IB-89)', () => {
  test('owner equipment sheet focus keeps overlay at scrollTop 0', async ({ page }) => {
    test.skip(isOwnerPanelDesktopProject(), 'keyboard-open sheet metrics target phone chrome')
    await loginOwnerPassword(page)
    await page.goto('/owner/equipments')
    await page.waitForURL(/\/owner\/equipments/)
    await waitForOwnerAuthHydrated(page)
    await page.getByRole('button', { name: '+ افزودن' }).first().click()
    await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })

    const nameInput = page.locator('.canva-sheet-dialog input.neo-input').first()
    await nameInput.scrollIntoViewIfNeeded()

    await page.evaluate(() => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', '280px')
      document.documentElement.style.setProperty('--app-vv-height', '420px')
    })
    await nameInput.click()
    await page.waitForTimeout(200)

    const metrics = await page.evaluate(() => {
      const overlayEl = document.querySelector('[data-app-modal-overlay]') as HTMLElement | null
      const inputEl = document.querySelector('.canva-sheet-dialog input.neo-input') as HTMLElement | null
      return {
        overlayScrollTop: overlayEl?.scrollTop ?? 0,
        inputTop: inputEl?.getBoundingClientRect().top ?? 0,
        overlayOverflow: overlayEl ? getComputedStyle(overlayEl).overflowY : '',
      }
    })

    expect(metrics.overlayScrollTop).toBeLessThan(8)
    expect(metrics.overlayOverflow).toBe('hidden')
    await expect(nameInput).toBeVisible()
    expect(metrics.inputTop).toBeGreaterThan(8)
    // WebKit may not shrink layout from simulated --app-vv-height; overlay scrollTop is the IB-82 guard.
    const vvCap = await page.evaluate(() => {
      const raw = getComputedStyle(document.documentElement).getPropertyValue('--app-vv-height')
      const n = parseFloat(raw)
      return Number.isFinite(n) && n > 0 ? n + 240 : window.innerHeight
    })
    expect(metrics.inputTop).toBeLessThan(vvCap)
  })

  test('desktop owner sheet dialog scrolls flat form content (IB-89)', async ({ page }) => {
    test.skip(!isOwnerPanelDesktopProject(), 'dialog scroll metrics target desktop sheets')
    await loginOwnerPassword(page)
    await page.goto('/owner/equipments')
    await page.waitForURL(/\/owner\/equipments/)
    await waitForOwnerAuthHydrated(page)
    await page.getByRole('button', { name: '+ افزودن' }).first().click()
    await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })

    await page.evaluate(() => {
      const inner = document.querySelector('.canva-sheet-dialog .app-modal-body-sheet') as HTMLElement | null
      if (!inner || inner.querySelector('[data-test-tall-pad]')) return
      const pad = document.createElement('div')
      pad.setAttribute('data-test-tall-pad', '1')
      pad.style.height = `${Math.round(window.innerHeight * 1.2)}px`
      pad.style.flexShrink = '0'
      inner.appendChild(pad)
    })

    const beforeScroll = await page.evaluate(() => {
      const dialog = document.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const marker = document.querySelector('[data-test-tall-pad]') as HTMLElement | null
      const dialogRect = dialog?.getBoundingClientRect()
      const markerRect = marker?.getBoundingClientRect()
      return {
        dialogOverflow: dialog ? getComputedStyle(dialog).overflowY : '',
        scrollable: dialog ? dialog.scrollHeight > dialog.clientHeight + 4 : false,
        markerBelowFold: markerRect && dialogRect ? markerRect.bottom > dialogRect.bottom - 4 : false,
      }
    })

    expect(beforeScroll.dialogOverflow).toMatch(/auto|scroll/)
    expect(beforeScroll.scrollable).toBe(true)
    expect(beforeScroll.markerBelowFold).toBe(true)

    await page.evaluate(() => {
      const dialog = document.querySelector('.canva-sheet-dialog') as HTMLElement | null
      if (dialog) dialog.scrollTop = dialog.scrollHeight
    })
    await page.waitForTimeout(100)

    const afterScroll = await page.evaluate(() => {
      const dialog = document.querySelector('.canva-sheet-dialog') as HTMLElement | null
      const marker = document.querySelector('[data-test-tall-pad]') as HTMLElement | null
      const dialogRect = dialog?.getBoundingClientRect()
      const markerRect = marker?.getBoundingClientRect()
      const atScrollEnd = dialog
        ? dialog.scrollTop + dialog.clientHeight >= dialog.scrollHeight - 4
        : false
      return {
        dialogScrollTop: dialog?.scrollTop ?? 0,
        atScrollEnd,
        markerReachable: Boolean(
          markerRect && dialogRect && markerRect.bottom <= dialogRect.bottom + 2,
        ),
      }
    })
    expect(afterScroll.dialogScrollTop).toBeGreaterThan(8)
    expect(afterScroll.atScrollEnd).toBe(true)
    expect(afterScroll.markerReachable).toBe(true)
  })

  test('desktop owner equipment sheet opens and name field is reachable', async ({ page }) => {
    test.skip(!isOwnerPanelDesktopProject(), 'desktop sheet reachability guard')
    await loginOwnerPassword(page)
    await page.goto('/owner/equipments')
    await page.waitForURL(/\/owner\/equipments/)
    await waitForOwnerAuthHydrated(page)
    await page.getByRole('button', { name: '+ افزودن' }).first().click()
    await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
    const nameInput = page.locator('.canva-sheet-dialog input.neo-input').first()
    await nameInput.scrollIntoViewIfNeeded()
    await nameInput.fill('تست تجهیزات')
    await expect(nameInput).toHaveValue('تست تجهیزات')
  })

  test('canva-input class is at least 16px on phone (iOS zoom guard)', async ({ page }) => {
    test.skip(isOwnerPanelDesktopProject(), 'iOS zoom guard applies to phone owner chrome')
    await loginOwnerPassword(page)
    await page.goto('/owner/calendar')
    const fontSize = await page.evaluate(() => {
      const el = document.createElement('input')
      el.className = 'canva-input'
      document.body.appendChild(el)
      const size = window.getComputedStyle(el).fontSize
      el.remove()
      return size
    })
    expect(parseFloat(fontSize)).toBeGreaterThanOrEqual(16)
  })
})