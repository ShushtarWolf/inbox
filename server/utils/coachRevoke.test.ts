import { beforeEach, describe, expect, it, vi } from 'vitest'

const findUnique = vi.fn()
const update = vi.fn()
const notify = vi.fn()

vi.mock('./coachNotify', () => ({
  notifyCoachApplicationReviewed: (...args: unknown[]) => notify(...args),
}))

vi.stubGlobal('prisma', {
  coach: {
    findUnique: (...args: unknown[]) => findUnique(...args),
    update: (...args: unknown[]) => update(...args),
  },
})

import { softRevokeCoach } from './coachRevoke'
import { PUBLIC_COACH_WHERE } from './coaches'

describe('softRevokeCoach (policy A)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('revokes APPROVED: REJECTED + isBookable false, no session cancel, COACH_REVOKED notify', async () => {
    findUnique.mockResolvedValue({
      id: 'c1',
      nameFa: 'سارا',
      approvalStatus: 'APPROVED',
      user: { email: 'c@x.test', phone: '09120000000' },
    })
    update.mockResolvedValue({
      id: 'c1',
      approvalStatus: 'REJECTED',
      approvalNote: 'توقف موقت',
    })

    const result = await softRevokeCoach('c1', { kind: 'revoke', note: 'توقف موقت' })

    expect(result).toEqual({
      id: 'c1',
      status: 'REJECTED',
      kind: 'revoke',
      wasApproved: true,
    })
    expect(update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: expect.objectContaining({
        approvalStatus: 'REJECTED',
        isBookable: false,
        clubId: null,
        approvalNote: 'توقف موقت',
      }),
    })
    // Policy A: util must not query/cancel sessions or money tables.
    expect(Object.keys(prisma)).toEqual(['coach'])
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'revoked',
        coachName: 'سارا',
        note: 'توقف موقت',
        email: 'c@x.test',
        phone: '09120000000',
      }),
    )
  })

  it('reject of PENDING uses application-denial notify', async () => {
    findUnique.mockResolvedValue({
      id: 'c2',
      nameFa: 'علی',
      approvalStatus: 'PENDING',
      user: { email: null, phone: null },
    })
    update.mockResolvedValue({ id: 'c2', approvalStatus: 'REJECTED', approvalNote: null })

    const result = await softRevokeCoach('c2', { kind: 'reject' })
    expect(result?.wasApproved).toBe(false)
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'rejected' }))
  })

  it('reject of APPROVED still sends revoked copy (post-approval)', async () => {
    findUnique.mockResolvedValue({
      id: 'c3',
      nameFa: 'مینا',
      approvalStatus: 'APPROVED',
      user: null,
    })
    update.mockResolvedValue({ id: 'c3', approvalStatus: 'REJECTED', approvalNote: null })

    await softRevokeCoach('c3', { kind: 'reject' })
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'revoked' }))
  })

  it('revoke of PENDING returns null', async () => {
    findUnique.mockResolvedValue({
      id: 'c4',
      nameFa: 'x',
      approvalStatus: 'PENDING',
      user: null,
    })
    expect(await softRevokeCoach('c4', { kind: 'revoke' })).toBeNull()
    expect(update).not.toHaveBeenCalled()
  })

  it('already REJECTED returns null', async () => {
    findUnique.mockResolvedValue({
      id: 'c5',
      nameFa: 'x',
      approvalStatus: 'REJECTED',
      user: null,
    })
    expect(await softRevokeCoach('c5', { kind: 'reject' })).toBeNull()
    expect(update).not.toHaveBeenCalled()
  })

  it('PUBLIC_COACH_WHERE still only APPROVED (picker + discovery drop revoked)', () => {
    expect(PUBLIC_COACH_WHERE).toEqual({ approvalStatus: 'APPROVED' })
  })
})
