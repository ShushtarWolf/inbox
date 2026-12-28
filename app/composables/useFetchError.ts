const FARSI_CHARS = /[\u0600-\u06FF]/

type HttpErrorLike = {
  statusCode?: number
  status?: number
  statusMessage?: string
  data?: { statusCode?: number; statusMessage?: string; retryAfterSec?: number }
  response?: { status?: number; _data?: { statusMessage?: string; statusCode?: number } }
}

/** Read HTTP status + server message from $fetch/ofetch errors (incl. Safari nesting). */
export function extractHttpError(error: unknown): {
  statusCode?: number
  statusMessage: string
  retryAfterSec?: number
} {
  const e = error as HttpErrorLike | null
  const statusCode = e?.statusCode ?? e?.status ?? e?.data?.statusCode ?? e?.response?.status
  const statusMessage = String(
    e?.statusMessage
    ?? e?.data?.statusMessage
    ?? e?.response?._data?.statusMessage
    ?? '',
  )
  const retryAfterSec = e?.data?.retryAfterSec
  return { statusCode, statusMessage, retryAfterSec }
}

const SLOT_CONFLICT_MESSAGES = new Set([
  'Slot not available',
  'SLOT_IN_PAST',
  'DATE_BEYOND_HORIZON',
  'HOLD_EXPIRED',
  'This session time is already booked',
])

export function isSlotConflictError(error: unknown) {
  if (error && typeof error === 'object' && 'statusCode' in error) {
    const statusCode = (error as { statusCode?: number }).statusCode
    if (statusCode === 409) return true
  }
  if (error && typeof error === 'object' && 'data' in error) {
    const data = (error as { data?: { statusMessage?: string; statusCode?: number } }).data
    if (data?.statusCode === 409) return true
    if (data?.statusMessage && SLOT_CONFLICT_MESSAGES.has(data.statusMessage)) return true
  }
  return false
}

