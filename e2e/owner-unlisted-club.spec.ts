import { expect, test } from '@playwright/test'
import { PILOT_CLUB_SLUG } from '../shared/pilotClub.ts'
import {
  UNLISTED_ONLY_COACH_EMAIL,
  withUnlistedOnlyOwnerMembership,
} from './helpers/unlisted-owner-club-fixture.ts'

const ADMIN_SECRET =
  process.env.ADMIN_PROVISION_SECRET || 'ci-admin-provision-secret-for-smoke-tests'

test.describe('IB-114 — admin-unlisted clubs hidden from owner panel', () => {
  test('API blocks calendar when staff only has an unlisted club', async ({ page }) => {
    await withUnlistedOnlyOwnerMembership(async () => {
      await page.goto('/')
      const login = await page.request.post('/api/auth/login', {
        data: { email: UNLISTED_ONLY_COACH_EMAIL, password: 'demo1234' },
      })
      expect(login.ok()).toBeTruthy()
      const status = await page.evaluate(async () => {
        const res = await fetch('/api/owner/calendar', { credentials: 'include' })
        return { code: res.status, message: (await res.json().catch(() => ({}))).statusMessage }
      })
      expect(status.code).toBe(403)
      expect(String(status.message || '')).toContain('NO_LISTED_OWNER_CLUB')
    })
  })

  test('visiting /owner/calendar redirects away (no hidden club grid)', async ({ page }) => {
    await withUnlistedOnlyOwnerMembership(async () => {
      const login = await page.request.post('/api/auth/login', {
        data: { email: UNLISTED_ONLY_COACH_EMAIL, password: 'demo1234' },
      })
      expect(login.ok()).toBeTruthy()
      await page.goto('/owner/calendar')
      await page.waitForURL(/\/(coach|athlete|clubs)(\/|$)/, { timeout: 20_000 })
      await expect(page.locator('.canva-cal-grid-cell')).toHaveCount(0)
    })
  })

  test('listed + unlisted: stale cookie never opens unlisted club settings', async ({ page }) => {
    const login = await page.request.post('/api/auth/login', {
      data: { email: 'owner@inbox.local', password: 'demo1234' },
    })
    expect(login.ok()).toBeTruthy()
    const me = await page.request.get('/api/auth/me')
    expect(me.ok()).toBeTruthy()
    const meBody = await me.json() as { user?: { memberships?: { club: { id: string; slug: string } }[] } }
    const listed = meBody.user?.memberships?.[0]
    test.skip(!listed, 'seed needs owner with a listed club membership')

    const clubRes = await page.request.get(`/api/clubs/${PILOT_CLUB_SLUG}`)
    test.skip(!clubRes.ok(), 'seed needs iust-tennis club row')
    const iustBody = await clubRes.json() as { id?: string }
    test.skip(!iustBody.id, 'iust club id missing')

    const adminHeaders = { 'x-admin-secret': ADMIN_SECRET }
    const markUnlisted = await page.request.patch(
      `/api/admin/clubs/${iustBody.id}/unlisted`,
      { headers: adminHeaders, data: { isUnlisted: true } },
    )
    test.skip(!markUnlisted.ok(), 'admin unlisted patch unavailable')

    try {
      await page.context().addCookies([{
        name: 'owner_club_id',
        value: iustBody.id!,
        domain: '127.0.0.1',
        path: '/',
      }])
      const settings = await page.request.get('/api/owner/settings')
      expect(settings.ok()).toBeTruthy()
      const settingsBody = await settings.json() as { club?: { slug?: string } }
      expect(settingsBody.club?.slug).toBe(listed!.club.slug)
      expect(settingsBody.club?.slug).not.toBe(PILOT_CLUB_SLUG)
    } finally {
      await page.request.patch(
        `/api/admin/clubs/${iustBody.id}/unlisted`,
        { headers: adminHeaders, data: { isUnlisted: false } },
      )
    }
  })
})