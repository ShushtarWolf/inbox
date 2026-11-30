import { parseImagesJson } from './courtFacilities.ts'

export type ClubGalleryInput = {
  clubImage?: string | null
  clubMedia?: Array<{ url?: string | null }> | null
  courtImage?: string | null
  courtImagesJson?: string | null
}

/** Show selected-court photos first, followed by the club-wide gallery without duplicates. */
export function buildClubGallerySlides(input: ClubGalleryInput): string[] {
  const courtImages = parseImagesJson(input.courtImagesJson, input.courtImage)
  const clubImages = [input.clubImage, ...(input.clubMedia || []).map((item) => item.url)]
    .filter((url): url is string => Boolean(url?.trim()))
  const slides = [...new Set([...courtImages, ...clubImages])]
  return slides.length ? slides : ['/placeholders/club.svg']
}
