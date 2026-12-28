import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  assertOwnerDeskInteractive,
  loginManagerPasswordThroughWelcome,
} from './helpers/manager-auth-welcome.ts'

const LAST_ROLE_COOKIE = 'inbox_last_role'

function cookieBaseUrl(baseURL?: string) {
  return (baseURL || 'http://127.0.0.1:3000').replace(/\/+$/, '')
}

type MarkedWindow = Window & { __ib118Document?: string }

async function press(page: Page, locator: Locator) {
  const mobile = (page.viewportSize()?.width || 1366) <= 430
  await expect(locator).toBeVisible({ timeout: 35_000 })
  await locator.scrollIntoViewIfNeeded()
  // Check the actual hit target: an invisible overlay must not intercept the tap.
  await expect.poll(async () => locator.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return Boolean(hit && (hit === el || el.contains(hit)))
  }), { timeout: 15_000 }).toBe(true)
  if (mobile) await locator.tap({ timeout: 15_000 })
  else await locator.click({ timeout: 15_000 })
}

test.describe('IB-118 — manager welcome then owner desk (WebKit-class)', () => {
  for (const entry of ['account-link', 'welcome-button'] as const) {
    test('in-app navigation via ' + entry + ' leaves the owner panel tappable', async ({
      page,
      context,
      baseURL,
    }) => {
      test.setTimeout(240_000)
      await context.addCookies([{
        name: LAST_ROLE_COOKIE,
        value: 'CLUB_ADMIN',
        url: cookieBaseUrl(baseURL),
      }])

      await loginManagerPasswordThroughWelcome(page)
      await expect(page).toHaveURL((url) => url.pathname === '/')
      await expect(page.locator('html')).toHaveAttribute('data-app-modal-scroll-lock', '')

      await page.evaluate(() => {
        ;(window as MarkedWindow).__ib118Document = 'welcome'
      })
      const documentLoads: string[] = []
      page.on('request', (request) => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
          documentLoads.push(request.url())
        }
      })

      if (entry === 'account-link') {
        // The welcome sheet covers the account link. Activate that existing NuxtLink
        // directly so the client router changes route while the welcome sheet is open.
        const accountLink = page.locator('a[href="/owner"], a[href^="/owner/"]').first()
        await expect(accountLink).toBeAttached({ timeout: 30_000 })
        await expect(page.locator('.canva-auth-welcome')).toBeVisible()
        await accountLink.evaluate((el) => (el as HTMLAnchorElement).click())
      } else {
        await press(page, page.getByRole('button', { name: 'متوجه شدم' }))
      }

      await page.waitForURL(/\/owner\/calendar/, { timeout: 45_000 })
      const dateBtn = page.getByRole('button', { name: /انتخاب تاریخ/ })
      await expect(dateBtn).toBeVisible({ timeout: 35_000 })
      // Allow the delayed reconciliation and modal leave transition to finish.
      await page.waitForTimeout(500)
      await assertOwnerDeskInteractive(page)

      await press(page, dateBtn)
      await expect(page.locator('[data-app-modal-overlay]')).toHaveCount(1)
      await expect(page.locator('html')).toHaveAttribute('data-app-modal-scroll-lock', '')
      await press(page, page.getByRole('button', { name: 'بستن' }))
      await expect.poll(async () => page.locator('[data-app-modal-overlay]').count()).toBe(0)
      await assertOwnerDeskInteractive(page)

      // The reported problem was entering the club owner's account.
      const mobile = (page.viewportSize()?.width || 1366) <= 430
      const account = mobile
        ? page.locator('.canva-photo-hero-top .canva-owner-avatar')
        : page.locator('.sot-rtop button.sot-rclubpill')
      await press(page, account)
      const drawer = page.locator('[data-account-drawer-overlay]')
      await expect(drawer).toBeVisible({ timeout: 15_000 })
      await press(page, drawer.locator('.popup-redesign-close'))
      await expect(drawer).toHaveCount(0)
      await assertOwnerDeskInteractive(page)

      expect(documentLoads, 'entering and using the owner panel must not reload the document').toEqual([])
      expect(await page.evaluate(() => (window as MarkedWindow).__ib118Document)).toBe('welcome')
    })
  }
})