export function fetchErrorMessage(error: unknown, fallback: string, translate?: (key: string) => string) {
  let raw = ''
  if (error && typeof error === 'object' && 'data' in error) {
    const data = (error as { data?: { statusMessage?: string } }).data
    if (data?.statusMessage) raw = data.statusMessage
  }
  if (!raw) return fallback

  const errorKeyMap: Record<string, string> = {
    BOOKING_TOO_SOON: 'booking.errors.startTimeTooSoon',
    SLOT_IN_PAST: 'booking.errors.slotInPast',
    DATE_BEYOND_HORIZON: 'booking.errors.dateBeyondHorizon',
    DATE_IN_PAST: 'owner.errors.startDateInPast',
    HOLD_EXPIRED: 'booking.errors.holdExpired',
    'Slot not available': 'booking.errors.slotNotAvailable',
    'Start time is too soon': 'booking.errors.startTimeTooSoon',
    'Coach is not available at this time': 'booking.errors.coachUnavailable',
    'This session time is already booked': 'booking.errors.sessionTaken',
    'Coach is not bookable': 'booking.errors.coachNotBookable',
    'Coach not found': 'booking.errors.coachNotFound',
    'Online checkout is disabled; pay at the club or use wallet balance': 'booking.onlinePaymentsRequired',
    ONLINE_PAYMENTS_REQUIRED: 'booking.onlinePaymentsRequired',
    GIFT_VOUCHER_INVALID: 'booking.giftVoucherInvalid',
    GIFT_VOUCHER_EXPIRED: 'booking.giftVoucherExpired',
    GIFT_VOUCHER_REVOKED: 'booking.giftVoucherRevoked',
    GIFT_VOUCHER_USED: 'booking.giftVoucherUsed',
    GIFT_VOUCHER_REQUIRED: 'booking.giftVoucherRequired',
    GIFT_VOUCHER_CODE_INVALID: 'booking.giftVoucherCodeInvalid',
    GIFT_VOUCHER_CODE_DUPLICATE: 'booking.giftVoucherDuplicate',
    ALLOW_CASH_AT_CLUB_DISABLED: 'booking.errors.allowCashAtClubDisabled',
    ATHLETE_PAY_AT_CLUB_LIMIT: 'booking.errors.payAtClubLimit',
    'Wallet top-up requires online payments mode': 'athlete.walletTopUpRequiresOnline',
    'Invalid top-up amount': 'athlete.walletTopUpInvalidAmountShort',
    'Booking not found': 'booking.errors.bookingNotFound',
    'Court not found': 'booking.errors.courtNotFound',
    'Club not found': 'booking.errors.clubNotFound',
    'Club is not ready for public booking': 'booking.errors.clubNotBookable',
    'Cancellation window has passed': 'booking.errors.cancellationWindowPassed',
    'Reschedule window has passed': 'booking.errors.rescheduleWindowPassed',
    'Target slot is not available': 'booking.errors.slotNotAvailable',
    'Target slot must belong to the same club': 'booking.errors.slotNotAvailable',
    'Insufficient wallet balance': 'booking.errors.insufficientWallet',
    PAYMENT_METHOD_LOCKED: 'owner.deskPaymentMethodLocked',
    ATHLETE_CANNOT_CONFIRM_CASH: 'owner.athleteCannotConfirmCash',
    ONLINE_PAID_MUST_CANCEL: 'owner.deskOnlinePaidLocked',
    'Online paid bookings must be cancelled to refund': 'owner.deskOnlinePaidLocked',
    PAYMENT_VERIFY_PENDING: 'owner.deskPaymentVerifyPending',
    Forbidden: 'owner.errors.permissionDenied',
    FORBIDDEN: 'owner.errors.permissionDenied',
    'Club not authorized': 'owner.errors.permissionDenied',
    CLUB_NOT_ACTIVE: 'owner.errors.clubNotActive',
    SEASON_EDIT_CONFLICT: 'owner.seasonPage.editConflict',
    SEASON_EDIT_START_IN_PAST: 'owner.seasonPage.editStartInPast',
    SEASON_EDIT_FINISH_IN_PAST: 'owner.seasonPage.editFinishInPast',
    SEASON_EDIT_FINISH_BEFORE_START: 'owner.packagesPage.dateRangeInvalid',
    RECURRING_NO_FREE_SLOTS: 'owner.seasonPage.noFreeSlots',
    'Insufficient withdrawable balance': 'athlete.withdrawInsufficient',
    'Withdraw amount below minimum': 'athlete.withdrawBelowMinGeneric',
    'Athlete wallet is closed-loop — bank withdraw is not available': 'athlete.walletClosedLoopHint',
    'Slot already started': 'booking.errors.slotAlreadyStarted',
    'Insufficient club wallet balance': 'owner.financePage.withdrawInsufficient',
    'Owner withdraw amount exceeds withdrawable balance': 'owner.financePage.withdrawAmountOverBalance',
    'SHEBA is required before withdraw': 'athlete.withdrawNeedSheba',
    'SHEBA pending admin approval': 'athlete.shebaPendingApproval',
    'Invalid SHEBA': 'athlete.shebaInvalid',
    'image must be a valid URL': 'owner.settingsPage.errors.imageInvalid',
    'nameFa is required': 'owner.settingsPage.errors.nameFaRequired',
    'nameEn is required': 'owner.settingsPage.errors.nameEnRequired',
    'addressFa is required': 'owner.settingsPage.errors.addressFaRequired',
    'addressEn is required': 'owner.settingsPage.errors.addressEnRequired',
    'city is required': 'owner.settingsPage.errors.cityRequired',
    'openHour must be before closeHour': 'owner.settingsPage.errors.openBeforeClose',
    'openHour must be a non-negative number': 'owner.settingsPage.errors.hourInvalid',
    'closeHour must be a non-negative number': 'owner.settingsPage.errors.hourInvalid',
    'cancellationWindowHours must be a non-negative number': 'owner.settingsPage.errors.hourInvalid',
    'rescheduleWindowHours must be a non-negative number': 'owner.settingsPage.errors.hourInvalid',
    'defaultSessionDurationMinutes must be positive': 'owner.settingsPage.errors.durationInvalid',
    'Invalid sport': 'owner.settingsPage.errors.sportInvalid',
    'Invalid court count': 'owner.settingsPage.errors.courtCountInvalid',
    'At least one permission is required': 'owner.settingsPage.errors.permissionRequired',
    'Invalid permission': 'owner.settingsPage.errors.permissionInvalid',
    'Withdraw amount must be positive': 'athlete.withdrawInvalidAmount',
    'Package not found': 'booking.errors.packageNotFound',
    'Package is full': 'booking.packageFull',
    PACKAGE_CONFLICT: 'owner.packagesPage.conflictsTitle',
    PACKAGE_SCHEDULE_INCOMPLETE: 'owner.packagesPage.errorIncomplete',
    PACKAGE_NO_SESSIONS: 'owner.packagesPage.errorIncomplete',
    PACKAGE_ALREADY_BOOKED: 'booking.errors.packageAlreadyBooked',
    PACKAGE_CANCELLED: 'owner.packagesPage.status.CANCELLED',
    PACKAGES_DISABLED: 'owner.packagesDisabled.title',
    'courtId required': 'owner.packagesPage.courtPlaceholder',
    'Invalid waitlist request': 'booking.errors.waitlistInvalid',
    'Waitlist is not available': 'booking.errors.waitlistUnavailable',
    'Invalid credentials': 'auth.invalidCredentials',
    'Invalid OTP': 'auth.invalidOtp',
    'Invalid input': 'auth.invalidOtp',
    'OTP expired or missing': 'auth.otpExpiredOrMissing',
    'OTP expired or already used': 'auth.otpExpiredOrMissing',
    'Too many attempts': 'auth.otpTooManyAttempts',
    'Phone not registered': 'auth.phoneNotFound',
    'Use password sign-in for this account': 'auth.usePasswordNotOtp',
    'Invalid phone': 'auth.invalidPhone',
    'Phone already registered': 'auth.phoneTaken',
    ALREADY_REGISTERED_USE_LOGIN: 'auth.alreadyRegisteredUseLogin',
    'Invalid or expired token': 'auth.resetFailed',
    'Invalid ticket body': 'contact.messageNeedBody',
    'Invalid email': 'contact.messageEmailInvalid',
    'errors.rateLimited': 'errors.rateLimited',
    'COACH_NOT_APPROVED': 'coach.book.errorNotApproved',
    COMPETITION_FULL: 'competitions.errors.full',
    COMPETITION_NOT_JOINABLE: 'competitions.errors.notJoinable',
    COMPETITION_CANCELLED: 'competitions.errors.notJoinable',
    ALREADY_REGISTERED: 'competitions.errors.alreadyRegistered',
    PAY_AT_CLUB_NOT_ALLOWED: 'competitions.errors.payAtClubNotAllowed',
    CANCELLATION_WINDOW_PASSED: 'competitions.errors.cancellationWindowPassed',
    COMPETITION_JOIN_RATE_LIMITED: 'competitions.errors.rateLimited',
    PARTNER_NOT_REGISTERED: 'competitions.errors.partnerNotRegistered',
    PARTNER_PHONE_INVALID: 'competitions.errors.partnerPhoneInvalid',
    ENTRY_FEE_TOO_HIGH: 'owner.competitionsPage.errorEntryFeeTooHigh',
    'Account disabled': 'auth.accountDisabled',
    USER_ROLE_SLOT_FULL: 'owner.inviteRoleSlotFull',
    'Coach product is disabled in pilot mode': 'auth.coachDisabledInPilot',
    COURT_GENDER_REQUIRED: 'booking.errors.courtGenderRequired',
    COURT_MEN_ONLY: 'booking.errors.courtMenOnly',
    COURT_WOMEN_ONLY: 'booking.errors.courtWomenOnly',
    OPEN_MATCH_SLOT_TOO_CLOSE_FOR_SPLIT: 'openMatch.errors.slotTooCloseForSplit',
    OPEN_MATCH_SLOT_TOO_CLOSE: 'openMatch.errors.slotTooClose',
    OPEN_MATCH_CUTOFF_PASSED: 'openMatch.errors.cutoffPassed',
    OPEN_MATCH_LEVEL_MISMATCH: 'openMatch.errors.levelMismatch',
    OPEN_MATCH_FULL: 'openMatch.errors.full',
    OPEN_MATCH_EXISTS: 'openMatch.errors.alreadyExists',
    OPEN_MATCH_NOT_JOINABLE: 'openMatch.errors.notJoinable',
    OPEN_MATCH_SPLIT_DISABLED: 'openMatch.errors.splitDisabled',
    // ONLINE_PAYMENTS_REQUIRED already mapped above → booking.onlinePaymentsRequired
    OPEN_MATCH_NOT_SPLIT: 'openMatch.errors.notSplit',
    OPEN_MATCH_NOT_READY: 'openMatch.errors.notReady',
    OPEN_MATCH_NOT_COMPLETED: 'openMatch.errors.notCompleted',
    OPEN_MATCH_NOT_CANCELLABLE: 'openMatch.errors.notCancellable',
    OPEN_MATCH_SLOT_STARTED: 'openMatch.errors.slotStarted',
    OPEN_MATCH_LEVEL_RANGE_INVALID: 'openMatch.errors.levelRangeInvalid',
    OPEN_MATCH_INVALID_OPPONENT: 'openMatch.errors.invalidOpponent',
    BOOKING_LINK_HOST_PAYS_ONLY: 'openMatch.errors.bookingLinkHostPaysOnly',
  }
  const i18nKey = errorKeyMap[raw]
  if (i18nKey && translate) return translate(i18nKey)
  // FA-only product: never surface an untranslated (English) server message.
  return FARSI_CHARS.test(raw) ? raw : fallback
}

export function useFetchError() {
  const { t } = useI18n()
  return {
    fetchErrorMessage: (error: unknown, fallback: string) => fetchErrorMessage(error, fallback, t),
  }
}
