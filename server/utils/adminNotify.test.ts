import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sendNotification = vi.fn()
const resolveSmsProvider = vi.fn()

vi.mock('./notify', () => ({
  sendNotification: (...args: unknown[]) => sendNotification(...args),
}))

vi.mock('#shared/sms.ts', () => ({
  resolveSmsProvider: () => resolveSmsProvider(),
}))

import {
  adminAlertPhone,
  adminAlertPhones,
  isAdminAlertSmsEnabled,
  notifyAdminClubApplication,
  notifyAdminSms,
  notifyAdminSupportTicket,
  notifyAdminWithdrawRequest,
  scheduleAdminShebaChangeAlert,
  withdrawFinanceAlertPhones,
} from './adminNotify'

const prismaClubFindUnique = vi.fn()
const prismaUserFindUnique = vi.fn()
vi.stubGlobal('prisma', {
  club: { findUnique: prismaClubFindUnique },
  user: { findUnique: prismaUserFindUnique },
})

describe('adminNotify', () => {
  beforeEach(() => {
    sendNotification.mockResolvedValue({ sent: true })
    resolveSmsProvider.mockReturnValue('live')
    delete process.env.ADMIN_ALERT_SMS_ENABLED
    delete process.env.ADMIN_ALERT_SMS
    delete process.env.ADMIN_ALERT_PHONE
    delete process.env.WITHDRAW_FINANCE_ALERT_PHONE
    delete process.env.FINANCE_ALERT_PHONE
    delete process.env.ADMIN_ALERT_SMS_THROTTLE_SEC
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('is disabled by default until ADMIN_ALERT_SMS_ENABLED=true', () => {
    expect(isAdminAlertSmsEnabled()).toBe(false)
    expect(adminAlertPhones()).toEqual([])
    expect(adminAlertPhone()).toBeNull()
  })

  it('parses comma-separated ADMIN_ALERT_PHONE', () => {
    process.env.ADMIN_ALERT_SMS_ENABLED = 'true'
    process.env.ADMIN_ALERT_PHONE = '09121112233, 09124445566'
    expect(adminAlertPhones()).toEqual(['09121112233', '09124445566'])
  })

  it('disables when ADMIN_ALERT_SMS=false (legacy)', () => {
    process.env.ADMIN_ALERT_SMS_ENABLED = 'true'
    process.env.ADMIN_ALERT_PHONE = '09121112233'
    process.env.ADMIN_ALERT_SMS = 'false'
    expect(adminAlertPhones()).toEqual([])
  })

  it('skips send when phone list empty', async () => {
    process.env.ADMIN_ALERT_SMS_ENABLED = 'true'
    notifyAdminClubApplication({ clubName: 'تست', city: 'تهران' })
    await vi.waitFor(() => {
      expect(sendNotification).not.toHaveBeenCalled()
    })
  })

  it('queues admin SMS to all configured phones', async () => {
    process.env.ADMIN_ALERT_SMS_ENABLED = 'true'
    process.env.ADMIN_ALERT_PHONE = '09121112233,09124445566'
    notifyAdminSms('ADMIN_CLUB_APPLICATION', { clubName: 'تست' })
    await vi.waitFor(() => {
      expect(sendNotification).toHaveBeenCalledTimes(2)
    })
    expect(sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'sms',
        to: '09121112233',
        template: 'ADMIN_CLUB_APPLICATION',
        data: expect.objectContaining({
          adminUrl: expect.stringContaining('/admin/applications'),
        }),
      }),
    )
  })

  it('throttles duplicate dedupe keys', async () => {
    process.env.ADMIN_ALERT_SMS_ENABLED = 'true'
    process.env.ADMIN_ALERT_PHONE = '09121112233'
    notifyAdminSupportTicket({ ticketId: 't1', source: 'ATHLETE', senderName: 'علی' })
    notifyAdminSupportTicket({ ticketId: 't1', source: 'ATHLETE', senderName: 'علی' })
    await vi.waitFor(() => {
      expect(sendNotification).toHaveBeenCalledTimes(1)
    })
  })

  it('swallows errors from sheba alert display-name lookup', async () => {
    prismaClubFindUnique.mockRejectedValue(new Error('db down'))
    expect(() => scheduleAdminShebaChangeAlert({
      requestId: 'req-1',
      subject: 'CLUB',
      clubId: 'club-1',
    })).not.toThrow()
    await vi.waitFor(() => {
      expect(prismaClubFindUnique).toHaveBeenCalled()
    })
    expect(sendNotification).not.toHaveBeenCalled()
  })

  it('routes withdraw alerts to platform admin phones only', async () => {
    process.env.ADMIN_ALERT_SMS_ENABLED = 'true'
    process.env.ADMIN_ALERT_PHONE = '09121112233'
    process.env.WITHDRAW_FINANCE_ALERT_PHONE = '09129998877'
    expect(withdrawFinanceAlertPhones()).toEqual(['09121112233'])
    notifyAdminWithdrawRequest({
      kind: 'coach',
      amount: 250000,
      userName: 'بهناز',
      requestId: 'w1',
    })
    await vi.waitFor(() => {
      expect(sendNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          to: '09121112233',
          template: 'ADMIN_WITHDRAW_REQUEST',
        }),
      )
    })
  })
})