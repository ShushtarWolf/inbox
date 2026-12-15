import { expect, test } from '@playwright/test'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const

const mockPrograms = [
  {
    id: 'prog-club',
    titleFa: 'کارت دانشجویی دانشگاه علم و صنعت',
    titleEn: null,
    percent: 50,
    instructionsFa: null,
    instructionsEn: null,
    validityMonths: null,
    active: true,
    verificationKind: 'STUDENT',
    studentCardTier: 'CLUB_UNIVERSITY',
    _count: { applications: 0, memberships: 2 },
  },
  {
    id: 'prog-other',
    titleFa: 'کارت دانشجویی سایر دانشگاه‌ها',
    titleEn: null,
    percent: 15,
    instructionsFa: null,
    instructionsEn: null,
    validityMonths: null,
    active: true,
    verificationKind: 'STUDENT',
    studentCardTier: 'OTHER_UNIVERSITIES',
    _count: { applications: 1, memberships: 0 },
  },
]

test('owner programs tab lists both student tiers with percents', async ({ page }) => {
  await page.route('**/api/owner/discount-programs**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockPrograms),
    })
  })
  await page.route('**/api/owner/discount-applications**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
  })
  await page.route('**/api/owner/discount-memberships**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
  })
  await page.route('**/api/owner/discounts**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
  })

  const login = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(login.ok()).toBeTruthy()

  for (const vp of viewports) {
    await test.step(`viewport ${vp.name}`, async () => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto('/owner/discounts?tab=programs', { waitUntil: 'domcontentloaded' })
      await waitForOwnerAuthHydrated(page)

      await expect(page.getByText('کارت دانشجویی — علم و صنعت (۵۰٪)')).toBeVisible()
      await expect(page.getByText('کارت دانشجویی — سایر دانشگاه‌ها (۱۵٪)')).toBeVisible()

      await page.screenshot({
        path: `/opt/cursor/artifacts/ib100-owner-programs-${vp.name}.png`,
        fullPage: true,
      })
    })
  }
})