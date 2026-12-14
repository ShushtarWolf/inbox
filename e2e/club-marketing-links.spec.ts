import { test, expect, type APIRequestContext } from '@playwright/test'

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const

async function loginOwner(request: APIRequestContext) {
  const res = await request.post('/api/auth/login', {
    data: { email: 'owner@inbox.local', password: 'demo1234' },
  })
  expect(res.ok()).toBeTruthy()
}

for (const vp of viewports) {
  test.describe(`club marketing links (${vp.name})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    test('owner panel shows marketing links section', async ({ page }) => {
      await loginOwner(page.request)
      await page.goto('/owner/settings')
      await expect(page.getByText(/لینک‌های رزرو کوتاه/)).toBeVisible({ timeout: 20_000 })
    })

    test('short /r code redirects to club booking page', async ({ page }) => {
      await loginOwner(page.request)
      await page.goto('/owner/settings')
      const created = await page.evaluate(async (label) => {
        const res = await fetch('/api/owner/marketing-links', {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ label }),
        })
        if (!res.ok) throw new Error(`create failed: ${res.status} ${await res.text()}`)
        return res.json() as Promise<{ code: string }>
      }, `e2e-${vp.name}`)
      expect(created.code).toBeTruthy()

      const redirectRes = await page.request.get(`/r/${created.code}`, { maxRedirects: 0 })
      expect(redirectRes.status()).toBe(302)
      expect(redirectRes.headers().location || '').toMatch(/\/clubs\/[^/?]+/)

      const guestContext = await page.context().browser()!.newContext()
      const guestPage = await guestContext.newPage()
      try {
        await guestPage.goto(`/r/${created.code}`)
        await expect(guestPage).toHaveURL(/\/clubs\/[^/]+/)
        await expect(guestPage.locator('body')).toBeVisible()
      }
      finally {
        await guestContext.close()
      }
    })

    test('long /r segment still serves receipt page shell', async ({ page }) => {
      const receiptLike = 'YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoxMjM0NTY3ODkwABC'
      await page.goto(`/r/${receiptLike}`)
      await expect(page.locator('body')).toBeVisible()
    })
  })
}