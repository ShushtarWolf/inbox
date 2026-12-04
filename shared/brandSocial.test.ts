import { describe, expect, it } from 'vitest'
import { INBOX_INSTAGRAM_URL, INBOX_ORGANIZATION_SAME_AS } from './brandSocial.ts'

describe('brandSocial', () => {
  it('exposes the official Inbox Instagram profile without tracking params', () => {
    expect(INBOX_INSTAGRAM_URL).toBe('https://www.instagram.com/inboxs.ir')
    expect(INBOX_INSTAGRAM_URL).not.toContain('?')
    expect(INBOX_ORGANIZATION_SAME_AS).toEqual([INBOX_INSTAGRAM_URL])
  })
})