import type { Prisma } from '@prisma/client'

/**
 * Clubs a coach may reserve courts at: listed, online-bookable, with at least
 * one court of the coach's sport. List-only directory rows stay out even when published.
 */
export function coachBookableClubWhere(sportId: string): Prisma.ClubWhereInput {
  return {
    status: 'ACTIVE',
    isUnlisted: false,
    courts: { some: { sportId } },
    OR: [
      { credentialsJson: null },
      { NOT: { credentialsJson: { contains: '"listOnly":true' } } },
    ],
  }
}
