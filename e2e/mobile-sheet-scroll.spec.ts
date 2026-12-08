import { test, expect, type Page } from '@playwright/test'

async function loginOwnerPassword(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
}

async function openOwnerEquipmentSheet(page: Page) {
  await page.setViewportSize({ width: 390, height: 520 })
  await page.goto('/owner/equipments')
  await page.waitForURL(/\/owner\/equipments/)
  await page.waitForLoadState('networkidle')
  await page.locator('button.canva-equip-add').first().click()
  await expect(page.locator('[data-app-modal-overlay] .canva-sheet-dialog')).toBeVisible({ timeout: 15_000 })
}

/**
 * IB-82 — bottom sheets must use one phone scroll surface (dialog), not overlay + nested bodies.
 */
test.describe('mobile sheet scroll (IB-82)', () => {
  test('owner equipment sheet focus keeps overlay at scrollTop 0', async ({ page }) => {
    await loginOwnerPassword(page)
    await openOwnerEquipmentSheet(page)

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
    expect(metrics.inputTop).toBeLessThan(420)
  })

  test('canva-input class is at least 16px on phone (iOS zoom guard)', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.setViewportSize({ width: 390, height: 844 })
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