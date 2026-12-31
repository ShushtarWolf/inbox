/** Persistent login cookie lifetime (sliding renewal on authenticated API traffic). */
export const INBOX_SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30

export const INBOX_SESSION_COOKIE_OPTIONS = {
  sameSite: 'lax' as const,
  maxAge: INBOX_SESSION_MAX_AGE_SEC,
}