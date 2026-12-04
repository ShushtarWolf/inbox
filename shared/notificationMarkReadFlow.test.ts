import { describe, expect, it, vi } from 'vitest'
import { markAllNotificationsSequential } from './notificationMarkReadFlow.ts'

describe('markAllNotificationsSequential', () => {
  it('marks every id when all patches succeed', async () => {
    const patch = vi.fn(async () => {})
    const result = await markAllNotificationsSequential(['a', 'b'], patch)
    expect(result).toEqual({ ok: true, markedCount: 2 })
    expect(patch).toHaveBeenCalledTimes(2)
  })

  it('fails on first error without partial flag', async () => {
    const patch = vi.fn(async (id: string) => {
      if (id === 'bad') throw new Error('network')
    })
    const result = await markAllNotificationsSequential(['bad', 'c'], patch)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.partial).toBe(false)
      expect(result.markedCount).toBe(0)
      expect(result.total).toBe(2)
    }
    expect(patch).toHaveBeenCalledTimes(1)
  })

  it('reports partial progress when a later patch fails', async () => {
    const patch = vi.fn(async (id: string) => {
      if (id === 'second') throw new Error('fail')
    })
    const result = await markAllNotificationsSequential(['first', 'second', 'third'], patch)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.partial).toBe(true)
      expect(result.markedCount).toBe(1)
      expect(result.total).toBe(3)
    }
    expect(patch).toHaveBeenCalledTimes(2)
  })
})