import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const createInAppNotification = vi.fn()
const sendNotification = vi.fn()
const resolveSmsProvider = vi.fn()
const sendSms = vi.fn()
const clubFindUnique = vi.fn()

vi.mock('./prisma', () => ({
  prisma: { club: { findUnique: (...args: unknown[]) => clubFindUnique(...args) } },
}))

vi.mock('./notify', () => ({
  createInAppNotification: (...args: unknown[]) => createInAppNotification(...args),
  sendNotification: (...args: unknown[]) => sendNotification(...args),
}))

vi.mock('#shared/sms.ts', () => ({
  resolveSmsProvider: () => resolveSmsProvider(),
}))

vi.mock('./sms/service', () => ({
  sendSms: (...args: unknown[]) => sendSms(...args),
}))

import {
  clubNotifyLocation,
  clubNotifyName,
  clubSideNotifyPhones,
  notifyBookingCancelled,
  notifyBookingConfirmed,
  notifyBookingPaid,
  notifyOwnerBookingCancelled,
  notifyOwnerBookingConfirmed,
  notifyOwnerBookingPaid,
  ownerNotifyPhone,
  personNotifyName,
  skipGuestBookingSms,
  bookingQualifiesForCancelSms,
  skipGuestCancelSms,
  skipOwnerCancelSms,
  whenLine,
} from './bookingNotify'

const baseOpts = {
  userId: 'user-1',
  email: 'athlete@inbox.local',
  phone: '09121234567',
  clubName: 'باشگاه تست',
  date: '2026-07-20',
  startTime: '10:00',
  kind: 'court' as const,
  bookingId: 'booking-1',
  clubId: 'club-1',
}

const guestOnlyOpts = {
  userId: null,
  email: null,
  phone: '09129876543',
  clubName: 'بهناز',
  date: '2026-07-21',
  startTime: '14:00',
  kind: 'court' as const,
  bookingId: 'booking-guest-1',
  clubId: 'club-behnaz',
}

describe('skipGuestBookingSms', () => {
  it('skips desk walk-in cash; sends for desk pay-link / IPG', () => {
    expect(skipGuestBookingSms({
      source: 'CLUB',
      payment: { method: 'CASH', status: 'PAID' },
    })).toBe(true)
    expect(skipGuestBookingSms({
      source: 'CLUB',
      payment: { method: 'IPG', status: 'PAID' },
    })).toBe(false)
    expect(skipGuestBookingSms({ source: 'PLATFORM' })).toBe(false)
    expect(skipGuestBookingSms({})).toBe(false)
  })
})

describe('bookingQualifiesForCancelSms (IB-128)', () => {
  it('qualifies when paid or pay-at-club, not unpaid IPG holds', () => {
    expect(bookingQualifiesForCancelSms({
      source: 'PLATFORM',
      payment: { status: 'PAID' },
    })).toBe(true)
    expect(bookingQualifiesForCancelSms({
      source: 'PLATFORM',
      paymentStatus: 'PAY_AT_CLUB',
      payment: { status: 'PAY_AT_CLUB' },
    })).toBe(true)
    expect(bookingQualifiesForCancelSms({
      source: 'PLATFORM',
      paymentStatus: 'PENDING_ONLINE',
      payment: { method: 'NOT_PAID', status: 'PENDING_ONLINE' },
    })).toBe(false)
    expect(bookingQualifiesForCancelSms({
      source: 'PLATFORM',
      payment: { status: 'FAILED' },
    })).toBe(false)
  })

  it('skipOwnerCancelSms mirrors unpaid-hold guard', () => {
    expect(skipOwnerCancelSms({
      source: 'PLATFORM',
      payment: { status: 'PENDING_ONLINE' },
    })).toBe(true)
    expect(skipOwnerCancelSms({
      source: 'PLATFORM',
      payment: { status: 'PAID' },
    })).toBe(false)
  })
})

