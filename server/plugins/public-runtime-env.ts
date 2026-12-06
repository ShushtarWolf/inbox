import { normalizeCompetitionsPilotClubSlug } from '#shared/competition.ts'
import {
  openMatchFillCutoffMinutes,
  parseOpenMatchClubAllowlist,
} from '#shared/openMatch.ts'
import { PILOT_CLUB_ADDRESS_FA, PILOT_OWNER_NAME } from '#shared/pilotClub.ts'

/**
 * Prefer NUXT_PUBLIC_PAYMENTS_MODE / NUXT_PUBLIC_PILOT_NO_COACH on Liara.
 * Nuxt freezes server runtimeConfig — mutating it crashes the process — so this
 * plugin only applies soft sync when the object is still writable (older Nitro).
 */
export default defineNitroPlugin(() => {
  const config = useRuntimeConfig()
  const publicConfig = config.public as Record<string, unknown>

  const paymentsMode = (process.env.NUXT_PUBLIC_PAYMENTS_MODE || process.env.PAYMENTS_MODE || '')
    .trim()
    .toLowerCase()
  if (paymentsMode === 'pay_at_club' || paymentsMode === 'test' || paymentsMode === 'live') {
    try {
      publicConfig.paymentsMode = paymentsMode
    } catch {
      // Frozen runtimeConfig — set NUXT_PUBLIC_PAYMENTS_MODE instead.
    }
  }

  // Sync both directions so restart after set-pilot-no-coach can clear a baked `true`.
  // When runtimeConfig is frozen (Nitro), a redeploy with env false is still required for client HTML.
  try {
    publicConfig.pilotNoCoach =
      process.env.NUXT_PUBLIC_PILOT_NO_COACH === 'true'
      || process.env.PILOT_NO_COACH === 'true'
  } catch {
    // Frozen runtimeConfig — set NUXT_PUBLIC_PILOT_NO_COACH on Liara and redeploy.
  }

  if (process.env.NUXT_PUBLIC_OPEN_MATCH_ENABLED === 'true' || process.env.OPEN_MATCH_ENABLED === 'true') {
    try {
      publicConfig.openMatchEnabled = true
    } catch {
      // Frozen runtimeConfig — set NUXT_PUBLIC_OPEN_MATCH_ENABLED instead.
    }
  }

  if (
    process.env.NUXT_PUBLIC_OPEN_MATCH_SPLIT_ENABLED === 'true'
    || process.env.OPEN_MATCH_SPLIT_ENABLED === 'true'
  ) {
    try {
      publicConfig.openMatchSplitEnabled = true
    } catch {
      // Frozen runtimeConfig — set NUXT_PUBLIC_OPEN_MATCH_SPLIT_ENABLED instead.
    }
  }

  const openMatchAllowlist = parseOpenMatchClubAllowlist(process.env)
  if (openMatchAllowlist.length > 0) {
    try {
      publicConfig.openMatchClubAllowlist = openMatchAllowlist
    } catch {
      // Frozen runtimeConfig — set NUXT_PUBLIC_OPEN_MATCH_CLUB_ALLOWLIST instead.
    }
  }

  try {
    publicConfig.openMatchFillCutoffMinutes = openMatchFillCutoffMinutes(process.env)
  } catch {
    // Frozen runtimeConfig — set NUXT_PUBLIC_OPEN_MATCH_FILL_CUTOFF_MINUTES instead.
  }

  if (process.env.NUXT_PUBLIC_COMPETITIONS_ENABLED === 'true' || process.env.COMPETITIONS_ENABLED === 'true') {
    try {
      publicConfig.competitionsEnabled = true
    } catch {
      // Frozen runtimeConfig — set NUXT_PUBLIC_COMPETITIONS_ENABLED instead.
    }
  }

  if (process.env.NUXT_PUBLIC_PACKAGES_ENABLED === 'true' || process.env.PACKAGES_ENABLED === 'true') {
    try {
      publicConfig.packagesEnabled = true
    } catch {
      // Frozen runtimeConfig — set NUXT_PUBLIC_PACKAGES_ENABLED instead.
    }
  }

  if (process.env.NUXT_PUBLIC_OWNER_STAFF_ENABLED === 'true' || process.env.OWNER_STAFF_ENABLED === 'true') {
    try {
      publicConfig.ownerStaffEnabled = true
    } catch {
      // Frozen runtimeConfig — set NUXT_PUBLIC_OWNER_STAFF_ENABLED instead.
    }
  }

  if (
    process.env.NUXT_PUBLIC_RECURRING_RESERVE_ENABLED === 'true'
    || process.env.RECURRING_RESERVE_ENABLED === 'true'
  ) {
    try {
      publicConfig.recurringReserveEnabled = true
    } catch {
      // Frozen runtimeConfig — set NUXT_PUBLIC_RECURRING_RESERVE_ENABLED instead.
    }
  }

  if (
    process.env.NUXT_PUBLIC_ATHLETE_SEASON_ENABLED === 'true'
    || process.env.ATHLETE_SEASON_ENABLED === 'true'
  ) {
    try {
      publicConfig.athleteSeasonEnabled = true
    } catch {
      // Frozen runtimeConfig — set NUXT_PUBLIC_ATHLETE_SEASON_ENABLED instead.
    }
  }

  const competitionsPilotClubSlug = normalizeCompetitionsPilotClubSlug(
    process.env.NUXT_PUBLIC_COMPETITIONS_PILOT_CLUB_SLUG
    || process.env.COMPETITIONS_PILOT_CLUB_SLUG
    || '',
  )
  if (competitionsPilotClubSlug) {
    try {
      publicConfig.competitionsPilotClubSlug = competitionsPilotClubSlug
    } catch {
      // Frozen runtimeConfig — set NUXT_PUBLIC_COMPETITIONS_PILOT_CLUB_SLUG instead.
    }
  }

  const envAddress = (process.env.NUXT_PUBLIC_CONTACT_ADDRESS || '').trim()
  if (!envAddress && !String(publicConfig.contactAddress || '').trim()) {
    try {
      publicConfig.contactAddress = PILOT_CLUB_ADDRESS_FA
    } catch { /* frozen */ }
  }
  const envOwner = (process.env.NUXT_PUBLIC_CONTACT_OWNER_NAME || '').trim()
  if (!envOwner && !String(publicConfig.contactOwnerName || '').trim()) {
    try {
      publicConfig.contactOwnerName = PILOT_OWNER_NAME
    } catch { /* frozen */ }
  }
})
