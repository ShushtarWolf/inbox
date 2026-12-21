import { describe, expect, it } from 'vitest'
import { chatRoleFromUser, chatThreadPath, normalizeChatBody } from './chat.ts'

describe('normalizeChatBody', () => {
  it('trims and accepts a short message', () => {
    expect(normalizeChatBody('  سلام  ')).toBe('سلام')
  })

  it('rejects empty or oversized bodies', () => {
    expect(normalizeChatBody('   ')).toBeNull()
    expect(normalizeChatBody('x'.repeat(4001))).toBeNull()
  })
})

describe('chatThreadPath', () => {
  it('routes each panel to its thread', () => {
    expect(chatThreadPath('ATHLETE', 'c1')).toBe('/athlete/chats/c1')
    expect(chatThreadPath('COACH', 'c1')).toBe('/coach/chats/c1')
    expect(chatThreadPath('CLUB_ADMIN', 'c1')).toBe('/owner/chats/c1')
  })
})

describe('chatRoleFromUser', () => {
  it('prefers club admin when the account also has other roles', () => {
    expect(chatRoleFromUser({ role: 'ATHLETE', secondaryRole: 'CLUB_ADMIN' })).toBe('CLUB_ADMIN')
  })
})
