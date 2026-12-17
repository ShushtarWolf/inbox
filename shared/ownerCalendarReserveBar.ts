/** Side-bar kind for reserved owner-calendar cells (not FREE / BLOCKED / PENDING). */
export type OwnerCalendarReserveBar =
  | 'recurring'
  | 'coach'
  | 'club'
  | 'unpaid'
  | 'ipg'
  | 'cash'

/**
 * Precedence: season → coach → desk/club → unpaid → IPG → cash (Inbox crimson).
 * Desk / owner-made reserves use Booking.source === 'CLUB'.
 * Athlete online gateway uses PLATFORM + IPG (paid) → 'ipg'.
 */
export function ownerCalendarReserveBarKind(opts: {
  source?: string | null
  coachId?: string | null
  recurring?: boolean
  unpaid?: boolean
  ipg?: boolean
  pilotNoCoach?: boolean
}): OwnerCalendarReserveBar {
  if (opts.recurring) return 'recurring'
  if (!opts.pilotNoCoach && opts.coachId) return 'coach'
  if (opts.source === 'CLUB') return 'club'
  if (opts.unpaid) return 'unpaid'
  if (opts.ipg) return 'ipg'
  return 'cash'
}