describe('skipGuestCancelSms', () => {
  it('still sends cancel SMS for desk-origin IPG / wallet paid bookings', () => {
    expect(skipGuestCancelSms({
      source: 'CLUB',
      userId: 'u1',
      payment: { method: 'IPG', status: 'PAID' },
    })).toBe(false)
    expect(skipGuestCancelSms({
      source: 'CLUB',
      userId: 'u1',
      payment: { method: 'PAID', status: 'PAID' },
    })).toBe(false)
    expect(skipGuestCancelSms({
      source: 'CLUB',
      paymentStatus: 'PENDING_ONLINE',
      payment: { method: 'NOT_PAID', status: 'PENDING_ONLINE' },
    })).toBe(true)
  })

  it('skips athlete cancel SMS for unpaid platform IPG soft-holds', () => {
    expect(skipGuestCancelSms({
      source: 'PLATFORM',
      userId: 'u1',
      paymentStatus: 'PENDING_ONLINE',
      payment: { method: 'NOT_PAID', status: 'PENDING_ONLINE' },
    })).toBe(true)
  })

  it('skips cancel SMS for desk cash and anonymous unpaid walk-ins', () => {
    expect(skipGuestCancelSms({
      source: 'CLUB',
      payment: { method: 'CASH', status: 'PAID' },
      paymentMethod: 'CASH',
    })).toBe(true)
    expect(skipGuestCancelSms({ source: 'CLUB' })).toBe(true)
  })

  it('never skips PLATFORM athlete bookings', () => {
    expect(skipGuestCancelSms({ source: 'PLATFORM', payment: { method: 'IPG', status: 'PAID' } })).toBe(false)
  })
})

/** Owner cancel must use skipGuestCancelSms — not blanket skipGuest or receipt-only skip. */
describe('owner cancel guest SMS (regression)', () => {
  beforeEach(() => {
    process.env.ADMIN_ALERT_SMS = 'false'
    createInAppNotification.mockResolvedValue(undefined)
    sendNotification.mockResolvedValue({ sent: true, logged: false })
    resolveSmsProvider.mockReturnValue('log')
  })

  afterEach(() => {
    vi.clearAllMocks()
    delete process.env.ADMIN_ALERT_SMS
  })

  it('sends BOOKING_CANCELLED to guest for PLATFORM source (owner-initiated cancel)', async () => {
    await notifyBookingCancelled({
      ...baseOpts,
      reason: 'owner-cancel',
      skipGuest: skipGuestCancelSms({ source: 'PLATFORM', payment: { method: 'IPG', status: 'PAID' } }),
    })

    const athleteSms = sendNotification.mock.calls.filter(
      (call) => call[0]?.channel === 'sms' && call[0]?.template === 'BOOKING_CANCELLED',
    )
    expect(athleteSms).toHaveLength(1)
    expect(athleteSms[0]![0].to).toBe('09121234567')
  })

  it('sends BOOKING_CANCELLED for CLUB pay-link paid via IPG', async () => {
    await notifyBookingCancelled({
      ...baseOpts,
      reason: 'owner-cancel',
      skipGuest: skipGuestCancelSms({
        source: 'CLUB',
        userId: 'user-1',
        payment: { method: 'IPG', status: 'PAID' },
      }),
    })

    const athleteSms = sendNotification.mock.calls.filter(
      (call) => call[0]?.channel === 'sms' && call[0]?.template === 'BOOKING_CANCELLED',
    )
    expect(athleteSms).toHaveLength(1)
  })

  it('skips guest BOOKING_CANCELLED for CLUB desk cash', async () => {
    await notifyBookingCancelled({
      ...baseOpts,
      reason: 'owner-cancel',
      skipGuest: skipGuestCancelSms({
        source: 'CLUB',
        payment: { method: 'CASH', status: 'PAID' },
        paymentMethod: 'CASH',
      }),
    })

    const athleteSms = sendNotification.mock.calls.filter(
      (call) => call[0]?.channel === 'sms' && call[0]?.template === 'BOOKING_CANCELLED',
    )
    expect(athleteSms).toHaveLength(0)
  })

  it('idempotent: skipGuest true sends no duplicate athlete channel', async () => {
    await notifyBookingCancelled({ ...baseOpts, reason: 'owner-cancel', skipGuest: true })
    await notifyBookingCancelled({ ...baseOpts, reason: 'owner-cancel', skipGuest: true })

    const athleteSms = sendNotification.mock.calls.filter(
      (call) => call[0]?.channel === 'sms' && call[0]?.template === 'BOOKING_CANCELLED',
    )
    expect(athleteSms).toHaveLength(0)
  })
})

