import { describe, expect, it } from 'vitest'
import {
  buildClubSocialLinks,
  clubSocialLinkCaption,
  normalizeClubSocialField,
  normalizeClubSocialPatch,
} from '#shared/clubSocialLinks.ts'

describe('clubSocialLinks', () => {
  it('normalizes instagram handles and URLs', () => {
    expect(normalizeClubSocialField('instagram', '@my_club')).toBe('https://www.instagram.com/my_club/')
    expect(normalizeClubSocialField('instagram', 'https://instagram.com/my_club')).toBe('https://www.instagram.com/my_club/')
    expect(normalizeClubSocialField('instagram', 'javascript:alert(1)')).toBeNull()
  })

  it('normalizes telegram handles and URLs', () => {
    expect(normalizeClubSocialField('telegram', '@padelzone')).toBe('https://t.me/padelzone')
    expect(normalizeClubSocialField('telegram', 'https://t.me/padelzone')).toBe('https://t.me/padelzone')
  })

  it('normalizes whatsapp mobiles and rejects unsafe URLs', () => {
    expect(normalizeClubSocialField('whatsapp', '09121234567')).toBe('989121234567')
    expect(normalizeClubSocialField('whatsapp', 'https://wa.me/989121234567')).toBe('https://wa.me/989121234567')
  })

  it('normalizes website URLs with default https', () => {
    expect(normalizeClubSocialField('website', 'example.com')).toBe('https://example.com')
    expect(normalizeClubSocialField('website', 'https://club.example.com/path')).toBe('https://club.example.com/path')
  })

  it('clears empty patch fields and errors on invalid values', () => {
    const cleared = normalizeClubSocialPatch({ instagram: '  ' })
    expect(cleared.data.instagram).toBeNull()
    expect(Object.keys(cleared.errors)).toHaveLength(0)

    const invalid = normalizeClubSocialPatch({ telegram: 'not valid!!' })
    expect(invalid.errors.telegram).toBe('telegram')
  })

  it('builds public links in stable order', () => {
    const links = buildClubSocialLinks({
      website: 'https://inboxs.ir',
      instagram: '@club',
      telegram: null,
      whatsapp: '09120001122',
    })
    expect(links.map((l) => l.id)).toEqual(['instagram', 'whatsapp', 'website'])
    expect(links.find((l) => l.id === 'whatsapp')?.href).toMatch(/^https:\/\/wa\.me\/98/)
  })

  it('formats captions for handles and hosts', () => {
    expect(clubSocialLinkCaption('instagram', 'https://www.instagram.com/my_club/')).toBe('@my_club')
    expect(clubSocialLinkCaption('instagram', 'https://www.instagram.com/p/ABC123/')).toBe('')
    expect(clubSocialLinkCaption('telegram', 'https://t.me/joinchat/AAAA')).toBe('')
    expect(clubSocialLinkCaption('whatsapp', 'https://wa.me/989121234567')).toBe('')
    expect(clubSocialLinkCaption('website', 'https://inboxs.ir/about')).toBe('inboxs.ir')
  })
})