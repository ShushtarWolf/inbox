import { test, expect } from '@playwright/test'
import { pickFreeClubSlot } from './helpers/club-booking.ts'
import { loginAthleteViaApi } from './helpers/phone-otp.ts'

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const

const ADMIN_SECRET =
  process.env.ADMIN_PROVISION_SECRET || 'ci-admin-provision-secret-for-smoke-tests'

async function unlockAdmin(page: import('@playwright/test').Page, baseURL: string) {
  await page.goto(new URL('/admin', baseURL).href, { waitUntil: 'networkidle' })
  const gate = page.locator('#admin-secret')
  await gate.waitFor({ state: 'visible', timeout: 30_000 })
  await gate.click()
  await gate.pressSequentially(ADMIN_SECRET, { delay: 5 })
  await page.locator('button[type="submit"]').click()
  await page.waitForSelector('.admin-overview-hero, .admin-a3', { timeout: 40_000 })
}

async function openAthleteCheckout(page: import('@playwright/test').Page) {
  await loginAthleteViaApi(page)
  await page.goto('/clubs/padel-zone-tehran')
  await page.evaluate(() => window.scrollTo(0, 500))
  await expect(page.getByRole('heading', { name: 'انتخاب تاریخ و زمان' })).toBeVisible({ timeout: 25_000 })
  const freeSlot = await pickFreeClubSlot(page)
  await freeSlot.click()
  await page.locator('.canva-club-book-cta').click()
  await expect(page.locator('.canva-confirm-book')).toBeVisible({ timeout: 15_000 })
}

const expiresAt = () => new Date(Date.now() + 7 * 86_400_000).toISOString()

