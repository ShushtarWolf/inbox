import { expect, test, type Page } from '@playwright/test'
import {
  isOwnerPhoneWidth,
  waitForOwnerAuthHydrated,
} from './helpers/owner-panel.ts'

async function loginOwnerApi(page: Page) {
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

type BBox = { x: number; y: number; width: number; height: number }

function boxesIntersect(a: BBox, b: BBox) {
  return !(
    a.x + a.width <= b.x + 1
    || b.x + b.width <= a.x + 1
    || a.y + a.height <= b.y + 1
    || b.y + b.height <= a.y + 1
  )
}

async function seasonWizardStep1Url(page: Page) {
  const today = new Date()
  const start = today.toISOString().slice(0, 10)
  const finishDate = new Date(today)
  finishDate.setDate(finishDate.getDate() + 28)
  const finish = finishDate.toISOString().slice(0, 10)
  await page.goto(
    `/owner/reserve/season?start=${start}&finish=${finish}&guestName=تست&guestMobile=09121234567&toolbarEntry=1`,
  )
  await page.waitForURL(/\/owner\/reserve\/season/)
  await waitForOwnerAuthHydrated(page)
  await expect(page.locator('.season-wiz-p1')).toBeVisible({ timeout: 20_000 })
}

async function goToStep2(page: Page) {
  const next = page.getByRole('button', { name: 'بعدی', exact: true })
  await next.scrollIntoViewIfNeeded()
  await next.click()
  await expect(page.locator('.season-wiz-rule:visible').first()).toBeVisible({ timeout: 15_000 })
}

/** Step 2 preview stays disabled until every weekly row has weekday + court. */
async function fillMinimalRuleRows(page: Page) {
  const rules = page.locator('.season-wiz-rule')
  const count = await rules.count()
  for (let i = 0; i < count; i++) {
    const rule = rules.nth(i)
    const offChip = rule.locator('.season-wiz-chip:not(.is-on)').first()
    if (await offChip.isVisible().catch(() => false)) {
      await offChip.click()
    }
    const offCourt = rule.locator('.season-wiz-fcard:not(.is-on)').first()
    if (await offCourt.isVisible().catch(() => false)) {
      await offCourt.click()
    }
  }
}

async function assertHeaderChromeNoOverlap(page: Page) {
  if (isOwnerPhoneWidth(page)) {
    const header = page.locator('.canva-subpage-chrome')
    await expect(header).toBeVisible({ timeout: 10_000 })
    const logo = header.locator('.inbox-brand-lockup, img[alt*="INBOX"], img[src*="inbox-logo"]').first()
    const back = header.locator('.inbox-back-btn')
    await expect(logo).toBeVisible()
    await expect(back).toBeVisible()
    const logoBox = await logo.boundingBox()
    const backBox = await back.boundingBox()
    expect(logoBox && backBox).toBeTruthy()
    expect(boxesIntersect(logoBox!, backBox!), 'mobile subpage logo and back must not overlap').toBe(false)
    return
  }

  const header = page.locator('.sot-rtop')
  await expect(header).toBeVisible({ timeout: 10_000 })
  const logo = header.locator('.inbox-brand-lockup, img[src*="inbox-logo"]').first()
  const bell = header.locator('.sot-rbell')
  const clubPill = header.locator('.sot-rclubpill')
  await expect(logo).toBeVisible()
  const logoBox = await logo.boundingBox()
  expect(logoBox).toBeTruthy()
  if (await bell.isVisible().catch(() => false)) {
    const bellBox = await bell.boundingBox()
    expect(bellBox).toBeTruthy()
    expect(boxesIntersect(logoBox!, bellBox!), 'desktop rtop logo and bell must not overlap').toBe(false)
  }
  if (await clubPill.isVisible().catch(() => false)) {
    const pillBox = await clubPill.boundingBox()
    expect(pillBox).toBeTruthy()
    expect(boxesIntersect(logoBox!, pillBox!), 'desktop rtop logo and club pill must not overlap').toBe(false)
  }
}

async function assertWizardActionsAboveTabBar(
  page: Page,
  opts: { expectBack?: boolean; primaryName?: string } = {},
) {
  const expectBack = opts.expectBack ?? true
  const primaryName = opts.primaryName

  const actions = page.locator('.season-wiz-actions:visible').last()
  await actions.scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))

  const backBtn = actions.getByRole('button', { name: 'بازگشت', exact: true })
  const primary = primaryName
    ? actions.getByRole('button', { name: primaryName, exact: true })
    : actions.locator('.season-wiz-btn-primary').first()

  if (expectBack) {
    await expect(backBtn).toBeVisible()
  }
  await expect(primary).toBeVisible()

  if (isOwnerPhoneWidth(page)) {
    const nav = page.locator('nav.fixed').first()
    await expect(nav).toBeVisible()
    const navBox = await nav.boundingBox()
    const primaryBox = await primary.boundingBox()
    expect(navBox && primaryBox).toBeTruthy()
    expect(primaryBox!.y + primaryBox!.height).toBeLessThanOrEqual(navBox!.y + 1)
    if (expectBack) {
      const backBox = await backBtn.boundingBox()
      expect(backBox).toBeTruthy()
      expect(backBox!.y + backBox!.height).toBeLessThanOrEqual(navBox!.y + 1)
    }
  }

  if (expectBack) {
    await backBtn.click({ trial: true })
  }
  if (await primary.isEnabled()) {
    await primary.click({ trial: true })
  }
}

