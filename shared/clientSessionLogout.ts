/**
 * After an API 401, only clear the client session when /api/auth/me agrees the user is gone.
 * Avoids logging club owners out on transient gateway errors or stray 401s while the cookie is valid.
 */
export async function shouldClearClientSessionAfter401(
  verifyMe: () => Promise<{ user: unknown } | null | undefined>,
): Promise<boolean> {
  try {
    const me = await verifyMe()
    return !me?.user
  } catch {
    return false
  }
}