import { describe, expect, it } from 'vitest'
import { clubPublishImageMissing, isValidClubPhotoUrl } from './clubPublishImages.ts'

describe('clubPublishImages', () => {
  it('rejects placeholders and empty photo urls', () => {
    expect(isValidClubPhotoUrl(null)).toBe(false)
    expect(isValidClubPhotoUrl('/placeholders/club.svg')).toBe(false)
    expect(isValidClubPhotoUrl('/uploads/admin/x.webp')).toBe(true)
  })

  it('requires photo and cover before publish', () => {
    expect(
      clubPublishImageMissing({ image: '/uploads/a.jpg' }, [{ url: '/uploads/b.jpg', sortOrder: 0 }]),
    ).toEqual([])
    expect(clubPublishImageMissing({ image: null }, [])).toEqual(['photo', 'cover'])
    expect(clubPublishImageMissing({ image: '/uploads/a.jpg' }, [])).toEqual(['cover'])
  })
})