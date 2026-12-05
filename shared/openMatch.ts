import { courtAudienceBlockReason, parseCourtAudience } from './courtAudience.ts'
import { parseGender } from './gender.ts'
import { clampSkillRating, isSkillCompatible } from './skillRating.ts'

export type OpenMatchGateOptions = {
  env?: NodeJS.ProcessEnv
  enabled?: boolean
}

export function isOpenMatchEnabled(options?: OpenMatchGateOptions): boolean {
  if (typeof options?.enabled === 'boolean') return options.enabled
  const env = options?.env ?? (typeof process !== 'undefined' ? process.env : undefined)
  if (!env) return false
  return (
    env.OPEN_MATCH_ENABLED === 'true'
    || env.NUXT_PUBLIC_OPEN_MATCH_ENABLED === 'true'
  )
}

/**
 * SPLIT_ONLINE create/browse UI. Default **off** for the HOST_PAYS-only pilot.
 * Requires `OPEN_MATCH_SPLIT_ENABLED` / `NUXT_PUBLIC_OPEN_MATCH_SPLIT_ENABLED=true`.
 */
export function isOpenMatchSplitEnabled(options?: OpenMatchGateOptions): boolean {
  if (typeof options?.enabled === 'boolean') return options.enabled
  const env = options?.env ?? (typeof process !== 'undefined' ? process.env : undefined)
  if (!env) return false
  return (
    env.OPEN_MATCH_SPLIT_ENABLED === 'true'
    || env.NUXT_PUBLIC_OPEN_MATCH_SPLIT_ENABLED === 'true'
  )
}

/** Comma-separated club slugs and/or ids (`OPEN_MATCH_CLUB_ALLOWLIST` / `NUXT_PUBLIC_…`). */
export function parseOpenMatchClubAllowlist(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.OPEN_MATCH_CLUB_ALLOWLIST || env.NUXT_PUBLIC_OPEN_MATCH_CLUB_ALLOWLIST || ''
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

export function isOpenMatchClubAllowlistActive(allowlist: string[]): boolean {
  return allowlist.length > 0
}

export function isClubOnOpenMatchAllowlist(
  club: { id: string, slug: string },
  allowlist: string[],
): boolean {
  if (!isOpenMatchClubAllowlistActive(allowlist)) return true
  const slug = club.slug.trim().toLowerCase()
  return allowlist.some((entry) => {
    const token = entry.trim()
    if (!token) return false
    return token === club.id || token.toLowerCase() === slug
  })
}

/** Default player cap when creating هم‌بازی for a sport slug. */
export const DEFAULT_MAX_PLAYERS_BY_SPORT_SLUG: Record<string, number> = {
  padel: 4,
  tennis: 4,
  'table-tennis': 2,
  badminton: 2,
  squash: 2,
  pickleball: 4,
}

export function defaultMaxPlayersForSportSlug(slug: string): number {
  const key = slug.trim().toLowerCase()
  return DEFAULT_MAX_PLAYERS_BY_SPORT_SLUG[key] ?? 4
}

/** Default lead time: unfilled SPLIT_ONLINE matches auto-cancel this many minutes before slot start. */
export const DEFAULT_OPEN_MATCH_FILL_CUTOFF_MINUTES = 1440

/**
 * HOST_PAYS browse/join cutoff: hide / block join this many minutes before slot start.
 * Same-day pickup is the pilot path — keep this short (not the 24h split window).
 */
export const DEFAULT_OPEN_MATCH_HOST_FILL_CUTOFF_MINUTES = 60

/** Minimum accepted env override (OPEN_MATCH_FILL_CUTOFF_MINUTES / NUXT_PUBLIC_…). */
export const MIN_OPEN_MATCH_FILL_CUTOFF_MINUTES = 60

/** Minutes before slot start when unfilled split matches auto-cancel (env override). */
export function openMatchFillCutoffMinutes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.OPEN_MATCH_FILL_CUTOFF_MINUTES || env.NUXT_PUBLIC_OPEN_MATCH_FILL_CUTOFF_MINUTES
  const n = Number(raw)
  if (Number.isFinite(n) && n >= MIN_OPEN_MATCH_FILL_CUTOFF_MINUTES) return Math.floor(n)
  return DEFAULT_OPEN_MATCH_FILL_CUTOFF_MINUTES
}

/** Cutoff minutes for a payment mode (HOST_PAYS uses the short pilot window). */
export function openMatchFillCutoffMinutesForMode(
  paymentMode: 'HOST_PAYS' | 'SPLIT_ONLINE',
  env: NodeJS.ProcessEnv = process.env,
): number {
  if (paymentMode === 'HOST_PAYS') return DEFAULT_OPEN_MATCH_HOST_FILL_CUTOFF_MINUTES
  return openMatchFillCutoffMinutes(env)
}

