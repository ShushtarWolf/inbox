import { describe, expect, it } from 'vitest'
import { externalCalendarMappingSlug, hasExternalMapping } from './mappings'

describe('external calendar mapping slugs', () => {
  it('resolves live provision slug club-73e479 to iust-tennis mapping', () => {
    expect(externalCalendarMappingSlug('club-73e479')).toBe('iust-tennis')
    expect(hasExternalMapping('club-73e479')).toBe(true)
  })

  it('resolves by official pilot club name when slug is unfamiliar', () => {
    expect(
      externalCalendarMappingSlug('some-new-slug', { slug: 'some-new-slug', nameFa: 'دانشگاه علم و صنعت' }),
    ).toBe('iust-tennis')
  })
})