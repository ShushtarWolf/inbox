import { expect, test } from '@playwright/test'
import { isoToJalaali, toPersianDigits } from '../shared/jalali.ts'
import { loginOwnerPassword } from './helpers/owner-panel.ts'

const MOCK_DATE = '2027-01-02'

const mockBookings = {
  items: [
    {
      id: 'mock-owner-cancel',
      status: 'CANCELLED',
      cancelledAt: '2027-01-01T11:05:00.000Z',
      cancellationReason: 'CUSTOMER_REQUEST',
      cancelSourceKind: 'owner',
      cancelSourceLabelKey: 'booking.cancelSource.owner',
      paymentStatus: 'REFUNDED',
      payment: { status: 'REFUNDED', method: 'IPG' },
      paymentMethod: 'IPG',
      date: MOCK_DATE,
      startTime: '09:00',
      endTime: '10:00',
      title: 'مشتری تست',
      subtitle: 'زمین ۱',
      phone: '0912***1234',
      price: 600_000,
      equipmentLines: [],
      note: null,
      image: null,
    },
    {
      id: 'mock-hold-expired',
      status: 'CANCELLED',
      cancelledAt: '2027-01-01T11:20:00.000Z',
      cancellationReason: 'NO_PAYMENT',
      cancelSourceKind: 'system_unpaid_hold',
      cancelSourceLabelKey: 'booking.cancelSource.systemUnpaidHold',
      paymentStatus: 'FAILED',
      payment: {
        status: 'FAILED',
        method: 'IPG',
        metadataJson: JSON.stringify({ failReason: 'online_hold_expired' }),
      },
      paymentMethod: 'IPG',
      date: MOCK_DATE,
      startTime: '08:00',
      endTime: '09:00',
      title: 'مهلت پرداخت',
      subtitle: 'زمین ۱',
      phone: null,
      price: 1_020_000,
      equipmentLines: [],
      note: null,
      image: null,
    },
  ],
  clubId: 'mock-club',
}

test('owner reservation history shows cancel source on card and details (IB-132)', async ({ page }) => {
  test.setTimeout(120_000)

  await page.route(/\/api\/owner\/bookings/, async (route) => {
    await route.fulfill({ json: mockBookings })
  })

  await loginOwnerPassword(page)

  await page.goto('/owner/bookings', { waitUntil: 'domcontentloaded' })
  await page.waitForResponse((r) => r.url().includes('/api/owner/bookings') && r.ok(), { timeout: 30_000 })

  const allTimes = page.getByRole('group', { name: 'بازه زمانی رزروها' }).getByRole('button', { name: 'همه زمان‌ها', exact: true })
  await expect(allTimes).toBeVisible({ timeout: 15_000 })
  await allTimes.click()
  await expect(allTimes).toHaveAttribute('aria-pressed', 'true')

  const target = isoToJalaali(MOCK_DATE)
  const calMonth = page.locator('.canva-history-cal-month')
  await expect(calMonth).toBeVisible()
  const dayBtn = page.locator('button.canva-history-cal-day').filter({ hasText: toPersianDigits(String(target.jd)) })
  await dayBtn.click()

  const ownerCard = page.locator('.canva-history-card').filter({ hasText: 'مشتری تست' })
  await expect(ownerCard).toBeVisible({ timeout: 15_000 })
  await expect(ownerCard.getByText('لغو توسط باشگاه')).toBeVisible()
  await expect(ownerCard.getByText('لغو توسط مشتری')).toHaveCount(0)

  const holdCard = page.locator('.canva-history-card').filter({ hasText: 'مهلت پرداخت' })
  await expect(holdCard).toBeVisible()
  await expect(holdCard.getByText('لغو خودکار — پرداخت انجام نشد')).toBeVisible()
  await expect(holdCard.getByText('پرداخت نشده')).toBeVisible()

  await holdCard.click()
  await expect(page.getByText('علت لغو').first()).toBeVisible()
  await expect(page.getByText('زمان لغو').first()).toBeVisible()
  await expect(page.getByText('لغو خودکار — پرداخت انجام نشد').first()).toBeVisible()
})