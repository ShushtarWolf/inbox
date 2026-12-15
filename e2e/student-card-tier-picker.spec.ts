import { expect, test } from '@playwright/test'
import { loginAthleteViaApi, E2E_ATHLETE_PHONE } from './helpers/phone-otp.ts'
import { PILOT_CLUB_SLUG } from '../shared/pilotClub.ts'
import { studentCardRequestTitleFa } from '../shared/studentCardRequestLabel.ts'
import { unlinkSync } from 'node:fs'
import { join } from 'node:path'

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

/** Wait for club + eligibility before assertions; tolerate Nuxt double-navigation on client entry. */
async function openStudentVerifyPage(page: import('@playwright/test').Page, slug: string = PILOT_CLUB_SLUG) {
  const path = `/athlete/student-verify/${slug}`
  const clubMatcher = (r: { url: () => string; ok: () => boolean }) =>
    r.url().includes(`/api/clubs/${encodeURIComponent(slug)}`) && r.ok()
  const eligMatcher = (r: { url: () => string; ok: () => boolean }) =>
    r.url().includes('/api/discounts/eligibility') && r.ok()

  const navWithApis = () => Promise.all([
    page.waitForResponse(clubMatcher, { timeout: 45_000 }),
    page.waitForResponse(eligMatcher, { timeout: 45_000 }),
    page.goto(path, { waitUntil: 'domcontentloaded' }),
  ])

  try {
    await navWithApis()
  }
  catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (!message.includes('interrupted by another navigation')) throw err
    await page.waitForURL(`**${path}**`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    const picker = page.getByTestId('student-card-tier-picker')
    if (await picker.isVisible().catch(() => false)) {
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
      return
    }
    await navWithApis()
  }
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
}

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

  await openStudentVerifyPage(page)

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

  const project = test.info().project.name
  await page.screenshot({
    path: `/opt/cursor/artifacts/ib99-student-tier-picker-${project}.png`,
    fullPage: true,
  })
})