describe('clubNotifyName', () => {
  it('prefers Persian name', () => {
    expect(clubNotifyName({ nameFa: 'بهناز', nameEn: 'Behnaz' })).toBe('بهناز')
    expect(clubNotifyName({ nameFa: null, nameEn: 'Behnaz' })).toBe('Behnaz')
    expect(clubNotifyName({})).toBe('باشگاه')
  })

  it('joins guest first and last name', () => {
    expect(personNotifyName('علی', 'رضایی')).toBe('علی رضایی')
    expect(personNotifyName('  علی  ', '', null)).toBe('علی')
  })

  it('prefers owner phone then club phone', () => {
    expect(ownerNotifyPhone({ phone: '021111', owner: { phone: '09120000000' } })).toBe('09120000000')
    expect(ownerNotifyPhone({ phone: '021111', owner: { phone: null } })).toBeNull()
    expect(ownerNotifyPhone({ phone: '09121112233', owner: { phone: null } })).toBe('09121112233')
    expect(ownerNotifyPhone({ phone: null, owner: null })).toBeNull()
  })

  it('builds maps url when lat/lng exist', () => {
    expect(clubNotifyLocation({ addressFa: 'سعادت‌آباد', lat: 35.7, lng: 51.4 })).toEqual({
      address: 'سعادت‌آباد',
      mapsUrl: 'https://maps.google.com/?q=35.7,51.4',
    })
    expect(clubNotifyLocation({ addressFa: 'تهران' })).toEqual({
      address: 'تهران',
      mapsUrl: '',
    })
  })
})

