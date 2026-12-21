import { describe, expect, it } from 'vitest'
import { inAppNotificationHref } from './inAppNotificationHref'

describe('inAppNotificationHref', () => {
  it('prefers explicit metadata href', () => {
    expect(inAppNotificationHref('BOOKING_PAID', { href: '/owner/calendar' })).toBe('/owner/calendar')
  })

  it('defaults discount application requests tab for owners', () => {
    expect(inAppNotificationHref('DISCOUNT_APPLICATION', { clubId: 'c1' })).toBe(
      '/owner/discounts?tab=requests',
    )
  })

  it('links athlete discount rejection to profile (student-card section)', () => {
    expect(inAppNotificationHref('DISCOUNT_REJECTED', { clubId: 'c1', reason: 'x' })).toBe(
      '/athlete/profile',
    )
  })

  it('returns null for unknown types', () => {
    expect(inAppNotificationHref('WAITLIST', null)).toBeNull()
  })

  it('deep-links chat messages to the recipient panel thread', () => {
    expect(inAppNotificationHref('CHAT_MESSAGE', {
      conversationId: 'conv1',
      panelRole: 'CLUB_ADMIN',
    })).toBe('/owner/chats/conv1')
  })
})