import { expect, test, type Page } from '@playwright/test'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'

/**
 * Approved members («تاییدشده‌ها»): tap row opens read-only sheet with student-card proof.
 * Dual-viewport via owner-panel-specs.ts.
 */
const mockMember = {
  id: 'mem-proof-e2e',
  percent: 50,
  labelFa: 'تخفیف دانشجویی دانشگاه علم و صنعت',
  labelEn: null,
  approvedAt: '2026-12-15T10:00:00.000Z',
  expiresAt: null,
  user: { id: 'u-mem', name: 'شفق', phone: '09121112233' },
  program: {
    id: 'prog-iust',
    titleFa: 'تخفیف دانشجویی دانشگاه علم و صنعت',
    titleEn: null,
    active: true,
    verificationKind: 'STUDENT',
    studentCardTier: 'CLUB_UNIVERSITY',
  },
  proofUrls: ['/demo/clubs/azadi-tennis.jpg'],
  fullName: 'شفق احمدی',
  studentNumber: '4021001001',
  ownershipConfirmed: true,
  ownershipConfirmedAt: '2026-12-14T12:00:00.000Z',
}

async function mockDiscountApis(page: Page) {
  await page.route('**/api/owner/discount-memberships**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([mockMember]),
    })
  })
  await page.route('**/api/owner/discount-applications**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
  })
  await page.route('**/api/owner/discount-programs**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
  })
  await page.route('**/api/owner/discounts**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
  })
}

async function openOwnerDiscountsMembersTab(page: Page) {
  const path = '/owner/discounts?tab=members'
  const membershipsMatcher = (r: { url: () => string; request: () => { method: () => string }; ok: () => boolean }) =>
    r.url().includes('/api/owner/discount-memberships') && r.request().method() === 'GET' && r.ok()

  const nav = () => Promise.all([
    page.waitForResponse(membershipsMatcher, { timeout: 45_000 }),
    page.goto(path, { waitUntil: 'domcontentloaded' }),
  ])

  try {
    await nav()
  }
  catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (!message.includes('interrupted by another navigation')) throw err
    await page.waitForURL(`**${path}**`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    if (await page.getByTestId('owner-discount-member-row').isVisible().catch(() => false)) {
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
      return
    }
    await nav()
  }
  await waitForOwnerAuthHydrated(page)
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
}

test('owner approved member row opens proof sheet; revoke stays on row', async ({ page }) => {
  test.setTimeout(60_000)
  await mockDiscountApis(page)

  let loginOk = false
  for (let attempt = 0; attempt < 10; attempt++) {
    const login = await page.request.post('/api/auth/login', {
      data: { email: 'owner@inbox.local', password: 'demo1234' },
    })
    if (login.ok()) {
      loginOk = true
      break
    }
    if (login.status() === 429 && attempt < 9) {
      await page.waitForTimeout(800 * (attempt + 1))
      continue
    }
    break
  }
  expect(loginOk).toBeTruthy()

  await openOwnerDiscountsMembersTab(page)

  // Auth middleware may bounce once; retry if still on login.
  if (await page.getByText('ورود با کد پیامکی').isVisible().catch(() => false)) {
    await openOwnerDiscountsMembersTab(page)
  }

  const row = page.getByTestId('owner-discount-member-row')
  await expect(row).toContainText('شفق احمدی', { timeout: 20_000 })
  await expect(page.getByTestId('owner-discount-member-revoke')).toBeVisible()

  await row.click()
  const sheet = page.getByTestId('owner-discount-member-sheet')
  await expect(sheet).toBeVisible({ timeout: 10_000 })
  await expect(sheet.getByTestId('owner-discount-member-program-line')).toBeVisible()
  const thumb = sheet.getByTestId('owner-discount-member-proof-thumb')
  await expect(thumb).toBeVisible()
  await expect(thumb.locator('img')).toHaveAttribute('src', '/demo/clubs/azadi-tennis.jpg')

  await sheet.getByRole('button', { name: 'بستن' }).last().click()
  await expect(sheet).toBeHidden()
  await expect(page.getByTestId('owner-discount-member-revoke')).toBeVisible()

  await page.screenshot({
    path: `/opt/cursor/artifacts/owner-discount-members-proof-${test.info().project.name}.png`,
    fullPage: true,
  })
})
