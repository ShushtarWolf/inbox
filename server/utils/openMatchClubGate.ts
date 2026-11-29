import type { Prisma } from '@prisma/client'
import { createError } from 'h3'
import {
  isClubOnOpenMatchAllowlist,
  isOpenMatchClubAllowlistActive,
  isOpenMatchEnabled,
  parseOpenMatchClubAllowlist,
} from '#shared/openMatch.ts'
import { prisma } from './prisma'

export function openMatchClubAllowlist(): string[] {
  return parseOpenMatchClubAllowlist()
}

export function openMatchClubPrismaFilter(
  allowlist: string[] = openMatchClubAllowlist(),
): Prisma.ClubWhereInput | undefined {
  if (!isOpenMatchClubAllowlistActive(allowlist)) return undefined
  return {
    OR: allowlist.flatMap((entry) => ([
      { slug: entry },
      { id: entry },
    ])),
  }
}

export function assertOpenMatchClubAllowed(club: { id: string, slug: string }) {
  if (!isClubOnOpenMatchAllowlist(club, openMatchClubAllowlist())) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
}

export async function getOpenMatchAthleteGate() {
  if (!isOpenMatchEnabled()) {
    return {
      enabled: false,
      allowlistActive: false,
      allowlist: [] as string[],
      hasActiveAllowlistedClub: false,
      athleteNavVisible: false,
    }
  }

  const allowlist = openMatchClubAllowlist()
  const allowlistActive = isOpenMatchClubAllowlistActive(allowlist)
  if (!allowlistActive) {
    return {
      enabled: true,
      allowlistActive: false,
      allowlist: [] as string[],
      hasActiveAllowlistedClub: true,
      athleteNavVisible: true,
    }
  }

  const clubFilter = openMatchClubPrismaFilter(allowlist)
  const activeCount = await prisma.club.count({
    where: {
      status: 'ACTIVE',
      ...(clubFilter ?? {}),
    },
  })

  const hasActiveAllowlistedClub = activeCount > 0
  return {
    enabled: true,
    allowlistActive: true,
    allowlist,
    hasActiveAllowlistedClub,
    athleteNavVisible: hasActiveAllowlistedClub,
  }
}