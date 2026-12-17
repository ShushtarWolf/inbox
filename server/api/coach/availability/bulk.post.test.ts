import { beforeEach, describe, expect, it, vi } from 'vitest'

const preview = vi.fn()
const apply = vi.fn()

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('assertCoachProductEnabled', () => {})
vi.stubGlobal('requireRole', async () => ({ id: 'user-1' }))
vi.stubGlobal('readBody', async () => ({ weekdays: [1] }))
vi.stubGlobal('createError', (opts: { statusCode?: number; statusMessage?: string }) => {
  const err = new Error(opts.statusMessage || 'error') as Error & { statusCode?: number }
  err.statusCode = opts.statusCode
  return err
})
vi.stubGlobal('prisma', {
  coach: {
    findUnique: vi.fn(async () => ({ id: 'coach-1', userId: 'user-1' })),
  },
})
vi.mock('../../../utils/coachAvailabilityBulkApply', () => ({
  previewCoachAvailabilityBulkForCoach: preview,
  applyCoachAvailabilityBulk: apply,
}))

describe('coach/availability/bulk-preview.post', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    preview.mockResolvedValue({ conflicts: [], willCreate: 1, willReplace: 0 })
  })

  it('returns preview payload for coach', async () => {
    const { default: handler } = await import('./bulk-preview.post')
    const result = await handler({} as never)
    expect(preview).toHaveBeenCalledWith('coach-1', { weekdays: [1] })
    expect(result).toEqual({ conflicts: [], willCreate: 1, willReplace: 0 })
  })
})

describe('coach/availability/bulk.post', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apply.mockResolvedValue({ created: 2, deleted: 0, conflicts: [] })
  })

  it('applies bulk availability', async () => {
    const { default: handler } = await import('./bulk.post')
    const result = await handler({} as never)
    expect(apply).toHaveBeenCalledWith('coach-1', { weekdays: [1] })
    expect(result.created).toBe(2)
  })
})