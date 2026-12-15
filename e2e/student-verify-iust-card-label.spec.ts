import { expect, test } from '@playwright/test'
import { loginAthleteViaApi, E2E_ATHLETE_PHONE } from './helpers/phone-otp.ts'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'
import { PILOT_CLUB_SLUG } from '../shared/pilotClub.ts'
import { studentCardImageLabelFa } from '../shared/studentCardCopy.ts'
import { studentCardRequestTitleFa } from '../shared/studentCardRequestLabel.ts'
import { ownerStudentCardRequestSummaryFa } from '../shared/ownerStudentDiscountDisplay.ts'
import { unlinkSync } from 'node:fs'
import { join } from 'node:path'

const MOCK_CLUB_NAME = 'دانشگاه علم و صنعت'
const IUST_CARD_LABEL = studentCardImageLabelFa({ slug: PILOT_CLUB_SLUG })
const MOCK_REQUEST_TITLE = studentCardRequestTitleFa(MOCK_CLUB_NAME)
const mockOwnerClub = {
  id: 'club-e2e-iust',
  nameFa: MOCK_CLUB_NAME,
  nameEn: null,
}

const mockPendingOwnerApp = {
  id: 'app-e2e-pending',
  status: 'PENDING',
  note: null,
  rejectReason: null,
  proofUrls: ['/demo/clubs/azadi-tennis.jpg'],
  fullName: 'علی رضایی',
  studentNumber: '401234567',
  ownershipConfirmed: true,
  ownershipConfirmedAt: '2026-03-01T10:00:00.000Z',
  createdAt: '2026-03-01T10:00:00.000Z',
  user: { id: 'u1', name: 'علی رضایی', phone: '09121234567' },
  program: {
    id: 'prog-e2e-student',
    titleFa: 'تخفیف دانشجویی (۵۰٪)',
    titleEn: null,
    percent: 50,
    verificationKind: 'STUDENT',
    studentCardTier: 'CLUB_UNIVERSITY',
  },
}

const MOCK_PROGRAM_TITLE = mockPendingOwnerApp.program.titleFa
const MOCK_OWNER_PROGRAM_LINE = ownerStudentCardRequestSummaryFa(
  mockPendingOwnerApp.program,
  MOCK_CLUB_NAME,
  (n) => (n === 50 ? '۵۰' : String(n)),
)

function clearAthleteOtpRateLimitCache() {
  const base = join(process.cwd(), '.nuxt/cache/rate/auth')
  for (const file of [
    `otp-send-phone/${E2E_ATHLETE_PHONE}`,
    `otp-verify-phone/${E2E_ATHLETE_PHONE}`,
  ]) {
    try {
      unlinkSync(join(base, file))
    }
    catch {
      // absent is fine
    }
  }
}

async function loginOwnerApi(page: import('@playwright/test').Page) {
  let lastStatus = 0
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = await page.request.post('/api/auth/login', {
      data: { email: 'owner@inbox.local', password: 'demo1234' },
    })
    lastStatus = res.status()
    if (res.ok()) return
    if (lastStatus === 429 && attempt < 9) {
      await page.waitForTimeout(800 * (attempt + 1))
      continue
    }
    break
  }
  expect(false, `owner login failed: ${lastStatus}`).toBeTruthy()
}

function e2eBaseUrl() {
  const fromProject = test.info().project.use.baseURL
  if (typeof fromProject === 'string' && fromProject.length > 0) return fromProject
  return process.env.BASE_URL || 'http://127.0.0.1:3000'
}

