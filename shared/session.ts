/** Persistent login cookie lifetime (sliding renewal on authenticated API traffic). */
export const INBOX_SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30

export const INBOX_SESSION_COOKIE_NAME = 'inbox-session' as const

/** h3 session header when `sessionHeader` is not disabled (matches `x-{name}-session`). */
export const INBOX_SESSION_REQUEST_HEADER = `x-${INBOX_SESSION_COOKIE_NAME}-session` as const

export const OWNER_CLUB_ID_COOKIE_NAME = 'owner_club_id' as const

export const INBOX_SESSION_COOKIE_OPTIONS = {
  path: '/' as const,
  sameSite: 'lax' as const,
  maxAge: INBOX_SESSION_MAX_AGE_SEC,
}

/** Client + server owner club selection (must match server setCookie). */
export const OWNER_CLUB_ID_COOKIE_OPTIONS = INBOX_SESSION_COOKIE_OPTIONS