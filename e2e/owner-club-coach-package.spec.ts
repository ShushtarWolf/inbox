import { expect, test, type Page } from '@playwright/test'
import { todayDateString } from '../shared/localDate.ts'
import { isoToJalaali, PERSIAN_MONTHS, toPersianDigits } from '../shared/jalali.ts'
import { loginOwnerPassword } from './helpers/owner-panel'

const WEEKDAY_KEYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const WEEKDAY_SHORT: Record<(typeof WEEKDAY_KEYS)[number], string> = {
  Sat: 'ش',
  Sun: 'ی',
  Mon: 'د',
  Tue: 'س',
  Wed: 'چ',
  Thu: 'پ',
  Fri: 'ج',
}

function addDaysIso(iso: string, days: number) {
  const date = new Date(`${iso}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function weekdayKey(iso: string) {
  return WEEKDAY_KEYS[new Date(`${iso}T12:00:00Z`).getUTCDay()]!
}

function uniqueMobile(prefix: '0912' | '0913') {
  const n = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-7)
  return `${prefix}${n}`
}

async function clickJalaliDay(page: Page, iso: string) {
  const { jy, jm, jd } = isoToJalaali(iso)
  const monthLabel = `${PERSIAN_MONTHS[jm - 1]} ${toPersianDigits(String(jy))}`
  const dayLabel = toPersianDigits(String(jd))
  const calendar = page.locator('.jalali-calendar').last()
  await expect(calendar).toBeVisible()
  for (let step = 0; step < 14; step++) {
    const shown = (await calendar.locator('.jalali-calendar-month').innerText()).trim()
    if (shown === monthLabel) break
    await calendar.getByRole('button', { name: 'ماه بعد' }).click()
  }
  await expect(calendar.locator('.jalali-calendar-month')).toHaveText(monthLabel)
  await calendar.getByRole('button', { name: dayLabel, exact: true }).click()
}

function field(scope: ReturnType<Page['locator']>, label: string) {
  return scope.locator('.neo-form-field').filter({ hasText: label }).locator('input, select').first()
}

async function selectSingleDay(page: Page, iso: string) {
  const sheet = page.locator('[data-app-modal-overlay]').filter({ hasText: 'ساخت پکیج جدید' })
  await clickJalaliDay(page, iso)
  await expect(sheet.getByText(/شروع:/)).toBeVisible({ timeout: 5_000 })
  await clickJalaliDay(page, iso)
  const selected = sheet.getByText(/بازه انتخاب‌شده:/)
  await expect(selected).toBeVisible({ timeout: 5_000 })
  const hintText = await selected.innerText()
  const match = hintText.match(/بازه انتخاب‌شده:\s*(.+)\s*تا\s*(.+)/)
  if (!match || match[1]!.trim() !== match[2]!.trim()) {
    throw new Error(`expected a single-day range, got: ${hintText}`)
  }
}

async function findFreeSlot(page: Page) {
  const courtsRes = await page.request.get('/api/owner/courts')
  expect(courtsRes.ok(), await courtsRes.text()).toBeTruthy()
  const courts = await courtsRes.json() as Array<{ id: string; nameFa: string; price?: number }>
  expect(courts.length).toBeGreaterThan(0)
  const start = todayDateString()
  for (let offset = 1; offset <= 28; offset++) {
    const iso = addDaysIso(start, offset)
    const day = weekdayKey(iso)
    for (const court of courts) {
      const res = await page.request.post('/api/owner/packages/conflicts', {
        data: {
          courtId: court.id,
          startDate: iso,
          finishDate: iso,
          days: [day],
          dayTimes: { [day]: { start: '16:00', end: '17:00' } },
        },
      })
      if (!res.ok()) continue
      const body = await res.json() as { sessionCount?: number; conflicts?: unknown[] }
      if ((body.sessionCount || 0) > 0 && !(body.conflicts || []).length) {
        return { court, iso, day }
      }
    }
  }
  throw new Error('no free court session in the next 28 days')
}

test.describe('owner club coach package', () => {
  test('adds a coach by name and mobile, then publishes a package with court, club profit, and coach wage', async ({ page }) => {
    test.setTimeout(120_000)
    await loginOwnerPassword(page)

    const suffix = `${Date.now()}`.slice(-6)
    const coachName = `مربی آزمایشی ${suffix}`
    const coachPhone = uniqueMobile('0912')
    const guestMobile = uniqueMobile('0913')
    const packageTitle = `کلاس مربی باشگاه ${suffix}`

    await page.goto('/owner/coaches')
    await expect(page.getByRole('heading', { name: 'مربیان باشگاه' })).toBeVisible({ timeout: 15_000 })
    const coachDialog = page.locator('[data-app-modal-overlay]')
    await expect(async () => {
      await page.getByRole('button', { name: 'افزودن مربی' }).click()
      await expect(coachDialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 15_000 })
    await expect(coachDialog.getByText('نام مربی', { exact: true })).toBeVisible()
    await expect(coachDialog.getByText('شماره موبایل مربی', { exact: true })).toBeVisible()
    await expect(coachDialog.getByText('قیمت جلسه در این باشگاه')).toHaveCount(0)
    await expect(coachDialog.getByText('اینجا قیمت وارد نمی‌شود')).toBeVisible()

    await field(coachDialog, 'نام مربی').fill(coachName)
    await field(coachDialog, 'شماره موبایل مربی').fill(coachPhone)
    await coachDialog.getByRole('button', { name: 'ارسال دعوت' }).click()
    const debugOtp = coachDialog.getByText(/کد آزمایشی/)
    await expect(debugOtp).toBeVisible({ timeout: 15_000 })
    const otpText = await debugOtp.innerText()
    const otp = otpText.replace(/\D/g, '').slice(-6)
    expect(otp).toMatch(/^\d{6}$/)
    await field(coachDialog, 'کد شش‌رقمی').fill(otp)
    await coachDialog.getByRole('button', { name: 'تأیید و افزودن' }).click()
    await expect(coachDialog).toBeHidden({ timeout: 15_000 })
    await expect(page.getByRole('status').filter({ hasText: 'مربی به باشگاه اضافه شد.' })).toBeVisible()
    await expect(page.getByText(coachName)).toBeVisible()

    const coachesRes = await page.request.get('/api/owner/coaches')
    expect(coachesRes.ok(), await coachesRes.text()).toBeTruthy()
    const coaches = await coachesRes.json() as Array<{ id: string; nameFa: string; approvalStatus?: string }>
    const invited = coaches.find((row) => row.nameFa === coachName)
    expect(invited, 'affiliated coach must appear in the package picker list').toBeTruthy()
    expect(invited?.approvalStatus).toBe('PENDING')

    const slot = await findFreeSlot(page)

    await page.goto('/owner/packages')
    const addBtn = page.getByRole('button', { name: '+ پکیج' })
    await expect(addBtn).toBeVisible({ timeout: 15_000 })
    const sheet = page.locator('[data-app-modal-overlay]')
    await expect(async () => {
      await addBtn.click()
      await expect(sheet.getByText('قیمت زمین (هر سانس)').first()).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 15_000 })
    await expect(sheet.getByText('سود باشگاه (هر سانس)').first()).toBeVisible()
    await expect(sheet.getByText('دریافت وجه باشگاه اختیاری است')).toBeVisible()

    await field(sheet, 'زمین').selectOption(slot.court.id)
    const courtPrice = field(sheet, 'قیمت زمین (هر سانس)')
    await expect(courtPrice).not.toHaveValue('0')
    await courtPrice.fill('200000')
    await field(sheet, 'سود باشگاه (هر سانس)').fill('250000')
    await field(sheet, 'تخفیف روی زمین (هر سانس)').fill('50000')

    await sheet.getByRole('button', { name: 'افزودن مربی' }).click()
    await expect(sheet.locator('label').filter({ hasText: 'دستمزد مربی (هر سانس)' })).toBeVisible()
    const coachSelect = sheet.locator('select').filter({ has: page.locator(`option[value="${invited!.id}"]`) })
    await expect(coachSelect).toBeVisible()
    await coachSelect.selectOption(invited!.id)
    await field(sheet, 'دستمزد مربی (هر سانس)').fill('100000')

    await expect(sheet.locator('[data-package-list-per-session]')).toContainText('۵۰۰٬۰۰۰')

    await field(sheet, 'عنوان').fill(packageTitle)
    await selectSingleDay(page, slot.iso)
    await sheet.getByRole('button', { name: WEEKDAY_SHORT[slot.day], exact: true }).click()

    await sheet.getByRole('button', { name: 'افزودن بازیکن' }).click()
    await field(sheet, 'نام مهمان').fill('بازیکن آزمایشی')
    await field(sheet, 'شماره تماس').fill(guestMobile)
    await expect(sheet.getByText('هنوز نگرفته')).toBeVisible()

    await sheet.getByRole('button', { name: 'بررسی تداخل و تأیید' }).click()
    const confirm = page.getByRole('dialog', { name: 'تأیید انتشار پکیج' })
    await expect(confirm).toBeVisible({ timeout: 15_000 })
    await expect(confirm.getByText('سود باشگاه (هر سانس)').first()).toBeVisible()
    await expect(confirm.getByText('۵۰۰٬۰۰۰').first()).toBeVisible()
    await expect(confirm.getByText('تداخلی پیدا نشد.')).toBeVisible()
    await confirm.getByRole('button', { name: 'انتشار و رزرو زمین‌ها' }).click()

    const card = page.locator('article').filter({ hasText: packageTitle })
    await expect(card).toBeVisible({ timeout: 20_000 })
    await expect(card).toContainText(coachName)
    await expect(card).toContainText('سود باشگاه')
    await expect(card).toContainText('۲۵۰٬۰۰۰')
    await expect(card).toContainText('بازیکن آزمایشی')
    await expect(card).toContainText('منتظر نقد')
    await expect(card).toContainText('۵۰۰٬۰۰۰')

    const packagesRes = await page.request.get('/api/owner/packages')
    expect(packagesRes.ok(), await packagesRes.text()).toBeTruthy()
    const packages = await packagesRes.json() as Array<{
      id: string
      title: string
      coachId: string | null
      courtFee: number
      clubProfit: number
      coachFee: number
      discount: number
      bookings?: Array<{ paymentStatus: string; price: number }>
    }>
    const created = packages.find((row) => row.title === packageTitle)
    expect(created).toBeTruthy()
    expect(created?.coachId).toBe(invited!.id)
    expect(created?.courtFee).toBe(200000)
    expect(created?.clubProfit).toBe(250000)
    expect(created?.coachFee).toBe(100000)
    expect(created?.discount).toBe(50000)
    expect(created?.bookings?.[0]?.paymentStatus).toBe('PAY_AT_CLUB')
    expect(created?.bookings?.[0]?.price).toBe(500000)

    const rejected = await page.request.post('/api/owner/packages', {
      data: {
        title: 'مربی بیگانه',
        capacity: 2,
        courtId: slot.court.id,
        coachId: 'coach-not-affiliated',
        courtFee: 200000,
        clubProfit: 250000,
        coachFee: 100000,
        startDate: slot.iso,
        finishDate: slot.iso,
        days: [slot.day],
        publish: false,
      },
    })
    expect(rejected.status()).toBe(404)

    if (created?.id) {
      const cancelled = await page.request.post(`/api/owner/packages/${created.id}/cancel`)
      expect(cancelled.ok(), await cancelled.text()).toBeTruthy()
    }
  })
})
