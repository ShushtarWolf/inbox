import { describe, expect, it } from 'vitest'
import { buildClubGallerySlides } from './clubGallery.ts'

describe('buildClubGallerySlides', () => {
  it('puts selected court photos first and preserves all club photos', () => {
    expect(buildClubGallerySlides({
      clubImage: '/clubs/cover.jpg',
      clubMedia: [{ url: '/clubs/extra-1.jpg' }, { url: '/clubs/extra-2.jpg' }],
      courtImage: '/courts/court-1.jpg',
      courtImagesJson: JSON.stringify(['/courts/court-1.jpg', '/courts/court-1-detail.jpg']),
    })).toEqual([
      '/courts/court-1.jpg',
      '/courts/court-1-detail.jpg',
      '/clubs/cover.jpg',
      '/clubs/extra-1.jpg',
      '/clubs/extra-2.jpg',
    ])
  })

  it('falls back to the court cover image when its gallery is empty', () => {
    expect(buildClubGallerySlides({
      courtImage: '/courts/court.jpg',
      clubImage: '/clubs/cover.jpg',
    })).toEqual(['/courts/court.jpg', '/clubs/cover.jpg'])
  })

  it('keeps club photos when the selected court has no pictures', () => {
    expect(buildClubGallerySlides({
      clubImage: '/clubs/cover.jpg',
      clubMedia: [{ url: '/clubs/extra.jpg' }],
      courtImagesJson: '[]',
    })).toEqual(['/clubs/cover.jpg', '/clubs/extra.jpg'])
  })

  it('uses a placeholder only when neither court nor club has photos', () => {
    expect(buildClubGallerySlides({})).toEqual(['/placeholders/club.svg'])
  })
})
