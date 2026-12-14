import { beforeEach, describe, expect, it, vi } from 'vitest'

const notifyAdminSupportTicketReply = vi.fn()

vi.mock('../../../utils/rateLimit', () => ({
  enforceRateLimit: async () => {},
}))
vi.mock('../../../utils/adminNotify', () => ({
  notifyAdminSupportTicketReply: (...args: unknown[]) => notifyAdminSupportTicketReply(...args),
}))

const supportTicketFindFirst = vi.fn()
const supportTicketUpdate = vi.fn()

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('enforceRateLimit', async () => {})
vi.stubGlobal('requireUser', async () => ({ id: 'user-1', name: 'رضا' }))
vi.stubGlobal('getRouterParam', () => 'ticket-1')
vi.stubGlobal('readBody', async () => ({ body: 'پاسخ جدید من' }))
vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})
vi.stubGlobal('prisma', {
  supportTicket: {
    findFirst: supportTicketFindFirst,
    update: supportTicketUpdate,
  },
})

describe('POST /api/support/tickets/:id/reply', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    supportTicketFindFirst.mockResolvedValue({ id: 'ticket-1', status: 'IN_PROGRESS' })
    supportTicketUpdate.mockResolvedValue({ id: 'ticket-1', status: 'IN_PROGRESS' })
  })

  it('notifies platform admin when user adds a reply', async () => {
    const { default: handler } = await import('./tickets/[id]/reply.post.ts')
    await handler({} as never)
    expect(notifyAdminSupportTicketReply).toHaveBeenCalledWith({
      ticketId: 'ticket-1',
      senderName: 'رضا',
    })
  })
})