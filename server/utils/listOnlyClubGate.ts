import { createError } from 'h3'
import { isListOnlyClub } from '#shared/listOnlyClub.ts'

export const CLUB_LIST_ONLY_MESSAGE = 'CLUB_LIST_ONLY'

export function assertClubAcceptsTransactions(club: {
  credentialsJson?: string | null
}) {
  if (isListOnlyClub(club)) {
    throw createError({ statusCode: 403, statusMessage: CLUB_LIST_ONLY_MESSAGE })
  }
}