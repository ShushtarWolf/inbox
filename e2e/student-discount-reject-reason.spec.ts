import { test, expect } from '@playwright/test'
import { unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { loginAthleteViaApi, E2E_ATHLETE_PHONE } from './helpers/phone-otp.ts'
import { PILOT_CLUB_SLUG } from '../shared/pilotClub.ts'

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const

const MOCK_CLUB_NAME = 'دانشگاه علم و صنعت'
const MOCK_REQUEST_TITLE = `درخواست کارت دانشجویی ${MOCK_CLUB_NAME}`
const MOCK_REJECT_REASON = 'مدرک ناخوانا است — e2e'

const mockEligibility = {
  programs: [
    {
      id: 'prog-e2e-student',
      titleFa: 'تخفیف دانشجویی',
      titleEn: null,
      percent: 50,
      instructionsFa: null,
      instructionsEn: null,
      validityMonths: null,
      verificationKind: 'STUDENT',
    },
  ],
  membership: null,
  applicationByProgramId: {
    'prog-e2e-student': {
      id: 'app-e2e',
      status: 'REJECTED',
      rejectReason: MOCK_REJECT_REASON,
    },
  },
}

const MOCK_PROGRAM_TITLE = mockEligibility.programs[0]!.titleFa

const mockMine = {
  items: [
    {
      id: 'app-e2e',
      status: 'REJECTED',
      rejectReason: MOCK_REJECT_REASON,
      clubName: MOCK_CLUB_NAME,
      clubSlug: PILOT_CLUB_SLUG,
      programPercent: 50,
      proofUrl: null,
    },
  ],
}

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

test('athlete sees owner rejection reason on profile and student-verify (mobile + desktop)', async ({ page }) => {
  test.setTimeout(120_000)
  clearAthleteOtpRateLimitCache()
  await loginAthleteViaApi(page)

  await page.route('**/api/discount-applications/mine**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockMine) })
  })
  await page.route('**/api/discounts/eligibility**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockEligibility) })
  })
  await page.route(`**/api/clubs/${PILOT_CLUB_SLUG}**`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 'club-e2e', nameFa: MOCK_CLUB_NAME, nameEn: null }),
    })
  })

  for (const vp of viewports) {
    await test.step(`viewport ${vp.name}`, async () => {
      await page.setViewportSize({ width: vp.width, height: vp.height })

      await page.goto('/athlete/profile', { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('student-card-request-title')).toContainText(MOCK_REQUEST_TITLE, {
        timeout: 30_000,
      })
      await expect(page.getByText(MOCK_REJECT_REASON)).toBeVisible({ timeout: 30_000 })

      await page.goto(`/athlete/student-verify/${PILOT_CLUB_SLUG}`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('student-card-request-title')).toContainText(MOCK_REQUEST_TITLE, {
        timeout: 30_000,
      })
      await expect(page.getByTestId('student-card-program-line')).toContainText(MOCK_PROGRAM_TITLE, {
        timeout: 30_000,
      })
      await expect(page.getByTestId('student-verify-reject-reason')).toContainText(MOCK_REJECT_REASON, {
        timeout: 30_000,
      })
    })
  }
})