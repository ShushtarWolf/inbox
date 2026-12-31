import { OWNER_CLUB_ID_COOKIE_NAME, OWNER_CLUB_ID_COOKIE_OPTIONS } from '#shared/session.ts'

export function useOwnerClubIdCookie() {
  return useCookie<string | null>(OWNER_CLUB_ID_COOKIE_NAME, OWNER_CLUB_ID_COOKIE_OPTIONS)
}