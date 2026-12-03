import { createError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const verifySecret = vi.fn()

vi.mock('./password', () => ({
  hashSecret: vi.fn((v: string) => v),
  verifySecret: (...args: unknown[]) => verifySecret(...args),
}))

const prismaMock = {
  phoneOtp: {
    findFirst: vi.fn(),
    updateMany: vi.fn(),
  },
}

vi.stubGlobal('prisma', prismaMock)
vi.stubGlobal('createError', createError)

const baseRecord = {
  id: 'otp-1',
  codeHash: 'hash',
  attempts: 0,
  role: null,
  payloadJson: null,
  phone: '09121234567',
  purpose: 'login',
}

describe('consumePhoneOtp attempt budget', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    prismaMock.phoneOtp.findFirst.mockResolvedValue({ ...baseRecord })
    prismaMock.phoneOtp.updateMany.mockResolvedValue({ count: 1 })
    verifySecret.mockReturnValue(false)
  })

  it('claims an attempt atomically before verifying the code (regression)', async () => {
    const { consumePhoneOtp } = await import('./otp')
  const callOrder: string[] = []
    prismaMock.phoneOtp.updateMany.mockImplementation(async (args: { data: { consumedAt?: Date; attempts?: { increment: number } } }) => {
      if ('consumedAt' in (args.data || {})) callOrder.push('consume')
      else callOrder.push('attempt')
      return { count: 1 }
    })
    verifySecret.mockImplementation(() => {
      callOrder.push('verify')
      return false
    })

    await expect(consumePhoneOtp({
      phoneRaw: '09121234567',
      code: '0000',
      purpose: 'login',
    })).rejects.toMatchObject({ statusCode: 400, statusMessage: 'Invalid OTP' })

    expect(callOrder).toEqual(['attempt', 'verify'])
    expect(prismaMock.phoneOtp.updateMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ attempts: { lt: 5 } }),
        data: { attempts: { increment: 1 } },
      }),
    )
  })

  it('returns 429 when no attempt can be claimed at the ceiling', async () => {
    prismaMock.phoneOtp.updateMany.mockResolvedValueOnce({ count: 0 })
    const { consumePhoneOtp } = await import('./otp')
    await expect(consumePhoneOtp({
      phoneRaw: '09121234567',
      code: '0000',
      purpose: 'login',
    })).rejects.toMatchObject({ statusCode: 429, statusMessage: 'Too many attempts' })
    expect(verifySecret).not.toHaveBeenCalled()
  })

  it('preserves successful one-time consumption', async () => {
    verifySecret.mockReturnValue(true)
    const { consumePhoneOtp } = await import('./otp')
    const result = await consumePhoneOtp({
      phoneRaw: '09121234567',
      code: '1234',
      purpose: 'login',
    })
    expect(result.phone).toBe('09121234567')
    expect(prismaMock.phoneOtp.updateMany).toHaveBeenCalledTimes(2)
    expect(prismaMock.phoneOtp.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { consumedAt: expect.any(Date) } }),
    )
  })
})