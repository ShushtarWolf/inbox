import { describe, expect, it, vi, beforeEach } from 'vitest'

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

vi.stubGlobal('prisma', { clubMarketingLink: { findUnique }, $transaction: transaction })

const getHeader = vi.fn(() => 'Mozilla/5.0 iPhone')
const getCookie = vi.fn()
const setCookie = vi.fn()
const sendRedirect = vi.fn()
vi.stubGlobal('getHeader', (...a: unknown[]) => getHeader(...a))
vi.stubGlobal('getCookie', (...a: unknown[]) => getCookie(...a))
vi.stubGlobal('setCookie', (...a: unknown[]) => setCookie(...a))
vi.stubGlobal('sendRedirect', (...a: unknown[]) => sendRedirect(...a))

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)

describe('marketing-link-r middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getCookie.mockReturnValue('visitor-1')
  })

  it('redirects short known codes to the club page', async () => {
    findUnique.mockResolvedValue({
      id: 'link-1',
      club: { slug: 'elm-sanat', status: 'ACTIVE' },
    })
    const handler = (await import('./marketing-link-r.ts')).default as (event: unknown) => Promise<unknown>
    const event = {
      method: 'GET',
      path: '/r/instagram',
    }
    await handler(event)
    expect(sendRedirect).toHaveBeenCalledWith(
      event,
      '/clubs/elm-sanat?inbox_mref=link-1',
      302,
    )
  })

  it('ignores receipt-length paths', async () => {
    const handler = (await import('./marketing-link-r.ts')).default as (event: unknown) => Promise<unknown>
    const long = 'YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoxMjM0NTY3ODkwABC'
    await handler({ method: 'GET', path: `/r/${long}` })
    expect(findUnique).not.toHaveBeenCalled()
    expect(sendRedirect).not.toHaveBeenCalled()
  })
})