async function prepareOwnerIustClub(page: import('@playwright/test').Page) {
  const baseUrl = e2eBaseUrl()
  const meRes = await page.request.get('/api/auth/me')
  expect(meRes.ok(), await meRes.text()).toBeTruthy()
  const me = await meRes.json() as {
    user?: { memberships?: { role: string; club: Record<string, unknown> }[] }
  }
  const seeded = me.user?.memberships?.find((m) => m.club?.slug === PILOT_CLUB_SLUG)
  if (seeded) {
    const switchRes = await page.request.post('/api/owner/clubs/switch', {
      data: { clubId: seeded.club.id as string },
    })
    expect(switchRes.ok(), await switchRes.text()).toBeTruthy()
    return
  }

  await page.context().addCookies([{
    name: 'owner_club_id',
    value: mockOwnerClub.id,
    url: baseUrl,
  }])

  await page.route('**/api/auth/me**', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    const response = await route.fetch()
    const body = await response.json() as {
      user?: { memberships?: { role: string; club: Record<string, unknown> }[] }
    }
    if (body.user && !body.user.memberships?.some((m) => m.club?.slug === PILOT_CLUB_SLUG)) {
      body.user.memberships = [
        ...(body.user.memberships || []),
        {
          role: 'OWNER',
          isPrimary: false,
          club: {
            id: mockOwnerClub.id,
            slug: PILOT_CLUB_SLUG,
            nameFa: MOCK_CLUB_NAME,
            nameEn: null,
            status: 'ACTIVE',
            image: null,
            _count: { coaches: 0 },
          },
        },
      ]
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })

  await page.route(/\/api\/owner\/discount-applications/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([mockPendingOwnerApp]),
    })
  })
}

test.describe('IB-98 IUST student card upload label', () => {
  test('athlete student-verify form shows university-specific card label', async ({ page }) => {
    test.setTimeout(90_000)
    clearAthleteOtpRateLimitCache()
    await loginAthleteViaApi(page)
    const clubReady = page.waitForResponse(
      (r) => r.url().includes(`/api/clubs/${PILOT_CLUB_SLUG}`) && r.ok(),
      { timeout: 45_000 },
    )
    const eligibilityReady = page.waitForResponse(
      (r) => r.url().includes('/api/discounts/eligibility') && r.ok(),
      { timeout: 45_000 },
    )
    await page.goto(`/athlete/student-verify/${PILOT_CLUB_SLUG}`, { waitUntil: 'domcontentloaded' })
    await Promise.all([clubReady, eligibilityReady])
    await expect(page.getByTestId('student-card-request-title')).toContainText(MOCK_REQUEST_TITLE, {
      timeout: 30_000,
    })
    await expect(page.getByTestId('student-card-program-line')).toContainText(MOCK_PROGRAM_TITLE, {
      timeout: 30_000,
    })
    await expect(page.getByTestId('student-card-upload-label')).toHaveText(IUST_CARD_LABEL, {
      timeout: 30_000,
    })
    await page.screenshot({
      path: `/opt/cursor/artifacts/ib98-athlete-student-verify-${test.info().project.name}.png`,
      fullPage: true,
    })
  })

  test('owner review sheet shows the same card label for student proof', async ({ page }) => {
    test.setTimeout(120_000)
    await loginOwnerApi(page)
    await prepareOwnerIustClub(page)
    await page.goto('/owner/discounts?tab=requests', { waitUntil: 'domcontentloaded' })
    await waitForOwnerAuthHydrated(page)

    const pendingRow = page.getByRole('button', { name: /علی رضایی/ })
    await expect(pendingRow.first()).toBeVisible({ timeout: 30_000 })
    await pendingRow.first().click()
    await expect(page.getByTestId('owner-student-card-request-title')).toContainText(MOCK_REQUEST_TITLE, {
      timeout: 15_000,
    })
    await expect(page.getByTestId('owner-student-card-program-line')).toContainText(MOCK_OWNER_PROGRAM_LINE, {
      timeout: 15_000,
    })
    await expect(page.getByTestId('student-card-upload-label')).toHaveText(IUST_CARD_LABEL, {
      timeout: 15_000,
    })
    await page.screenshot({
      path: `/opt/cursor/artifacts/ib98-owner-review-${test.info().project.name}.png`,
      fullPage: true,
    })
  })
})