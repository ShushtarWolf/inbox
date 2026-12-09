import { describe, expect, it } from 'vitest'
import { PUBLIC_CLUB_DIRECTORY_WHERE } from './clubDirectory.ts'

describe('PUBLIC_CLUB_DIRECTORY_WHERE', () => {
  it('requires active, listed, and published list-only clubs', () => {
    expect(PUBLIC_CLUB_DIRECTORY_WHERE).toMatchObject({
      status: 'ACTIVE',
      isUnlisted: false,
    })
    expect(PUBLIC_CLUB_DIRECTORY_WHERE.NOT).toBeDefined()
  })
})