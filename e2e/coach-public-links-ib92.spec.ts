import { test, expect } from '@playwright/test'

let coachProductEnabled = true

test.beforeAll(async ({ request }) => {
  const probe = await request.get('/api/coaches?sort=rank')
  coachProductEnabled = probe.ok()
})

async function expectUniqueCoachCatalogLinks(
  page: import('@playwright/test').Page,
  viewport: { width: number; height: number },
  label: string,
) {
  test.skip(!coachProductEnabled, 'coach product disabled (PILOT_NO_COACH)')

  const res = await page.request.get('/api/coaches?sort=rank')
  expect(res.ok(), `${label}: coaches API`).toBeTruthy()

  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(page.locator('.canva-coach-card').first()).toBeVisible({ timeout: 30_000 })
  const coaches = (await res.json()) as Array<{ id: string; nameFa: string; slug: string }>
  expect(coaches.length, `${label}: needs seeded coaches`).toBeGreaterThan(0)

  const segments = coaches.map((c) => c.slug)
  expect(new Set(segments).size, `${label}: duplicate public coach segments`).toBe(segments.length)
  expect(segments, `${label}: accidental shared "club" slug`).not.toContain('club')

  const hrefs = await page.locator('.canva-coach-card').evaluateAll((cards) =>
    cards.map((card) => (card as HTMLAnchorElement).getAttribute('href') || ''),
  )
  expect(hrefs.length).toBeGreaterThan(0)
  expect(new Set(hrefs).size, `${label}: homepage coach cards share a link`).toBe(hrefs.length)

  for (const coach of coaches.slice(0, 3)) {
    const detail = await page.request.get(`/api/coaches/${coach.slug}`)
    expect(detail.ok(), `${label}: /api/coaches/${coach.slug} for ${coach.nameFa}`).toBeTruthy()
    const body = (await detail.json()) as { id: string }
    expect(body.id, `${label}: slug resolves to wrong coach`).toBe(coach.id)
  }

  const ambiguous = await page.request.get('/api/coaches/club')
  expect(ambiguous.status(), `${label}: /coaches/club should not resolve`).toBe(404)
}

test.describe('IB-92 coach public links', () => {
  test('desktop (1366×768): each catalog coach has a unique URL segment', async ({ page }) => {
    await expectUniqueCoachCatalogLinks(page, { width: 1366, height: 768 }, 'desktop-1366')
  })

  test('phone (390×844): each catalog coach has a unique URL segment', async ({ page }) => {
    await expectUniqueCoachCatalogLinks(page, { width: 390, height: 844 }, 'phone')
  })
})