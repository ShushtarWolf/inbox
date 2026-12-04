import { describe, expect, it } from 'vitest'
import { primaryNavAriaCurrent } from './primaryNavA11y.ts'

describe('primaryNavAriaCurrent', () => {
  it('sets page only on active link destinations', () => {
    expect(primaryNavAriaCurrent(true, false)).toBe('page')
    expect(primaryNavAriaCurrent(false, false)).toBeUndefined()
    expect(primaryNavAriaCurrent(true, true)).toBeUndefined()
  })
})