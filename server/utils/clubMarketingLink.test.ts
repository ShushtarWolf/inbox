import { describe, expect, it, vi, beforeEach } from 'vitest'
import { hashVisitorKey } from './clubMarketingLink.ts'

const findUnique = vi.fn()
const upsert = vi.fn()
const create = vi.fn()
const update = vi.fn()
const transaction = vi.fn(async (fn: (tx: unknown) => Promise<void>) => {
  await fn({
    clubMarketingLinkDayStat: { upsert, update },
    clubMarketingLinkDayVisitor: { create },
  })
})

vi.stubGlobal('prisma', {
  clubMarketingLink: { findUnique },
  $transaction: transaction,
})

const getHeader = vi.fn()
const getCookie = vi.fn()
const setCookie = vi.fn()
vi.stubGlobal('getHeader', (...args: unknown[]) => getHeader(...args))
vi.stubGlobal('getCookie', (...args: unknown[]) => getCookie(...args))
vi.stubGlobal('setCookie', (...args: unknown[]) => setCookie(...args))

describe('clubMarketingLink utils', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getHeader.mockReturnValue('Mozilla/5.0 iPhone')
    getCookie.mockReturnValue('visitor-abc')
  })

  it('hashes visitor keys deterministically', () => {
    const a = hashVisitorKey('v1', 'link1', '2026-12-14')
    const b = hashVisitorKey('v1', 'link1', '2026-12-14')
    expect(a).toBe(b)
    expect(a).not.toBe(hashVisitorKey('v2', 'link1', '2026-12-14'))
  })

  it('resolveMarketingLinkIdForClub returns null when cookie missing', async () => {
    getCookie.mockReturnValue(undefined)
    const { resolveMarketingLinkIdForClub } = await import('./clubMarketingLink.ts')
    const id = await resolveMarketingLinkIdForClub({} as never, 'club-1')
    expect(id).toBeNull()
  })

  it('resolveMarketingLinkIdForClub matches club', async () => {
    getCookie.mockReturnValue('link-9')
    findUnique.mockResolvedValue({ id: 'link-9', clubId: 'club-1' })
    const { resolveMarketingLinkIdForClub } = await import('./clubMarketingLink.ts')
    const id = await resolveMarketingLinkIdForClub({} as never, 'club-1')
    expect(id).toBe('link-9')
  })

  it('resolveMarketingLinkIdForClub rejects wrong club', async () => {
    getCookie.mockReturnValue('link-9')
    findUnique.mockResolvedValue({ id: 'link-9', clubId: 'club-other' })
    const { resolveMarketingLinkIdForClub } = await import('./clubMarketingLink.ts')
    const id = await resolveMarketingLinkIdForClub({} as never, 'club-1')
    expect(id).toBeNull()
  })
})