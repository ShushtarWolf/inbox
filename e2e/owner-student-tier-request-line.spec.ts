import { expect, test } from '@playwright/test'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'

const mockApp = {
  id: 'app-tier-e2e',
  status: 'PENDING',
  note: null,
  rejectReason: null,
  proofUrls: ['/demo/clubs/azadi-tennis.jpg'],
  fullName: 'سارا احمدی',
  studentNumber: '4022334455',
  ownershipConfirmed: true,
  ownershipConfirmedAt: '2026-12-15T10:00:00.000Z',
  createdAt: '2026-12-15T10:00:00.000Z',
  user: { id: 'u2', name: 'سارا احمدی', phone: '09129998877' },
  program: {
    id: 'prog-other',
    titleFa: 'کارت دانشجویی سایر دانشگاه‌ها',
    titleEn: null,
    percent: 30,
    verificationKind: 'STUDENT',
    studentCardTier: 'OTHER_UNIVERSITIES',
  },
}

test('owner requests list shows student tier program title', async ({ page }) => {
  await page.route('**/api/owner/discount-applications**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([mockApp]),
    })
  })
  await page.route('**/api/owner/discount-programs**', async (route) => {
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

  await page.goto('/owner/discounts?tab=requests', { waitUntil: 'domcontentloaded' })
  await waitForOwnerAuthHydrated(page)

  await expect(page.getByTestId('owner-discount-request-program-line')).toContainText(
    'کارت دانشجویی — سایر دانشگاه‌ها (۳۰٪)',
  )
  await page.screenshot({
    path: `/opt/cursor/artifacts/ib100-owner-request-line-${test.info().project.name}.png`,
    fullPage: true,
  })
})