import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sendNotification = vi.fn()

vi.mock('./notify', () => ({
  sendNotification: (...args: unknown[]) => sendNotification(...args),
}))

vi.mock('#shared/sms.ts', () => ({
  resolveSmsProvider: () => 'log',
}))

const clubFindUnique = vi.fn()
const userFindUnique = vi.fn()
const shebaChangeFindFirst = vi.fn()
const shebaChangeUpdate = vi.fn()
const shebaChangeCreate = vi.fn()

vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})
vi.stubGlobal('prisma', {
  club: { findUnique: clubFindUnique },
  user: { findUnique: userFindUnique },
  shebaChangeRequest: {
    findFirst: shebaChangeFindFirst,
    update: shebaChangeUpdate,
    create: shebaChangeCreate,
  },
})

import { submitClubShebaChange } from './shebaChange'

const OTHER = 'IR062960000000100324200001'

describe('shebaChange admin alert', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.ADMIN_ALERT_SMS_ENABLED
    delete process.env.ADMIN_ALERT_PHONE
    shebaChangeFindFirst.mockResolvedValue(null)
    shebaChangeCreate.mockResolvedValue({
      id: 'req-1',
      subject: 'CLUB',
      status: 'PENDING',
      proposedSheba: OTHER,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('still returns success when display-name lookup for admin SMS throws', async () => {
    clubFindUnique.mockResolvedValueOnce({ sheba: null })
    clubFindUnique.mockRejectedValueOnce(new Error('lookup failed'))

    const result = await submitClubShebaChange('club-1', OTHER)

    expect(result.pendingRequest?.id).toBe('req-1')
    expect(result.sheba).toBeNull()

    await vi.waitFor(() => {
      expect(clubFindUnique).toHaveBeenCalledTimes(2)
    })
    expect(sendNotification).not.toHaveBeenCalled()
  })
})