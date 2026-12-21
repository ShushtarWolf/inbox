import { describe, expect, it } from 'vitest'
import { chunkMyMemoryText, myMemoryLang, readMyMemoryTranslation } from './newsMyMemory.ts'

describe('newsMyMemory', () => {
  it('maps source languages to MyMemory codes', () => {
    expect(myMemoryLang('es')).toBe('es')
    expect(myMemoryLang('FR')).toBe('fr')
    expect(myMemoryLang('en')).toBe('en')
  })

  it('keeps each chunk within the MyMemory byte limit', () => {
    const chunks = chunkMyMemoryText('Sinner reaches the Miami final after a straight sets win '.repeat(20))
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every((chunk) => new TextEncoder().encode(chunk).length <= 450)).toBe(true)
  })

  it('reads a Persian translation and rejects a quota warning', () => {
    expect(readMyMemoryTranslation({
      responseStatus: 200,
      responseData: { translatedText: 'سینر به فینال میامی رسید' },
    })).toBe('سینر به فینال میامی رسید')

    expect(readMyMemoryTranslation({
      responseStatus: 429,
      responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.' },
    })).toBeNull()
  })
})
