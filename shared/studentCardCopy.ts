import {
  isOfficialPilotClub as isPilotClub,
  PILOT_CLUB_NAME_FA,
  PILOT_CLUB_SLUG,
} from './pilotClub.ts'

export { PILOT_CLUB_NAME_FA, PILOT_CLUB_SLUG }

export type StudentCardClubRef = { slug?: string | null; nameFa?: string | null }

export function isOfficialPilotClub(club?: StudentCardClubRef | null): boolean {
  if (!club) return false
  return isPilotClub(club)
}

/** FA copy for «کارت دانشجویی» (no «تصویر» prefix) — used in unit tests and SMS-adjacent UI helpers. */
export function studentCardDocumentTitleFa(club?: StudentCardClubRef | null): string {
  if (isOfficialPilotClub(club)) {
    return `کارت دانشجویی ${PILOT_CLUB_NAME_FA}`
  }
  return 'کارت دانشجویی'
}

export function studentCardImageLabelFa(club?: StudentCardClubRef | null): string {
  return `تصویر ${studentCardDocumentTitleFa(club)}`
}