describe('bookingNotify SMS', () => {
  beforeEach(() => {
    process.env.ADMIN_ALERT_SMS = 'false'
    createInAppNotification.mockResolvedValue(undefined)
    sendNotification.mockResolvedValue({ sent: false, logged: true })
    sendSms.mockResolvedValue({ sent: false, logged: true })
    resolveSmsProvider.mockReturnValue('log')
  })

  afterEach(() => {
    vi.clearAllMocks()
    delete process.env.ADMIN_ALERT_SMS
    delete process.env.ADMIN_ALERT_PHONE
    delete process.env.KAVENEGAR_TEMPLATE_PAY_LINK
    delete process.env.KAVENEGAR_TEMPLATE_NOTIFY
  })

  it('sends separate admin booking alerts per bookingId within throttle window', async () => {
    delete process.env.ADMIN_ALERT_SMS
    process.env.ADMIN_ALERT_SMS_ENABLED = 'true'
    process.env.ADMIN_ALERT_PHONE = '09121112233'
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })

    await notifyBookingConfirmed({ ...baseOpts, bookingId: 'booking-a', skipGuest: true })
    await notifyBookingConfirmed({ ...baseOpts, bookingId: 'booking-b', skipGuest: true })

    await vi.waitFor(() => {
      const adminCalls = sendNotification.mock.calls
        .filter((call) => call[0]?.template === 'ADMIN_BOOKING_CONFIRMED')
      expect(adminCalls).toHaveLength(2)
    })
  })

  it('alerts platform admin even when guest SMS is skipped', async () => {
    delete process.env.ADMIN_ALERT_SMS
    process.env.ADMIN_ALERT_SMS_ENABLED = 'true'
    process.env.ADMIN_ALERT_PHONE = '09121112233'
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })

    await notifyBookingConfirmed({ ...baseOpts, phone: null, skipGuest: true })
    await notifyBookingPaid({ ...baseOpts, phone: null, skipGuest: true })
    await notifyBookingCancelled({ ...baseOpts, phone: null, skipGuest: true })

    await vi.waitFor(() => {
      const adminCalls = sendNotification.mock.calls
        .filter((call) => call[0]?.channel === 'sms' && String(call[0].template).startsWith('ADMIN_'))
      expect(adminCalls.length).toBeGreaterThanOrEqual(3)
    })
    const adminCalls = sendNotification.mock.calls
      .filter((call) => call[0]?.channel === 'sms' && String(call[0].template).startsWith('ADMIN_'))
    expect(adminCalls.map((call) => call[0].template)).toEqual([
      'ADMIN_BOOKING_CONFIRMED',
      'ADMIN_BOOKING_PAID',
      'ADMIN_BOOKING_CANCELLED',
    ])
    for (const call of adminCalls) {
      expect(call[0].to).toBe('09121112233')
    }
  })

  it('attempts SMS when provider is live and phone is present', async () => {
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })

    await notifyBookingConfirmed(baseOpts)
    await notifyBookingCancelled({ ...baseOpts, reason: 'test' })
    await notifyBookingPaid(baseOpts)

    const smsCalls = sendNotification.mock.calls.filter((call) => call[0]?.channel === 'sms')
    // Confirmed: no guest SMS (pay-after confirmation). Cancel + paid only.
    expect(smsCalls).toHaveLength(2)
    expect(smsCalls.map((call) => call[0].template)).toEqual([
      'BOOKING_CANCELLED',
      'BOOKING_PAID',
    ])
    for (const call of smsCalls) {
      expect(call[0]).toMatchObject({
        channel: 'sms',
        to: '09121234567',
        clubId: 'club-1',
      })
    }
  })

  it('dry-runs SMS in log mode (auditable body, no live claim)', async () => {
    resolveSmsProvider.mockReturnValue('log')
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    await notifyBookingConfirmed(baseOpts)
    await notifyBookingCancelled(baseOpts)
    await notifyBookingPaid(baseOpts)

    const smsCalls = sendNotification.mock.calls.filter((call) => call[0]?.channel === 'sms')
    expect(smsCalls).toHaveLength(2)
    expect(smsCalls.every((call) => call[0].template.startsWith('BOOKING_'))).toBe(true)
    // In-app + email still run on confirmed/cancelled/paid
    expect(createInAppNotification).toHaveBeenCalledTimes(3)
    const emailCalls = sendNotification.mock.calls.filter((call) => call[0]?.channel === 'email')
    expect(emailCalls).toHaveLength(3)

    expect(logSpy).not.toHaveBeenCalledWith(
      '[bookingNotify:sms]',
      'log',
      'BOOKING_CONFIRMED',
      expect.anything(),
      expect.anything(),
    )
    expect(logSpy).toHaveBeenCalledWith(
      '[bookingNotify:sms]',
      'log',
      'BOOKING_PAID',
      '09121234567',
      expect.stringContaining('پرداخت رزرو ثبت شد'),
    )
    logSpy.mockRestore()
  })

  it('uses Persian in-app titles/bodies', async () => {
    await notifyBookingConfirmed(baseOpts)
    expect(createInAppNotification).toHaveBeenCalledWith(expect.objectContaining({
      type: 'BOOKING_CONFIRMED',
      title: 'رزرو تایید شد',
      body: expect.stringContaining('باشگاه تست'),
    }))
    expect(createInAppNotification.mock.calls[0]![0].body).toMatch(/۱۴۰۵|۱۴۰۴/)
    expect(createInAppNotification.mock.calls[0]![0].body).toMatch(/[۰-۹]{1,2}:[۰-۹]{2}/)

    await notifyBookingCancelled(baseOpts)
    expect(createInAppNotification).toHaveBeenCalledWith(expect.objectContaining({
      type: 'BOOKING_CANCELLED',
      title: 'رزرو لغو شد',
    }))

    await notifyBookingPaid(baseOpts)
    expect(createInAppNotification).toHaveBeenCalledWith(expect.objectContaining({
      type: 'BOOKING_PAID',
      title: 'پرداخت ثبت شد',
    }))
  })

  it('skips SMS when phone is missing even if live', async () => {
    resolveSmsProvider.mockReturnValue('live')

    await notifyBookingConfirmed({ ...baseOpts, phone: null })

    const smsCalls = sendNotification.mock.calls.filter((call) => call[0]?.channel === 'sms')
    expect(smsCalls).toHaveLength(0)
  })

  it('soft-fails SMS errors without throwing', async () => {
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockImplementation(async (opts: { channel: string }) => {
      if (opts.channel === 'sms') throw new Error('gateway down')
      return { sent: true }
    })

    await expect(notifyBookingConfirmed(baseOpts)).resolves.toEqual({ payLinkSmsSent: false })
    expect(createInAppNotification).toHaveBeenCalled()
  })

  it('guest-only phone: SMS without userId (skip in-app)', async () => {
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })

    await notifyBookingConfirmed(guestOnlyOpts)
    await notifyBookingCancelled({ ...guestOnlyOpts, reason: 'owner-cancel' })
    await notifyBookingPaid(guestOnlyOpts)

    expect(createInAppNotification).not.toHaveBeenCalled()
    const smsCalls = sendNotification.mock.calls.filter((call) => call[0]?.channel === 'sms')
    expect(smsCalls).toHaveLength(2)
    for (const call of smsCalls) {
      expect(call[0]).toMatchObject({
        channel: 'sms',
        to: '09129876543',
        clubId: 'club-behnaz',
      })
    }
    expect(smsCalls.map((call) => call[0].template)).toEqual([
      'BOOKING_CANCELLED',
      'BOOKING_PAID',
    ])
  })

  it('guest-only unpaid create: no confirmation SMS (only pay-link when configured)', async () => {
    resolveSmsProvider.mockReturnValue('log')
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    await notifyBookingConfirmed(guestOnlyOpts)

    expect(createInAppNotification).not.toHaveBeenCalled()
    const smsCalls = sendNotification.mock.calls.filter((call) => call[0]?.channel === 'sms')
    expect(smsCalls).toHaveLength(0)
    expect(logSpy).not.toHaveBeenCalledWith(
      '[bookingNotify:sms]',
      'log',
      'BOOKING_CONFIRMED',
      expect.anything(),
      expect.anything(),
    )
    logSpy.mockRestore()
  })

  it('zero-toman PAID uses BOOKING_CONFIRMED SMS, not the payment receipt template', async () => {
    resolveSmsProvider.mockReturnValue('log')
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    await notifyBookingPaid({
      ...baseOpts,
      amountPaid: 0,
      paymentPaid: true,
    })

    expect(logSpy).toHaveBeenCalledWith(
      '[bookingNotify:sms]',
      'log',
      'BOOKING_CONFIRMED',
      '09121234567',
      expect.stringContaining('رزرو تایید شد'),
    )
    expect(logSpy).not.toHaveBeenCalledWith(
      '[bookingNotify:sms]',
      'log',
      'BOOKING_PAID',
      expect.anything(),
      expect.anything(),
    )
    logSpy.mockRestore()
  })

  it('guest paid SMS uses rich confirmation body', async () => {
    resolveSmsProvider.mockReturnValue('log')
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    await notifyBookingPaid({
      ...guestOnlyOpts,
      guestName: 'مهمان تست',
      courtName: 'زمین ۱',
      startTime: '18:00',
      endTime: '20:00',
      paymentPaid: true,
    })

    expect(logSpy).toHaveBeenCalledWith(
      '[bookingNotify:sms]',
      'log',
      'BOOKING_PAID',
      '09129876543',
      expect.stringContaining('رزرو شما با موفقیت ثبت شد.'),
    )
    expect(logSpy).toHaveBeenCalledWith(
      '[bookingNotify:sms]',
      'log',
      'BOOKING_PAID',
      '09129876543',
      expect.stringContaining('۱۸:۰۰ تا ۲۰:۰۰'),
    )
    expect(logSpy).toHaveBeenCalledWith(
      '[bookingNotify:sms]',
      'log',
      'BOOKING_PAID',
      '09129876543',
      expect.stringContaining('/r/'),
    )
    logSpy.mockRestore()
  })

  it('puts pay pin on unpaid create pay-link Lookup (not guest confirmation SMS)', async () => {
    process.env.KAVENEGAR_TEMPLATE_PAY_LINK = 'payments'
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })
    sendSms.mockResolvedValue({ sent: true })

    await notifyBookingConfirmed({
      ...guestOnlyOpts,
      guestName: 'حمید افقه',
      paymentPaid: false,
      payPin: 'ab12cd9x',
      payUrl: 'https://inboxs.ir/p/ab12cd9x',
    })

    const guestSms = sendNotification.mock.calls.find(
      (call) => call[0]?.channel === 'sms' && call[0]?.template === 'BOOKING_CONFIRMED',
    )
    expect(guestSms).toBeUndefined()
    expect(sendSms).toHaveBeenCalledWith(expect.objectContaining({
      to: '09129876543',
      body: 'https://inboxs.ir/p/ab12cd9x',
      lookup: { template: 'payments', token: 'ab12cd9x', token10: 'حمید افقه' },
    }))
  })
  it('sends a tappable pay-link lookup SMS when the panel template is set', async () => {
    process.env.KAVENEGAR_TEMPLATE_PAY_LINK = 'payments'
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })
    sendSms.mockResolvedValue({ sent: true })

    await notifyBookingConfirmed({
      ...guestOnlyOpts,
      paymentPaid: false,
      payPin: 'ab12cd9x',
      payUrl: 'https://inboxs.ir/p/ab12cd9x',
    })

    expect(sendSms).toHaveBeenCalledWith(expect.objectContaining({
      to: '09129876543',
      body: 'https://inboxs.ir/p/ab12cd9x',
      lookup: { template: 'payments', token: 'ab12cd9x', token10: 'دوست' },
    }))
  })

  it('still sends pay-link Lookup when notify Lookup is off (path A)', async () => {
    process.env.KAVENEGAR_TEMPLATE_NOTIFY = 'off'
    process.env.KAVENEGAR_TEMPLATE_PAY_LINK = 'payments'
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })
    sendSms.mockResolvedValue({ sent: true })

    await notifyBookingConfirmed({
      ...guestOnlyOpts,
      paymentPaid: false,
      payPin: 'ab12cd9x',
      payUrl: 'https://inboxs.ir/p/ab12cd9x',
    })

    expect(sendSms).toHaveBeenCalledWith(expect.objectContaining({
      lookup: { template: 'payments', token: 'ab12cd9x', token10: 'دوست' },
    }))
  })

  it('passes guest name as pay-link token10', async () => {
    process.env.KAVENEGAR_TEMPLATE_PAY_LINK = 'payments'
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })
    sendSms.mockResolvedValue({ sent: true })

    await notifyBookingConfirmed({
      ...guestOnlyOpts,
      guestName: 'حمید',
      paymentPaid: false,
      payPin: 'ab12cd9x',
      payUrl: 'https://inboxs.ir/p/ab12cd9x',
    })

    expect(sendSms).toHaveBeenCalledWith(expect.objectContaining({
      lookup: { template: 'payments', token: 'ab12cd9x', token10: 'حمید' },
    }))
  })

  it('sends owner new-order SMS with sessions and no athlete receipt link', async () => {
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })
    clubFindUnique.mockResolvedValue({
      bookingNotifyPhone: null,
      owner: { phone: '09121112233' },
    })

    await notifyOwnerBookingConfirmed({
      ownerPhone: '09121112233',
      clubName: 'بهناز',
      clubId: 'club-1',
      bookingId: 'booking-1',
      guestName: 'علی رضایی',
      guestPhone: '09121234567',
      sessions: [
        { courtName: 'زمین ۱', date: '2026-08-14', startTime: '18:00', endTime: '19:00' },
        { courtName: 'زمین ۱', date: '2026-08-14', startTime: '19:00', endTime: '20:00' },
      ],
    })

    const smsCall = sendNotification.mock.calls.find((call) => call[0]?.channel === 'sms')
    expect(smsCall?.[0]).toMatchObject({
      channel: 'sms',
      to: '09121112233',
      template: 'OWNER_BOOKING_CONFIRMED',
      clubId: 'club-1',
      data: expect.objectContaining({
        guestName: 'علی رضایی',
        guestPhone: '09121234567',
        sessions: expect.arrayContaining([
          expect.objectContaining({ courtName: 'زمین ۱', startTime: '18:00' }),
        ]),
      }),
    })
    expect(smsCall?.[0]?.data).not.toHaveProperty('orderUrl')
    expect(smsCall?.[0]?.data).not.toHaveProperty('receiptUrl')
  })

  it('skips owner new-order SMS when owner phone is missing', async () => {
    resolveSmsProvider.mockReturnValue('live')
    await notifyOwnerBookingConfirmed({
      ownerPhone: null,
      clubName: 'بهناز',
      bookingId: 'booking-1',
      guestName: 'علی',
    })
    expect(sendNotification).not.toHaveBeenCalled()
  })

  it('sends owner new-order SMS on paid (not a separate paid template)', async () => {
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })
    clubFindUnique.mockResolvedValue({
      bookingNotifyPhone: null,
      owner: { phone: '09121112233' },
    })

    await notifyOwnerBookingPaid({
      ownerPhone: '09121112233',
      clubName: 'بهناز',
      clubId: 'club-1',
      bookingId: 'booking-1',
      date: '2026-08-14',
      startTime: '18:00',
      endTime: '20:00',
      courtName: 'زمین ۲',
      guestName: 'علی رضایی',
      guestPhone: '09121234567',
      amountPaid: 750000,
    })

    const smsCall = sendNotification.mock.calls.find((call) => call[0]?.channel === 'sms')
    expect(smsCall?.[0]).toMatchObject({
      channel: 'sms',
      to: '09121112233',
      template: 'OWNER_BOOKING_CONFIRMED',
      clubId: 'club-1',
      data: expect.objectContaining({
        guestName: 'علی رضایی',
        guestPhone: '09121234567',
        courtName: 'زمین ۲',
        startTime: '18:00',
        endTime: '20:00',
      }),
    })
    expect(smsCall?.[0]?.data).not.toHaveProperty('amountPaid')
  })

  it('skips owner paid SMS when owner phone is missing', async () => {
    resolveSmsProvider.mockReturnValue('live')
    await notifyOwnerBookingPaid({
      ownerPhone: null,
      clubName: 'بهناز',
      date: '2026-08-14',
      startTime: '18:00',
      amountPaid: 1000,
    })
    expect(sendNotification).not.toHaveBeenCalled()
  })

  it('sends owner cancelled SMS with guest and time', async () => {
    resolveSmsProvider.mockReturnValue('live')
    sendNotification.mockResolvedValue({ sent: true })
    clubFindUnique.mockResolvedValue({
      bookingNotifyPhone: null,
      owner: { phone: '09121112233' },
    })

    await notifyOwnerBookingCancelled({
      ownerPhone: '09121112233',
      clubName: 'بهناز',
      clubId: 'club-1',
      bookingId: 'booking-1',
      date: '2026-08-14',
      startTime: '18:00',
      endTime: '20:00',
      courtName: 'زمین ۲',
      guestName: 'علی رضایی',
      guestPhone: '09121234567',
    })

    const smsCall = sendNotification.mock.calls.find((call) => call[0]?.channel === 'sms')
    expect(smsCall?.[0]).toMatchObject({
      channel: 'sms',
      to: '09121112233',
      template: 'OWNER_BOOKING_CANCELLED',
      clubId: 'club-1',
    })
  })
})

