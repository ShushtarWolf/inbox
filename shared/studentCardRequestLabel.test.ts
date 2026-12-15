import { describe, expect, it } from 'vitest'
import { studentCardRequestTitleFa } from './studentCardRequestLabel'

describe('studentCardRequestTitleFa', () => {
  it('appends club name when present', () => {
    expect(studentCardRequestTitleFa('دانشگاه علم و صنعت')).toBe(
      'درخواست کارت دانشجویی دانشگاه علم و صنعت',
    )
  })

  it('omits club suffix when name is blank', () => {
    expect(studentCardRequestTitleFa('  ')).toBe('درخواست کارت دانشجویی')
    expect(studentCardRequestTitleFa(null)).toBe('درخواست کارت دانشجویی')
  })
})