for (const vp of viewports) {
  test.describe(`admin gift vouchers (${vp.name})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    test('issues single vanity code from admin form', async ({ page, baseURL }) => {
      test.setTimeout(90_000)
      const vanity = `TOPTALA${Date.now().toString().slice(-5)}`
      await unlockAdmin(page, baseURL!)
      const link = page.locator('a[href*="/admin/gift-vouchers"]').first()
      await link.evaluate((el) => el.click())
      await page.waitForURL((u) => u.pathname.includes('/admin/gift-vouchers'), { timeout: 30_000 })
      await expect(page.getByTestId('admin-gift-vouchers-page')).toBeVisible()

      const expiry = new Date(Date.now() + 7 * 86_400_000)
      const expiryLocal = `${expiry.getFullYear()}-${String(expiry.getMonth() + 1).padStart(2, '0')}-${String(expiry.getDate()).padStart(2, '0')}T12:00`
      await page.getByTestId('admin-gift-vouchers-campaign-name').fill(`E2E ${vanity}`)
      await page.getByTestId('admin-gift-vouchers-budget-cap').fill('1000000')
      await page.getByTestId('admin-gift-vouchers-amount').fill('40000')
      await page.getByTestId('admin-gift-vouchers-expires-at').fill(expiryLocal)
      await page.getByTestId('admin-gift-vouchers-count').fill('1')
      await page.getByTestId('admin-gift-vouchers-custom-code').fill(vanity)

      await page.getByTestId('admin-gift-vouchers-issue').click()
      await expect(
        page.getByTestId('admin-gift-vouchers-table-body').locator('bdi', { hasText: vanity }),
      ).toBeVisible({ timeout: 30_000 })
    })

    test('partial gift plus online payment redeems code', async ({ page, request, baseURL }) => {
      test.setTimeout(180_000)
      const headers = { 'x-admin-secret': ADMIN_SECRET }
      const vanity = `PART${Date.now().toString().slice(-6)}`
      const issue = await request.post(`${baseURL}/api/admin/gift-vouchers/codes`, {
        headers,
        data: {
          nameFa: `E2E partial ${vanity}`,
          budgetCapToman: 5_000_000,
          amountToman: 80_000,
          expiresAt: expiresAt(),
          count: 1,
          customCode: vanity,
        },
      })
      expect(issue.ok()).toBeTruthy()
      const issued = await issue.json()
      const codeId = issued.codes[0].id as string

      await loginAthleteViaApi(page)
      await openAthleteCheckout(page)
      await page.locator('#confirm-discount').fill(vanity)
      const validatePromise = page.waitForResponse(
        (res) => res.url().includes('/api/gift-vouchers/validate') && res.ok(),
        { timeout: 20_000 },
      )
      await page.locator('.canva-confirm-book-discount-btn').filter({ hasText: 'اعمال' }).click()
      await validatePromise
      await expect(page.locator('.canva-confirm-book-cost-row').filter({ hasText: 'کد هدیه' })).toBeVisible({
        timeout: 10_000,
      })

      await page.locator('.canva-confirm-book-cta').first().click()
      const payOk = page.getByRole('link', { name: /پرداخت موفق/ })
      await expect(payOk).toBeVisible({ timeout: 90_000 })
      await payOk.click()
      await expect.poll(async () => {
        const list = await request.get(`${baseURL}/api/admin/gift-vouchers/codes?q=${vanity}`, { headers })
        if (!list.ok()) return ''
        const body = await list.json()
        const row = (body.codes as Array<{ id: string; status: string }>).find((c) => c.id === codeId)
        return row?.status || ''
      }, { timeout: 60_000, intervals: [500, 1000, 2000] }).toBe('REDEEMED')

      const list = await request.get(`${baseURL}/api/admin/gift-vouchers/codes?q=${vanity}`, { headers })
      expect(list.ok()).toBeTruthy()
      const body = await list.json()
      const row = (body.codes as Array<{ id: string; status: string }>).find((c) => c.id === codeId)
      expect(row?.status).toBe('REDEEMED')
    })

    test('checkout applies custom vanity gift code', async ({ page, baseURL, request }) => {
      test.setTimeout(120_000)
      const vanity = `GOLZAN${Date.now().toString().slice(-6)}`
      const issue = await request.post(`${baseURL}/api/admin/gift-vouchers/codes`, {
        headers: { 'x-admin-secret': ADMIN_SECRET },
        data: {
          nameFa: `E2E Vanity ${vanity}`,
          budgetCapToman: 500_000,
          amountToman: 50_000,
          expiresAt: expiresAt(),
          count: 1,
          customCode: vanity,
        },
      })
      expect(issue.ok()).toBeTruthy()
      const issued = await issue.json()
      expect(issued.codes[0].code).toBe(vanity)

      await openAthleteCheckout(page)
      const discount = page.locator('#confirm-discount')
      await discount.fill(vanity)
      const validatePromise = page.waitForResponse(
        (res) => res.url().includes('/api/gift-vouchers/validate') && res.ok(),
        { timeout: 20_000 },
      )
      await page.locator('.canva-confirm-book-discount-btn').filter({ hasText: 'اعمال' }).click()
      await validatePromise
      await expect(page.locator('.canva-confirm-book-cost-row').filter({ hasText: 'کد هدیه' })).toBeVisible({
        timeout: 10_000,
      })
    })
  })
}

test('gift voucher admin API: vanity, prefix batch, duplicate rejection', async ({ request }) => {
  const headers = { 'x-admin-secret': ADMIN_SECRET }
  const suffix = Date.now()
  const vanity = `TOPTALA${suffix}`

  const custom = await request.post('/api/admin/gift-vouchers/codes', {
    headers,
    data: {
      nameFa: `Vanity ${suffix}`,
      budgetCapToman: 1_000_000,
      amountToman: 80_000,
      expiresAt: expiresAt(),
      count: 1,
      customCode: vanity,
    },
  })
  expect(custom.ok()).toBeTruthy()
  const customBody = await custom.json()
  expect(customBody.codes[0].code).toBe(vanity)

  const dup = await request.post('/api/admin/gift-vouchers/codes', {
    headers,
    data: {
      campaignId: customBody.codes[0].campaignId,
      amountToman: 80_000,
      expiresAt: expiresAt(),
      count: 1,
      customCode: vanity,
    },
  })
  expect(dup.status()).toBe(400)
  const dupBody = await dup.json()
  expect(JSON.stringify(dupBody)).toContain('GIFT_VOUCHER_CODE_DUPLICATE')

  const batch = await request.post('/api/admin/gift-vouchers/codes', {
    headers,
    data: {
      nameFa: `Prefix batch ${suffix}`,
      budgetCapToman: 2_000_000,
      amountToman: 60_000,
      expiresAt: expiresAt(),
      count: 3,
      codePrefix: 'GOLZAN',
    },
  })
  expect(batch.ok()).toBeTruthy()
  const batchBody = await batch.json()
  expect(batchBody.codes).toHaveLength(3)
  for (const row of batchBody.codes as Array<{ code: string }>) {
    expect(row.code).toMatch(/^GOLZAN-[A-F0-9]{4}$/)
  }

  const issue = await request.post('/api/admin/gift-vouchers/codes', {
    headers,
    data: {
      nameFa: `E2E Gift ${suffix}`,
      budgetCapToman: 500_000,
      amountToman: 100_000,
      expiresAt: expiresAt(),
      count: 2,
    },
  })
  expect(issue.ok()).toBeTruthy()
  const issued = await issue.json()
  expect(issued.codes).toHaveLength(2)

  const over = await request.post('/api/admin/gift-vouchers/codes', {
    headers,
    data: {
      campaignId: issued.codes[0].campaignId,
      amountToman: 100_000,
      expiresAt: expiresAt(),
      count: 5,
    },
  })
  expect(over.status()).toBe(400)

  const id = issued.codes[0].id as string
  const revoke = await request.post(`/api/admin/gift-vouchers/codes/${id}/revoke`, { headers })
  expect(revoke.ok()).toBeTruthy()
})

test('full gift cover completes checkout and redeems code', async ({ page, request, baseURL }) => {
  test.setTimeout(180_000)
  const headers = { 'x-admin-secret': ADMIN_SECRET }
  const vanity = `COVER${Date.now().toString().slice(-6)}`
  const issue = await request.post(`${baseURL}/api/admin/gift-vouchers/codes`, {
    headers,
    data: {
      nameFa: `E2E cover ${vanity}`,
      budgetCapToman: 20_000_000,
      amountToman: 10_000_000,
      expiresAt: expiresAt(),
      count: 1,
      customCode: vanity,
    },
  })
  expect(issue.ok()).toBeTruthy()
  const issued = await issue.json()
  const codeId = issued.codes[0].id as string

  await loginAthleteViaApi(page)
  await openAthleteCheckout(page)
  const discount = page.locator('#confirm-discount')
  await discount.fill(vanity)
  const validatePromise = page.waitForResponse(
    (res) => res.url().includes('/api/gift-vouchers/validate') && res.ok(),
    { timeout: 20_000 },
  )
  await page.locator('.canva-confirm-book-discount-btn').filter({ hasText: 'اعمال' }).click()
  await validatePromise
  const checkoutPromise = page.waitForResponse(
    (res) => res.url().includes('/api/payments/checkout') && res.ok(),
    { timeout: 60_000 },
  )
  await page.locator('.canva-confirm-book-cta').first().click()
  await checkoutPromise
  await expect(page.locator('.canva-confirm-book-cta').filter({ hasText: 'مشاهده رزروها' })).toBeVisible({
    timeout: 60_000,
  })

  const list = await request.get(`${baseURL}/api/admin/gift-vouchers/codes?q=${vanity}`, { headers })
  expect(list.ok()).toBeTruthy()
  const body = await list.json()
  const row = (body.codes as Array<{ id: string; status: string }>).find((c) => c.id === codeId)
  expect(row?.status).toBe('REDEEMED')
})