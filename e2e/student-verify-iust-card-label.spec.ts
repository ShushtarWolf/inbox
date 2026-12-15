import { expect, test } from '@playwright/test'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'
import {
  loginOwnerPassword,
  waitForOwnerAuthHydrated,
} from './helpers/owner-panel.ts'
import { PILOT_CLUB_SLUG } from '../shared/pilotClub.ts'
import { studentCardImageLabelFa } from '../shared/studentCardCopy.ts'

const IUST_CARD_LABEL = studentCardImageLabelFa({ slug: PILOT_CLUB_SLUG })

test.describe('IB-98 IUST student card upload label', () => {
  test('athlete student-verify form shows university-specific card label', async ({ page }) => {
    await loginAthleteViaApi(page)
    await page.goto(`/athlete/student-verify/${PILOT_CLUB_SLUG}`)
    await expect(page.getByText(IUST_CARD_LABEL, { exact: true })).toBeVisible({ timeout: 20_000 })
    await page.screenshot({
      path: `/opt/cursor/artifacts/ib98-athlete-student-verify-${test.info().project.name}.png`,
      fullPage: true,
    })
  })

  test('owner review sheet shows the same card label for student proof', async ({ page }) => {
    await loginOwnerPassword(page)
    await waitForOwnerAuthHydrated(page)

    const meRes = await page.request.get('/api/auth/me')
    expect(meRes.ok()).toBeTruthy()
    const me = await meRes.json() as {
      user?: { memberships?: { club: { id: string; slug: string } }[] }
    }
    const iust = me.user?.memberships?.find((m) => m.club.slug === PILOT_CLUB_SLUG)
    expect(iust, 'seed must attach owner to iust-tennis').toBeTruthy()
    await page.request.post('/api/owner/clubs/switch', {
      data: { clubId: iust!.club.id },
    })

    await page.goto('/owner/discounts?tab=requests')
    await waitForOwnerAuthHydrated(page)

    await page.getByRole('button', { name: 'علی رضایی' }).click()
    await expect(page.getByRole('heading', { name: 'بررسی درخواست' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(IUST_CARD_LABEL, { exact: true })).toBeVisible({ timeout: 15_000 })
    await page.screenshot({
      path: `/opt/cursor/artifacts/ib98-owner-review-${test.info().project.name}.png`,
      fullPage: true,
    })
  })
})