/** Slot local start (Asia/Tehran) minus fill-cutoff window for the payment mode. */
export function computeOpenMatchFillCutoffAt(
  slotDate: string,
  startTime: string,
  envOrMode?: NodeJS.ProcessEnv | 'HOST_PAYS' | 'SPLIT_ONLINE',
  env?: NodeJS.ProcessEnv,
): Date {
  let paymentMode: 'HOST_PAYS' | 'SPLIT_ONLINE' = 'SPLIT_ONLINE'
  let envBag: NodeJS.ProcessEnv | undefined
  if (envOrMode === 'HOST_PAYS' || envOrMode === 'SPLIT_ONLINE') {
    paymentMode = envOrMode
    envBag = env
  } else if (envOrMode) {
    // Legacy third-arg env-only calls treat cutoff as SPLIT_ONLINE (24h default).
    envBag = envOrMode
  }
  const minutes = openMatchFillCutoffMinutesForMode(paymentMode, envBag ?? process.env)
  const start = new Date(`${slotDate}T${startTime}:00+03:30`)
  return new Date(start.getTime() - minutes * 60_000)
}

export type OpenMatchFillCutoffGuardInput = {
  slotDate: string
  startTime: string
  paymentMode: 'HOST_PAYS' | 'SPLIT_ONLINE'
  now?: Date
  env?: NodeJS.ProcessEnv
}

/**
 * Blocks creation when the fill cutoff is already in the past (slot starts inside the
 * mode window — match would be hidden from browse / expire immediately).
 */
export function assertOpenMatchFillCutoffAllowsCreate(input: OpenMatchFillCutoffGuardInput): string | null {
  const fillCutoffAt = computeOpenMatchFillCutoffAt(
    input.slotDate,
    input.startTime,
    input.paymentMode,
    input.env,
  )
  const now = input.now ?? new Date()
  if (now >= fillCutoffAt) {
    return input.paymentMode === 'SPLIT_ONLINE'
      ? 'OPEN_MATCH_SLOT_TOO_CLOSE_FOR_SPLIT'
      : 'OPEN_MATCH_SLOT_TOO_CLOSE'
  }
  return null
}

/**
 * Deterministic toman split — remainder distributed to lowest indices first
 * so club settlement always sums to slotTotalPrice.
 */
export function splitSlotPriceToman(slotTotalPrice: number, playerCount: number): number[] {
  const n = Math.max(1, Math.floor(playerCount))
  const total = Math.max(0, Math.floor(slotTotalPrice))
  const base = Math.floor(total / n)
  const remainder = total - base * n
  return Array.from({ length: n }, (_, i) => base + (i < remainder ? 1 : 0))
}

export function openMatchJoinIdempotencyKey(
  openMatchId: string,
  userId: string,
  participantId: string,
  attemptSuffix?: string,
): string {
  const base = `open-match:${openMatchId}:${userId}:${participantId}`
  return attemptSuffix ? `${base}:${attemptSuffix}` : base
}

/** One club settlement payment per SPLIT match (booking-linked or booking-free). */
export function openMatchSettlementIdempotencyKey(openMatchId: string): string {
  return `open-match-settle:${openMatchId}`
}

export type OpenMatchJoinGuardInput = {
  userGender: string | null | undefined
  courtAudience: string
  userSkillRating: number | null | undefined
  minLevel: number | null | undefined
  maxLevel: number | null | undefined
  activeJoinedCount: number
  maxPlayers: number
  status: string
}

export function assertOpenMatchJoinAllowed(input: OpenMatchJoinGuardInput): string | null {
  if (!['OPEN', 'FULL'].includes(input.status)) return 'OPEN_MATCH_NOT_JOINABLE'
  if (input.activeJoinedCount >= input.maxPlayers) return 'OPEN_MATCH_FULL'
  const audience = parseCourtAudience(input.courtAudience)
  const gender = parseGender(input.userGender)
  const block = courtAudienceBlockReason(audience, gender)
  if (block) return block
  if (!isSkillCompatible(input.userSkillRating, input.minLevel, input.maxLevel)) {
    return 'OPEN_MATCH_LEVEL_MISMATCH'
  }
  return null
}

export function computeShareForParticipant(
  slotTotalPrice: number,
  maxPlayers: number,
  seatIndex: number,
): number {
  const shares = splitSlotPriceToman(slotTotalPrice, maxPlayers)
  const idx = Math.max(0, Math.min(shares.length - 1, seatIndex))
  return shares[idx]!
}

/**
 * Lowest free seat index given share amounts already held by JOINED players.
 * Matches amounts greedily so leave/rejoin still covers the fixed maxPlayers split.
 */
export function nextOpenMatchSeatIndex(
  slotTotalPrice: number,
  maxPlayers: number,
  joinedShareAmounts: number[],
): number {
  const shares = splitSlotPriceToman(slotTotalPrice, maxPlayers)
  const used = shares.map(() => false)
  for (const amt of joinedShareAmounts) {
    const amount = Math.max(0, Math.floor(Number(amt) || 0))
    const idx = shares.findIndex((s, i) => !used[i] && s === amount)
    if (idx >= 0) used[idx] = true
  }
  const free = used.findIndex((u) => !u)
  return free >= 0 ? free : Math.max(0, shares.length - 1)
}

export type OpenMatchListFilters = {
  sportId?: string
  clubId?: string
  city?: string
  paymentMode?: 'HOST_PAYS' | 'SPLIT_ONLINE'
  dateFrom?: string
  dateTo?: string
  viewerRating?: number | null
}

export function viewerLevelCompatibleWithOpenMatch(
  viewerRating: number | null | undefined,
  minLevel: number | null | undefined,
  maxLevel: number | null | undefined,
): boolean {
  if (viewerRating == null) return true
  return isSkillCompatible(clampSkillRating(viewerRating), minLevel, maxLevel)
}