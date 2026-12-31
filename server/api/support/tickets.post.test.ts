import { beforeEach, describe, expect, it, vi } from 'vitest'

const notifyAdminSupportTicket = vi.fn()

vi.mock('../../utils/rateLimit', () => ({
  enforceRateLimit: async () => {},
}))
vi.mock('../../utils/adminNotify', () => ({
  notifyAdminSupportTicket: (...args: unknown[]) => notifyAdminSupportTicket(...args),
}))

const supportTicketCreate = vi.fn()

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('enforceRateLimit', async () => {})
vi.stubGlobal('readBody', async () => ({
  body: 'سلام، مشکل پرداخت دارم',
  name: 'علی',
  email: 'ali@example.com',
}))
vi.stubGlobal('readUserSessionSafe', async () => ({ user: null }))
vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})
vi.stubGlobal('prisma', {
  user: { findUnique: vi.fn() },
  booking: { findUnique: vi.fn() },
  staffMembership: { findFirst: vi.fn() },
  supportTicket: { create: supportTicketCreate },
})

describe('POST /api/support/tickets', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    supportTicketCreate.mockResolvedValue({
      id: 'ticket-1',
      status: 'OPEN',
      createdAt: new Date(),
    })
  })

  it('notifies platform admin after ticket is created', async () => {
    const { default: handler } = await import('./tickets.post.ts')
    await handler({} as never)
    expect(notifyAdminSupportTicket).toHaveBeenCalledWith({
      ticketId: 'ticket-1',
      source: 'CONTACT',
      senderName: 'علی',
    })
  })
})