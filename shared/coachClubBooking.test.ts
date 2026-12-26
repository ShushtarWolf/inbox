import { describe, expect, it } from 'vitest'
import { coachBookableClubWhere } from './coachClubBooking.ts'

describe('coachBookableClubWhere', () => {
  it('requires a listed active club with a court of the coach sport and excludes list-only rows', () => {
    expect(coachBookableClubWhere('sport-tennis')).toEqual({
      status: 'ACTIVE',
      isUnlisted: false,
      courts: { some: { sportId: 'sport-tennis' } },
      OR: [
        { credentialsJson: null },
        { NOT: { credentialsJson: { contains: '"listOnly":true' } } },
      ],
    })
  })
})
