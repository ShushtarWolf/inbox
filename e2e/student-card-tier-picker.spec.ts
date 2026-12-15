import { expect, test } from '@playwright/test'
import { loginAthleteViaApi, E2E_ATHLETE_PHONE } from './helpers/phone-otp.ts'
import { PILOT_CLUB_SLUG } from '../shared/pilotClub.ts'
import { studentCardRequestTitleFa } from '../shared/studentCardRequestLabel.ts'
import { unlinkSync } from 'node:fs'
import { join } from 'node:path'

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const

const MOCK_CLUB_NAME = 'دانشگاه علم و صنعت'
const MOCK_REQUEST_TITLE = studentCardRequestTitleFa(MOCK_CLUB_NAME)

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

const mockPrograms = [
  {
    id: 'prog-club-uni',
    titleFa: 'کارت دانشجویی دانشگاه علم و صنعت',
    titleEn: null,
    percent: 50,
    instructionsFa: null,
    instructionsEn: null,
    validityMonths: null,
    verificationKind: 'STUDENT',
    studentCardTier: 'CLUB_UNIVERSITY',
  },
  {
    id: 'prog-other-uni',
    titleFa: 'کارت دانشجویی سایر دانشگاه‌ها',
    titleEn: null,
    percent: 30,
    instructionsFa: null,
    instructionsEn: null,
    validityMonths: null,
    verificationKind: 'STUDENT',
    studentCardTier: 'OTHER_UNIVERSITIES',
  },
]

test('athlete can pick student card tier when club offers two programs', async ({ page }) => {
  test.setTimeout(120_000)
  clearAthleteOtpRateLimitCache()

  await page.route('**/api/clubs/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'club-mock',
        nameFa: MOCK_CLUB_NAME,
        nameEn: null,
        slug: PILOT_CLUB_SLUG,
      }),
    })
  })
  await page.route('**/api/discounts/eligibility**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        programs: mockPrograms,
        membership: null,
        applicationByProgramId: {},
      }),
    })
  })

  await loginAthleteViaApi(page)

  for (const vp of viewports) {
    await test.step(`viewport ${vp.name}`, async () => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto(`/athlete/student-verify/${PILOT_CLUB_SLUG}`, { waitUntil: 'domcontentloaded' })

      await expect(page.getByTestId('student-card-tier-picker')).toBeVisible({ timeout: 30_000 })
      await expect(page.getByTestId('student-card-request-title')).toContainText(MOCK_REQUEST_TITLE, {
        timeout: 30_000,
      })
      await expect(page.getByTestId('student-tier-CLUB_UNIVERSITY')).toBeVisible()
      await expect(page.getByTestId('student-tier-OTHER_UNIVERSITIES')).toBeVisible()

      await page.getByTestId('student-tier-OTHER_UNIVERSITIES').check()
      await expect(page.getByTestId('student-card-request-title')).toContainText(MOCK_REQUEST_TITLE)
      await expect(page.getByTestId('student-card-program-line')).toContainText('سایر دانشگاه')
      await expect(page.getByTestId('student-card-program-line')).toContainText('۳۰')

      await page.screenshot({
        path: `/opt/cursor/artifacts/ib99-student-tier-picker-${vp.name}.png`,
        fullPage: true,
      })
    })
  }
})