describe('whenLine series copy', () => {
  it('describes a recurring date range and session count', () => {
    expect(whenLine({
      date: '2026-08-14',
      finishDate: '2026-09-10',
      startTime: '18:00',
      sessionCount: 4,
    })).toContain('۴ سانس')
    expect(whenLine({
      date: '2026-08-14',
      finishDate: '2026-09-10',
      startTime: '18:00',
      sessionCount: 4,
    })).toMatch(/تا/)
  })

  it('keeps single-slot copy when sessionCount is 1', () => {
    const line = whenLine({
      date: '2026-08-14',
      finishDate: '2026-09-10',
      startTime: '18:00',
      sessionCount: 1,
    })
    expect(line).not.toContain('سانس')
    expect(line).toContain('۱۸:۰۰')
  })
})

describe('club-side SMS fan-out', () => {
  beforeEach(() => {
    sendNotification.mockReset()
    resolveSmsProvider.mockReturnValue('log')
    clubFindUnique.mockReset()
  })

  it('sends owner booking SMS to owner and bookingNotifyPhone only (not club listing phone)', async () => {
    clubFindUnique.mockResolvedValue({
      bookingNotifyPhone: '09124444444',
      owner: { phone: '09120000000' },
    })
    await notifyOwnerBookingConfirmed({
      ownerPhone: '09120000000',
      clubName: 'باشگاه',
      clubId: 'c1',
      bookingId: 'b1',
      date: '2026-10-29',
      startTime: '15:00',
    })
    const tos = sendNotification.mock.calls.map((c) => (c[0] as { to: string }).to)
    expect(tos).toEqual(['09120000000', '09124444444'])
  })

  it('does not SMS club listing phone when only bookingNotifyPhone and owner are set', async () => {
    clubFindUnique.mockResolvedValue({
      bookingNotifyPhone: null,
      owner: { phone: '09120000000' },
    })
    await notifyOwnerBookingConfirmed({
      ownerPhone: '09120000000',
      clubName: 'باشگاه',
      clubId: 'c1',
      bookingId: 'b1',
      date: '2026-10-29',
      startTime: '15:00',
    })
    const tos = sendNotification.mock.calls.map((c) => (c[0] as { to: string }).to)
    expect(tos).toEqual(['09120000000'])
    expect(tos).not.toContain('09121111111')
  })

  it('does not notify unlisted staff when owner has no mobile', async () => {
    clubFindUnique.mockResolvedValue({
      phone: null,
      bookingNotifyPhone: null,
      owner: null,
    })
    await notifyOwnerBookingCancelled({
      ownerPhone: null, clubName: 'x', clubId: 'c1', date: '2026-10-29', startTime: '15:00',
    })
    expect(sendNotification).not.toHaveBeenCalled()
  })
})

describe('clubSideNotifyPhones', () => {
  beforeEach(() => {
    clubFindUnique.mockReset()
  })

  it('includes bookingNotifyPhone when set', async () => {
    clubFindUnique.mockResolvedValue({
      bookingNotifyPhone: '09124444444',
      owner: { phone: '09120000000' },
    })
    const phones = await clubSideNotifyPhones('09120000000', 'c1')
    expect(phones).toEqual(['09120000000', '09124444444'])
  })

  it('owner only when bookingNotifyPhone is empty', async () => {
    clubFindUnique.mockResolvedValue({
      bookingNotifyPhone: null,
      owner: { phone: '09120000000' },
    })
    const phones = await clubSideNotifyPhones('09120000000', 'c1')
    expect(phones).toEqual(['09120000000'])
  })

  it('dedupes bookingNotifyPhone when same as owner mobile', async () => {
    clubFindUnique.mockResolvedValue({
      bookingNotifyPhone: '09120000000',
      owner: { phone: '09120000000' },
    })
    const phones = await clubSideNotifyPhones('09120000000', 'c1')
    expect(phones).toEqual(['09120000000'])
  })
})
