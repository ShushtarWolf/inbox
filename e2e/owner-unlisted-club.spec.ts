import { expect, test } from '@playwright/test'
import {
  HIDDEN_FIXTURE_SLUG,
  OWNER_DUAL_EMAIL,
  UNLISTED_ONLY_COACH_EMAIL,
  withListedAndHiddenOwnerMembership,
  withUnlistedOnlyOwnerMembership,
} from './helpers/unlisted-owner-club-fixture.ts'
import { waitForOwnerAuthHydrated } from './helpers/owner-panel.ts'

const LISTED_SEED_SLUG = 'padel-zone-tehran'
const HIDDEN_NAME_FA = 'باشگاه مخفی E2E'
const LISTED_NAME_FA = 'پدل زون تهران'

test.describe('IB-114 — admin-unlisted clubs hidden from owner panel', () => {
  test('case 1 — API blocks calendar when staff only has an unlisted club', async ({ page }) => {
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

  test('case 1 — /owner/calendar redirects away (no hidden club grid)', async ({ page }) => {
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

  test('case 2 — stale cookie + hidden primary: lands on visible club and rewrites cookie', async ({ page }) => {
    await withListedAndHiddenOwnerMembership(async () => {
      await page.goto('/')
      const login = await page.request.post('/api/auth/login', {
        data: { email: OWNER_DUAL_EMAIL, password: 'demo1234' },
      })
      expect(login.ok()).toBeTruthy()

      const hiddenId = await page.evaluate(async (slug) => {
        const res = await fetch(`/api/clubs/${slug}`)
        if (!res.ok) return null
        const body = await res.json() as { id?: string }
        return body.id ?? null
      }, HIDDEN_FIXTURE_SLUG)
      test.skip(!hiddenId, 'hidden club row missing')

      await page.context().addCookies([{
        name: 'owner_club_id',
        value: hiddenId!,
        domain: '127.0.0.1',
        path: '/',
      }])

      await page.goto('/owner/calendar')
      await waitForOwnerAuthHydrated(page)
      await expect(page).toHaveURL(/\/owner\/calendar/, { timeout: 20_000 })

      const panel = await page.evaluate(async (hiddenSlug) => {
        const cookieHit = document.cookie.split(';').map((s) => s.trim()).find((s) => s.startsWith('owner_club_id='))
        const cookieClubId = cookieHit ? decodeURIComponent(cookieHit.split('=')[1] || '') : ''
        const me = await fetch('/api/auth/me', { credentials: 'include' }).then((r) => r.json()) as {
          user?: { memberships?: { club: { id: string; slug: string } }[] }
        }
        const listedSlugs = (me.user?.memberships || []).map((m) => m.club.slug)
        const settings = await fetch('/api/owner/settings', { credentials: 'include' }).then((r) => r.json()) as {
          club?: { slug?: string; id?: string }
        }
        return {
          cookieClubId,
          settingsSlug: settings.club?.slug ?? '',
          settingsId: settings.club?.id ?? '',
          listedSlugs,
          hiddenSlug,
        }
      }, HIDDEN_FIXTURE_SLUG)

      expect(panel.settingsSlug).not.toBe(HIDDEN_FIXTURE_SLUG)
      expect(panel.listedSlugs).toContain(panel.settingsSlug)
      expect(panel.cookieClubId).toBe(panel.settingsId)
      expect(panel.settingsSlug).toBe(LISTED_SEED_SLUG)

      await expect(page.getByText(HIDDEN_NAME_FA)).toHaveCount(0)
      await expect(page.locator('.canva-cal-grid-cell').first()).toBeVisible({ timeout: 20_000 })
    })
  })
})