test.describe('IB-111 owner season reserve layout', () => {
  test('step chrome: header, weekly rule delete, wizard actions (all steps)', async ({ page }) => {
    test.setTimeout(90_000)
    await loginOwnerApi(page)
    await seasonWizardStep1Url(page)

    await assertHeaderChromeNoOverlap(page)

    const step1Actions = page.locator('.season-wiz-actions').first()
    await step1Actions.scrollIntoViewIfNeeded()
    await assertWizardActionsAboveTabBar(page, { expectBack: false, primaryName: 'بعدی' })

    await goToStep2(page)
    await assertHeaderChromeNoOverlap(page)
    await fillMinimalRuleRows(page)

    await page.getByRole('button', { name: '+ سانس هفتگی' }).click()
    await fillMinimalRuleRows(page)
    const secondRule = page.locator('.season-wiz-rule').nth(1)
    await expect(secondRule).toBeVisible()
    const removeBtn = secondRule.locator('.season-wiz-rule-remove')
    await expect(removeBtn).toBeVisible()

    const weekdaysLabel = secondRule.getByText('روزهای هفته', { exact: true })
    const beforeRemove = await removeBtn.boundingBox()
    const weekdaysBox = await weekdaysLabel.boundingBox()
    expect(beforeRemove && weekdaysBox).toBeTruthy()
    expect(boxesIntersect(beforeRemove!, weekdaysBox!), 'delete must not overlap weekdays label').toBe(false)

    const offsetBefore = await page.evaluate((idx) => {
      const card = document.querySelectorAll('.season-wiz-rule')[idx] as HTMLElement | undefined
      const btn = card?.querySelector('.season-wiz-rule-remove') as HTMLElement | undefined
      if (!card || !btn) return null
      const cr = card.getBoundingClientRect()
      const br = btn.getBoundingClientRect()
      return { x: br.left - cr.left, y: br.top - cr.top }
    }, 1)
    expect(offsetBefore).toBeTruthy()
    await page.evaluate(() => window.scrollBy(0, 180))
    const offsetAfter = await page.evaluate((idx) => {
      const card = document.querySelectorAll('.season-wiz-rule')[idx] as HTMLElement | undefined
      const btn = card?.querySelector('.season-wiz-rule-remove') as HTMLElement | undefined
      if (!card || !btn) return null
      const cr = card.getBoundingClientRect()
      const br = btn.getBoundingClientRect()
      return { x: br.left - cr.left, y: br.top - cr.top }
    }, 1)
    expect(offsetAfter).toBeTruthy()
    expect(Math.abs(offsetAfter!.x - offsetBefore!.x)).toBeLessThan(3)
    expect(Math.abs(offsetAfter!.y - offsetBefore!.y)).toBeLessThan(3)

    await assertWizardActionsAboveTabBar(page, { primaryName: 'پیش‌نمایش سانس‌ها' })

    const preview = page.getByRole('button', { name: 'پیش‌نمایش سانس‌ها', exact: true })
    if (await preview.isEnabled().catch(() => false)) {
      const previewDone = page.waitForResponse(
        (r) => r.url().includes('/api/owner/recurring-preview') && r.request().method() === 'POST',
        { timeout: 30_000 },
      )
      await preview.click()
      await previewDone
      await expect(page.getByRole('button', { name: 'پرداخت نقدی', exact: true })).toBeVisible({ timeout: 15_000 })
      await assertHeaderChromeNoOverlap(page)
      await assertWizardActionsAboveTabBar(page)
    }
    else {
      test.info().annotations.push({
        type: 'note',
        description: 'Preview disabled (incomplete rules); step 3 footer not exercised',
      })
    }
  })
})