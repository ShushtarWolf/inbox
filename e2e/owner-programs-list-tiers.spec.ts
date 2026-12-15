import { expect, test, type Page } from '@playwright/test'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'

const MOCK_CLUB_NAME_FA = 'دانشگاه علم و صنعت'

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

async function patchOwnerClubNameOnMe(page: Page) {
  await page.route('**/api/auth/me**', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    const response = await route.fetch()
    const body = await response.json() as {
      user?: {
        memberships?: Array<{ role?: string; club?: { nameFa?: string } }>
      }
    }
    for (const m of body.user?.memberships || []) {
      if (m.club && (m.role === 'OWNER' || m.role === 'CLUB_ADMIN')) {
        m.club.nameFa = MOCK_CLUB_NAME_FA
      }
    }
    await route.fulfill({
      status: response.status(),
      contentType: 'application/json',
      body: JSON.stringify(body),
    })
  })
}

/** Programs tab: wait for discount-programs GET; tolerate Nuxt double-navigation on client entry. */
async function openOwnerDiscountsProgramsTab(page: Page) {
  const path = '/owner/discounts?tab=programs'
  const programsMatcher = (r: { url: () => string; request: () => { method: () => string }; ok: () => boolean }) =>
    r.url().includes('/api/owner/discount-programs') && r.request().method() === 'GET' && r.ok()

  const navWithPrograms = () => Promise.all([
    page.waitForResponse(programsMatcher, { timeout: 45_000 }),
    page.goto(path, { waitUntil: 'domcontentloaded' }),
  ])

  try {
    await navWithPrograms()
  }
  catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (!message.includes('interrupted by another navigation')) throw err
    await page.waitForURL(`**${path}**`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    const clubTierLine = page.getByText('کارت دانشجویی — سایر دانشگاه‌ها (۱۵٪)')
    if (await clubTierLine.isVisible().catch(() => false)) {
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
      return
    }
    await navWithPrograms()
  }
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
}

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

  await patchOwnerClubNameOnMe(page)

  const login = await page.request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(login.ok()).toBeTruthy()

  await openOwnerDiscountsProgramsTab(page)
  await waitForOwnerAuthHydrated(page)

  await expect(page.getByText('کارت دانشجویی — علم و صنعت (۵۰٪)')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('کارت دانشجویی — سایر دانشگاه‌ها (۱۵٪)')).toBeVisible({ timeout: 30_000 })

  await page.screenshot({
    path: `/opt/cursor/artifacts/ib100-owner-programs-${test.info().project.name}.png`,
    fullPage: true,
  })
})