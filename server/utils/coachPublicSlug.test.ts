import { describe, expect, it } from 'vitest'
import {
  assignPublicCoachSlugs,
  coachSlugFromNameEn,
  resolveCoachIdFromPublicSegment,
} from './coachPublicSlug'

describe('coachPublicSlug', () => {
  it('treats Persian-only nameEn as non-slug (IB-92)', () => {
    expect(coachSlugFromNameEn('الهه صالحی')).toBeNull()
    expect(coachSlugFromNameEn('الهه ربیعی')).toBeNull()
    expect(coachSlugFromNameEn('!!!')).toBeNull()
  })

  it('keeps unique Latin slugs', () => {
    expect(coachSlugFromNameEn('Behnaz Taabodi')).toBe('behnaz-taabodi')
  })

  it('never assigns the same public segment to two coaches', () => {
    const coaches = [
      { id: 'a', nameEn: 'الهه صالحی' },
      { id: 'b', nameEn: 'الهه ربیعی' },
      { id: 'c', nameEn: 'Behnaz Taabodi' },
    ]
    const map = assignPublicCoachSlugs(coaches)
    const segments = coaches.map((c) => map.get(c.id)!)
    expect(new Set(segments).size).toBe(segments.length)
    expect(map.get('a')).toBe('a')
    expect(map.get('b')).toBe('b')
    expect(map.get('c')).toBe('behnaz-taabodi')
  })

  it('falls back to id when two coaches share the same Latin slug', () => {
    const coaches = [
      { id: 'coach-1', nameEn: 'Sara Mohammadi' },
      { id: 'coach-2', nameEn: 'Sara Mohammadi' },
    ]
    const map = assignPublicCoachSlugs(coaches)
    expect(map.get('coach-1')).toBe('coach-1')
    expect(map.get('coach-2')).toBe('coach-2')
  })

  it('resolves segment by id or unique slug only', () => {
    const coaches = [
      { id: 'a', nameEn: 'الهه صالحی' },
      { id: 'b', nameEn: 'Behnaz Taabodi' },
    ]
    expect(resolveCoachIdFromPublicSegment('a', coaches)).toBe('a')
    expect(resolveCoachIdFromPublicSegment('behnaz-taabodi', coaches)).toBe('b')
    expect(resolveCoachIdFromPublicSegment('club', coaches)).toBeNull()
  })
})