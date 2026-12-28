<script setup lang="ts">
import type { AuthFlowRole, AuthWelcomeVariant } from '~/composables/useAuthFlow'
import { isAuthProtectedPath } from '#shared/returnTo.ts'
import { startSmsOtpAutofill } from '~/composables/useSmsOtpAutofill'
import { extractHttpError, fetchErrorMessage } from '~/composables/useFetchError'

const { t } = useI18n()
const { formatNumber } = useFormatters()
const localePath = useLocalePath()
const route = useRoute()
const { user, fetch: fetchAuth } = useAuth()
const {
  open,
  step,
  role,
  purpose,
  channel,
  returnTo,
  notice,
  summary,
  welcomeVariant,
  pendingRedirect,
  close,
} = useAuthFlow()

const name = ref('')
const nameFamily = ref('')
const phone = ref('')
const email = ref('')
const identifier = ref('')
const password = ref('')
const gender = ref<'MALE' | 'FEMALE' | ''>('')
const clubNameFa = ref('')
const addressFa = ref('')
const coachCity = ref('')
const sport = ref<'padel' | 'tennis' | 'both'>('padel')
const sessionPrice = ref('')
const experienceYears = ref<2 | 4 | 6>(4)
const credentialUrls = ref<string[]>([])
const licenseName = ref('')
const code = ref('')
const otpAutofillGen = ref(0)
const resendCooldownSec = ref(0)
let resendCooldownTimer: ReturnType<typeof setInterval> | null = null

function clearResendCooldownTimer() {
  if (resendCooldownTimer) {
    clearInterval(resendCooldownTimer)
    resendCooldownTimer = null
  }
}

function startResendCooldown(seconds: number) {
  clearResendCooldownTimer()
  resendCooldownSec.value = Math.max(0, Math.floor(seconds))
  if (resendCooldownSec.value <= 0) return
  resendCooldownTimer = setInterval(() => {
    if (resendCooldownSec.value <= 1) {
      resendCooldownSec.value = 0
      clearResendCooldownTimer()
      return
    }
    resendCooldownSec.value -= 1
  }, 1000)
}

onUnmounted(clearResendCooldownTimer)

/** Live: typed Persian/Arabic digits → Latin in the field. */
useAsciiDigits(phone)
useAsciiDigits(code, { maxLength: 6 })
useAsciiDigits(sessionPrice)
useAsciiDigits(identifier, { digitsOnly: false })
const pending = ref(false)
const error = ref('')
/** Login OTP: phone has no account — show register CTA (IB-43). */
const loginNeedsRegister = ref(false)
/** Register OTP: phone already has an account — show login CTA. */
const registerNeedsLogin = ref(false)
const debugCode = ref('')
const maskedPhone = ref('')
const selectedRole = ref<AuthFlowRole>('ATHLETE')
/** When adding a role on an existing session, keep phone on this account. */
const phoneLocked = ref(false)

const { smsMode, smsPhase, smsLive, stagingPhoneLoginEnabled } = useSmsCapability()
const {
  uploading: licenseUploading,
  error: licenseUploadError,
  showFailure: licenseShowFailure,
  accept: licenseAccept,
  askPick: licenseAskPick,
  dismissFailure: licenseDismissFailure,
  upload: uploadLicense,
} = useImageUpload({ guest: true })
const licenseInputOtpRef = ref<HTMLInputElement | null>(null)
const licenseInputPasswordRef = ref<HTMLInputElement | null>(null)
const licensePickerChannel = ref<'otp' | 'password'>('otp')
const { pilotNoCoach } = usePilotFlags()

/** Canva role picker (4.png): Athlete / Coach / Owner — Coach hidden when PILOT_NO_COACH. */
const allRoles: Array<{ id: AuthFlowRole; title: string; body: string }> = [
  { id: 'ATHLETE', title: 'register.roleAthlete', body: 'auth.roleAthleteHint' },
  { id: 'COACH', title: 'register.roleCoach', body: 'auth.roleCoachHint' },
  { id: 'CLUB_ADMIN', title: 'register.roleOwner', body: 'auth.roleOwnerHint' },
]
const roles = computed(() =>
  pilotNoCoach.value ? allRoles.filter((item) => item.id !== 'COACH') : allRoles,
)

const sportOptions = [
  { value: 'tennis' as const, labelKey: 'auth.sportTennis' },
  { value: 'padel' as const, labelKey: 'auth.sportPadel' },
  { value: 'both' as const, labelKey: 'auth.sportBoth' },
]

const coachExperienceOptions = [
  { value: 2 as const, labelKey: 'auth.coachExperienceUnder3' },
  { value: 4 as const, labelKey: 'auth.coachExperience3to5' },
  { value: 6 as const, labelKey: 'auth.coachExperienceOver5' },
]

type AuthPhotoHeader = { image: string; titleKey: string; subKey: string }

const authPhotoHeader = computed((): AuthPhotoHeader | null => {
  if (step.value === 'gate' || step.value === 'welcome' || step.value === 'role') return null
  if (step.value === 'otp') {
    return { image: '/hero/padel-court.jpg', titleKey: 'auth.photoLoginTitle', subKey: 'auth.photoLoginSub' }
  }
  if (step.value === 'login') {
    return { image: '/hero/padel-court.jpg', titleKey: 'auth.photoLoginTitle', subKey: 'auth.photoLoginSub' }
  }
  if (role.value === 'CLUB_ADMIN') {
    return { image: '/hero/padel-court.jpg', titleKey: 'auth.photoOwnerTitle', subKey: 'auth.photoOwnerSub' }
  }
  if (role.value === 'COACH') {
    return { image: '/hero/fitness-venue.jpg', titleKey: 'auth.photoCoachTitle', subKey: 'auth.photoCoachSub' }
  }
  return { image: '/hero/padel-court.jpg', titleKey: 'auth.photoLoginTitle', subKey: 'auth.photoLoginSub' }
})

const title = computed(() => {
  if (step.value === 'gate' || step.value === 'welcome') return ''
  if (step.value === 'role') return t('auth.register')
  if (step.value === 'login') {
    return channel.value === 'otp' ? t('auth.loginWithPhone') : t('auth.loginToInbox')
  }
  if (step.value === 'otp') {
    return purpose.value === 'register' && role.value === 'CLUB_ADMIN'
      ? t('auth.registerOwnerTitle')
      : purpose.value === 'register' && role.value === 'COACH'
        ? t('auth.registerCoachTitle')
        : purpose.value === 'register'
          ? t('auth.registerAthleteTitle')
          : t('auth.otpTitle')
  }
  if (role.value === 'CLUB_ADMIN') return t('auth.registerOwnerTitle')
  if (role.value === 'COACH') return t('auth.registerCoachTitle')
  return t('auth.registerAthleteTitle')
})

const authSheetTitle = computed(() => {
  if (step.value === 'welcome') return ''
  if (step.value === 'gate') return t('auth.gateWelcomeTitle')
  if (summary.value && (step.value === 'login' || step.value === 'otp' || step.value === 'register' || step.value === 'role')) {
    return t('auth.loginToContinueReserve')
  }
  if (step.value === 'login') {
    return channel.value === 'otp' ? t('auth.loginWithPhone') : t('auth.loginToInboxSheet')
  }
  return title.value
})

const authSheetSubtitle = computed(() => {
  if (step.value === 'gate') return t('auth.gateWelcomeSub')
  return ''
})

const otpHint = computed(() => {
  if (smsMode.value === 'live' && smsPhase.value === 'MULTI') {
    return t('auth.otpSentHint', { phone: maskedPhone.value })
  }
  if (smsMode.value === 'live' && smsPhase.value === 'SINGLE') {
    return t('auth.otpSingleLiveHint', { phone: maskedPhone.value })
  }
  return t('auth.otpLogModeHint', { phone: maskedPhone.value })
})

const safeReturnTo = computed(
  () => returnTo.value || (typeof route.query.returnTo === 'string' ? route.query.returnTo : ''),
)

/** Club booking login passes "club — details — ۳ دی پنجشنبه". */
const summaryParts = computed(() => {
  const text = (summary.value || '').trim()
  if (!text) return { club: '', detail: '', date: null as null | { day: string; month: string } }
  const chunks = text.split(' — ').map((part) => part.trim()).filter(Boolean)
  const tail = chunks[chunks.length - 1] || ''
  const tokens = tail.split(/\s+/)
  const date = tokens.length >= 2 && /^[۰-۹0-9]+$/.test(tokens[0] || '')
    ? { day: tokens[0]!, month: tokens[1]! }
    : null
  const weekday = date && tokens.length > 2 ? tokens.slice(2).join(' ') : ''
  const club = chunks.length > 1 ? chunks[0]! : ''
  let detail = chunks.length > 1 ? chunks.slice(1).join(' — ') : text
  if (date) {
    detail = detail.replace(new RegExp(`\\s*—\\s*${date.day}\\s+${date.month}.*$`), '')
  }
  detail = detail.replace(/^رزرو شما:\s*/, '').replace(/،\s*/g, ' · ')
  if (weekday) detail = [detail, weekday].filter(Boolean).join(' · ')
  return { club, detail, date }
})
const summaryClub = computed(() => summaryParts.value.club)
const summaryDetail = computed(() => summaryParts.value.detail)
const summaryDate = computed(() => summaryParts.value.date)
const loginPhonePlaceholder = computed(() => (summary.value ? t('auth.phonePlaceholder') : '۰۹xxxxxxxxx'))

function resetForm() {
  name.value = ''
  nameFamily.value = ''
  phone.value = ''
  email.value = ''
  identifier.value = ''
  password.value = ''
  gender.value = ''
  clubNameFa.value = ''
  addressFa.value = ''
  coachCity.value = ''
  sport.value = 'padel'
  sessionPrice.value = ''
  experienceYears.value = 4
  credentialUrls.value = []
  licenseName.value = ''
  code.value = ''
  clearResendCooldownTimer()
  resendCooldownSec.value = 0
  error.value = ''
  debugCode.value = ''
  maskedPhone.value = ''
  pending.value = false
  selectedRole.value = 'ATHLETE'
  phoneLocked.value = false
  loginNeedsRegister.value = false
  registerNeedsLogin.value = false
}

/** Prefill identity from the logged-in session so "نقش جدید" merges onto the same account. */
function prefillFromSessionIfAddingRole() {
  if (purpose.value !== 'register') return
  const session = user.value
  if (!session?.phone) return
  phone.value = session.phone
  phoneLocked.value = true
  if (session.name?.trim()) name.value = session.name.trim()
  if (session.nameFamily?.trim()) nameFamily.value = session.nameFamily.trim()
  if (session.gender === 'MALE' || session.gender === 'FEMALE') gender.value = session.gender
}

function handleClose() {
  resetForm()
  close()
}

function handleGateLogoClick() {
  if (step.value === 'welcome') {
    void dismissWelcome()
    return
  }
  handleClose()
}

async function goForgotPassword() {
  resetForm()
  close()
  await navigateTo(localePath('/forgot-password'))
}

function goGate() {
  resetForm()
  purpose.value = 'login'
  // Phone OTP is MVP primary (log mode = honest debugCode; live MULTI = real SMS).
  channel.value = 'otp'
  step.value = 'gate'
}

function goLogin() {
  resetForm()
  purpose.value = 'login'
  channel.value = 'otp'
  step.value = 'login'
}

function goLoginOtp() {
  error.value = ''
  purpose.value = 'login'
  channel.value = 'otp'
  step.value = 'login'
}

function goLoginPassword() {
  error.value = ''
  loginNeedsRegister.value = false
  purpose.value = 'login'
  channel.value = 'password'
  step.value = 'login'
}

function goRegisterFromLogin() {
  error.value = ''
  loginNeedsRegister.value = false
  purpose.value = 'register'
  role.value = 'ATHLETE'
  selectedRole.value = 'ATHLETE'
  channel.value = 'otp'
  step.value = 'register'
}

function goLoginFromRegister() {
  error.value = ''
  registerNeedsLogin.value = false
  purpose.value = 'login'
  channel.value = 'otp'
  step.value = 'login'
}

function goRole() {
  resetForm()
  purpose.value = 'register'
  channel.value = 'otp'
  selectedRole.value = 'ATHLETE'
  step.value = 'role'
}

function continueRole() {
  const next = selectedRole.value === 'COACH' && pilotNoCoach.value ? 'ATHLETE' : selectedRole.value
  selectedRole.value = next
  role.value = next
  purpose.value = 'register'
  channel.value = 'otp'
  step.value = 'register'
}

function goBack() {
  if (step.value === 'otp') {
    step.value = purpose.value === 'register' ? 'register' : 'login'
    channel.value = 'otp'
    error.value = ''
    return
  }
  if (step.value === 'register') {
    goRole()
    return
  }
  if (step.value === 'login') {
    goGate()
    return
  }
  goGate()
}

function goRegisterOtp() {
  error.value = ''
  channel.value = 'otp'
}

function goRegisterPassword() {
  // Athletes stay OTP-only; password register is owner/coach desk fallback.
  if (role.value !== 'CLUB_ADMIN' && role.value !== 'COACH') return
  error.value = ''
  channel.value = 'password'
}

function openLicensePicker(which: 'otp' | 'password') {
  if (licenseUploading.value) return
  licensePickerChannel.value = which
  licenseAskPick(() => {
    const el = which === 'password'
      ? licenseInputPasswordRef.value
      : licenseInputOtpRef.value
    el?.click()
  })
}

async function onLicenseFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  error.value = ''
  const result = await uploadLicense(file)
  if (!result?.url) {
    error.value = licenseUploadError.value || t('upload.failed')
    return
  }
  credentialUrls.value = [result.url]
  licenseName.value = file.name
}

async function showWelcome(variant: AuthWelcomeVariant, redirectTo: string) {
  welcomeVariant.value = variant
  pendingRedirect.value = redirectTo
  // Court confirm handoff: skip home welcome thrash so slots reopen in confirm sheet.
  const dest = redirectTo.startsWith('/') ? redirectTo : localePath(redirectTo)
  const isClubConfirmReturn = /\/clubs\/[^/?]+/.test(dest)
    && (dest.includes('slots=') || dest.includes('slot=') || dest.includes('time='))
  if (isClubConfirmReturn) {
    handleClose()
    await navigateTo(dest)
    return
  }
  // Sheet over home (Canva 7 / 11 / 15) — set welcome step before navigation so route watcher won't close.
  step.value = 'welcome'
  open.value = true
  await navigateTo(localePath('/'))
}

async function dismissWelcome() {
  const dest = pendingRedirect.value
  handleClose()
  if (dest && dest !== localePath('/') && dest !== '/') {
    await navigateTo(dest.startsWith('/') ? dest : localePath(dest))
  }
}

function welcomeVariantForAuth(kind: 'login' | 'register', authRole?: string): AuthWelcomeVariant {
  if (kind === 'login') return 'login'
  if (authRole === 'CLUB_ADMIN') return 'owner'
  if (authRole === 'COACH') return 'coach'
  return 'athlete'
}

function parsedSessionPrice(): number | undefined {
  const raw = sessionPrice.value.replace(/[^\d]/g, '')
  if (!raw) return undefined
  return Math.max(0, Math.round(Number(raw)))
}

/** Prefer role dashboard when API omits redirectTo (OTP / password happy path). */
function fallbackAuthRedirect(authRole?: string) {
  if (authRole === 'CLUB_ADMIN') return localePath('/owner')
  if (authRole === 'COACH' && !pilotNoCoach.value) return localePath('/coach')
  return localePath('/athlete')
}

async function loginWithPassword() {
  error.value = ''
  pending.value = true
  try {
    const data = await $fetch<{ redirectTo?: string; role?: string }>('/api/auth/login', {
      method: 'POST',
      body: {
        email: identifier.value,
        password: password.value,
        returnTo: safeReturnTo.value,
      },
    })
    await fetchAuth()
    await showWelcome(welcomeVariantForAuth('login', data.role), data.redirectTo || fallbackAuthRedirect(data.role))
  } catch (err: unknown) {
    const status = (err as { statusCode?: number })?.statusCode
    if (status === 403) error.value = t('auth.accountDisabled')
    else if (status === 401 || status === 400) error.value = t('auth.invalidCredentials')
    else error.value = t('auth.loginFailed')
  } finally {
    pending.value = false
  }
}

async function registerWithPassword() {
  error.value = ''
  if (role.value !== 'CLUB_ADMIN' && role.value !== 'COACH') {
    error.value = t('auth.passwordStaffOnly')
    channel.value = 'otp'
    return
  }
  if (!gender.value) {
    error.value = t('auth.genderRequired')
    return
  }
  if (role.value === 'CLUB_ADMIN') {
    if (!clubNameFa.value.trim() || !phone.value.trim() || password.value.length < 6) {
      error.value = t('auth.registerOwnerRequired')
      return
    }
  } else if (role.value === 'COACH') {
    if (!name.value.trim() || password.value.length < 6 || (!phone.value.trim() && !email.value.trim())) {
      error.value = t('auth.registerIdentityRequired')
      return
    }
  } else {
    return
  }

  pending.value = true
  try {
    const returnPath = safeReturnTo.value
    if (role.value === 'CLUB_ADMIN') {
      const data = await $fetch<{ redirectTo?: string }>('/api/auth/register-owner', {
        method: 'POST',
        body: {
          name: name.value.trim() || clubNameFa.value.trim(),
          nameFamily: nameFamily.value.trim() || undefined,
          phone: phone.value || undefined,
          email: email.value || undefined,
          password: password.value,
          gender: gender.value,
          clubNameFa: clubNameFa.value,
          addressFa: addressFa.value.trim() || undefined,
          city: 'تهران',
          sport: sport.value,
          credentialUrls: credentialUrls.value.length ? credentialUrls.value : undefined,
          returnTo: returnPath,
        },
      })
      await fetchAuth()
      await showWelcome('owner', data.redirectTo || localePath('/owner/pending'))
      return
    }

    if (role.value === 'COACH') {
      const coachEmail = email.value.trim() || (phone.value.trim() ? `${phone.value.trim().replace(/\D/g, '')}@coach.inbox.local` : '')
      if (!coachEmail) {
        error.value = t('auth.registerIdentityRequired')
        pending.value = false
        return
      }
      const data = await $fetch<{ redirectTo?: string }>('/api/auth/register-coach', {
        method: 'POST',
        body: {
          name: name.value.trim(),
          nameFamily: nameFamily.value.trim() || undefined,
          email: coachEmail,
          phone: phone.value || undefined,
          password: password.value,
          gender: gender.value,
          sessionPrice: parsedSessionPrice(),
          sport: sport.value,
          experienceYears: experienceYears.value,
          city: coachCity.value.trim() || undefined,
          credentialUrls: credentialUrls.value.length ? credentialUrls.value : undefined,
          returnTo: returnPath,
        },
      })
      await fetchAuth()
      await showWelcome('coach', data.redirectTo || localePath('/coach/pending'))
      return
    }
  } catch (err: unknown) {
    const status = (err as { statusCode?: number })?.statusCode
    const message = String((err as { statusMessage?: string; data?: { statusMessage?: string } })?.statusMessage
      || (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      || '')
    if (status === 404 && /coach product/i.test(message)) error.value = t('auth.coachDisabledInPilot')
    else if (status === 403 && /EXISTING_ACCOUNT_USE_OTP/i.test(message)) error.value = t('auth.existingAccountUseOtpCoach')
    else if (status === 409 && /phone/i.test(message)) error.value = t('auth.phoneTaken')
    else if (status === 409) error.value = t('auth.emailTaken')
    else if (status === 400 && /gender/i.test(message)) error.value = t('auth.genderRequired')
    else if (status === 400 && /phone/i.test(message)) error.value = t('auth.invalidPhone')
    else if (status === 400) error.value = t('auth.registerIdentityRequired')
    else if (status === 429) error.value = t('errors.rateLimited')
    else error.value = t('auth.registerFailed')
  } finally {
    pending.value = false
  }
}

/** Persian validation instead of English browser-native bubbles (forms are novalidate). */
function phoneValidationError(): string {
  const digits = phone.value.replace(/\D/g, '')
  if (!digits) return t('auth.phoneRequired')
  if (!/^(?:98|0)?9\d{9}$/.test(digits)) return t('auth.phoneInvalid')
  return ''
}

async function requestOtp() {
  error.value = ''
  loginNeedsRegister.value = false
  registerNeedsLogin.value = false
  if (!phoneLocked.value) {
    const phoneError = phoneValidationError()
    if (phoneError) {
      error.value = phoneError
      return
    }
  }
  if (purpose.value === 'register' && role.value !== 'CLUB_ADMIN' && !name.value.trim()) {
    error.value = t('auth.nameRequired')
    return
  }
  if (purpose.value === 'register' && !gender.value) {
    error.value = t('auth.genderRequired')
    return
  }
  if (purpose.value === 'register' && role.value === 'CLUB_ADMIN') {
    if (!clubNameFa.value.trim() || !phone.value.trim()) {
      error.value = t('auth.registerOwnerRequired')
      return
    }
  }
  pending.value = true
  try {
    const data = await $fetch<{
      phone: string
      resendAfterSec?: number
      debugCode?: string
      smsMode?: 'log' | 'live'
      smsPhase?: 'SINGLE' | 'MULTI'
    }>('/api/auth/otp/request', {
      method: 'POST',
      body: {
        phone: phone.value,
        purpose: purpose.value,
        role: purpose.value === 'register' ? role.value : undefined,
        name: purpose.value === 'register'
          ? (role.value === 'CLUB_ADMIN' ? (name.value.trim() || clubNameFa.value.trim()) : name.value)
          : undefined,
        nameFamily: purpose.value === 'register'
          ? nameFamily.value.trim() || undefined
          : undefined,
        gender: purpose.value === 'register' ? gender.value || undefined : undefined,
        clubNameFa: purpose.value === 'register' && role.value === 'CLUB_ADMIN' ? clubNameFa.value : undefined,
        addressFa: purpose.value === 'register' && role.value === 'CLUB_ADMIN' ? addressFa.value.trim() || undefined : undefined,
        sport: purpose.value === 'register' && (role.value === 'CLUB_ADMIN' || role.value === 'COACH')
          ? sport.value
          : undefined,
        sessionPrice: purpose.value === 'register' && role.value === 'COACH' ? parsedSessionPrice() : undefined,
        experienceYears: purpose.value === 'register' && role.value === 'COACH' ? experienceYears.value : undefined,
        city: purpose.value === 'register' && role.value === 'COACH' ? (coachCity.value.trim() || undefined) : undefined,
        credentialUrls: purpose.value === 'register'
          && (role.value === 'CLUB_ADMIN' || role.value === 'COACH')
          && credentialUrls.value.length
          ? credentialUrls.value
          : undefined,
        returnTo: safeReturnTo.value,
      },
    })

    maskedPhone.value = data.phone
    startResendCooldown(data.resendAfterSec ?? 60)
    debugCode.value = data.debugCode || ''
    // Prefill only in log/dry-run so local testing works; never imply a real SMS was sent.
    code.value = data.smsMode === 'log' ? (data.debugCode || '') : ''
    step.value = 'otp'
    otpAutofillGen.value += 1
  } catch (err: unknown) {
    const status = (err as { statusCode?: number })?.statusCode
    const message = String((err as { statusMessage?: string; data?: { statusMessage?: string } })?.statusMessage
      || (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      || '')
    if (status === 404 && /coach product/i.test(message)) {
      error.value = t('auth.coachDisabledInPilot')
    }
    else if (status === 403 && /password/i.test(message)) {
      error.value = t('auth.usePasswordNotOtp')
      channel.value = 'password'
    }
    else if (status === 404 && /PHONE_NOT_REGISTERED/i.test(message)) {
      loginNeedsRegister.value = true
      error.value = t('auth.phoneNotRegisteredLogin')
    }
    else if (status === 404) error.value = t('auth.phoneNotFound')
    else if (status === 409 && /ALREADY_REGISTERED_USE_LOGIN/i.test(message)) {
      registerNeedsLogin.value = purpose.value === 'register'
      error.value = t('auth.alreadyRegisteredUseLogin')
    }
    else if (status === 409 && purpose.value === 'register') {
      registerNeedsLogin.value = true
      error.value = t('auth.alreadyRegisteredUseLogin')
    }
    else if (status === 409) error.value = t('auth.phoneTaken')
    else if (status === 400 && /gender/i.test(message)) error.value = t('auth.genderRequired')
    else if (status === 400) error.value = t('auth.invalidPhone')
    else if (status === 429) {
      const retryAfterSec = Number((err as { data?: { retryAfterSec?: number } })?.data?.retryAfterSec)
      if (/OTP_RESEND_COOLDOWN/i.test(message) || retryAfterSec > 0) {
        startResendCooldown(retryAfterSec > 0 ? retryAfterSec : 60)
        error.value = t('auth.otpResendCooldown', {
          seconds: formatNumber(retryAfterSec > 0 ? retryAfterSec : resendCooldownSec.value),
        })
      }
      else {
        error.value = t('errors.rateLimited')
      }
    }
    else if (status === 503 || status === 500) error.value = t('auth.otpServerUnavailable')
    else if (status === 502) {
      error.value = /account-owner phone|صاحب حساب|technical|operational/i.test(message)
        ? t('auth.otpTemplateNotOperational')
        : t('auth.otpSendFailed')
    }
    else error.value = t('auth.otpSendFailed')
  } finally {
    pending.value = false
  }
}

async function stagingPhoneLogin() {
  error.value = ''
  const phoneError = phoneValidationError()
  if (phoneError) {
    error.value = phoneError
    return
  }
  pending.value = true
  try {
    const data = await $fetch<{ redirectTo?: string }>('/api/auth/staging-phone-login', {
      method: 'POST',
      body: {
        phone: phone.value,
        returnTo: safeReturnTo.value,
      },
    })
    await fetchAuth()
    handleClose()
    const target = data.redirectTo || localePath('/athlete/open-match')
    await navigateTo(target)
  } catch (err: unknown) {
    const status = (err as { statusCode?: number })?.statusCode
    if (status === 400) error.value = t('auth.invalidPhone')
    else if (status === 403) error.value = t('auth.accountDisabled')
    else if (status === 404) error.value = t('auth.stagingQuickLoginUnavailable')
    else error.value = t('auth.loginFailed')
  } finally {
    pending.value = false
  }
}

function otpVerifyErrorText(err: unknown): string {
  const { statusCode, statusMessage } = extractHttpError(err)
  if (statusCode === 403 && /password/i.test(statusMessage)) return t('auth.usePasswordNotOtp')
  if (statusCode === 403) return t('auth.accountDisabled')
  if (statusCode === 404) return t('auth.phoneNotFound')
  if (statusCode === 409 && /phone/i.test(statusMessage)) return t('auth.phoneTaken')
  if (statusCode === 429) {
    if (/Too many attempts/i.test(statusMessage)) return t('auth.otpTooManyAttempts')
    return t('errors.rateLimited')
  }
  if (statusCode === 503 || statusCode === 500) return t('auth.otpServerUnavailable')
  if (statusCode === 400 || statusCode === 502) {
    return fetchErrorMessage({ data: { statusMessage } }, t('auth.otpVerifyFailed'), t)
  }
  return t('auth.otpVerifyFailed')
}

async function verifyOtp() {
  error.value = ''
  pending.value = true
  try {
    const data = await $fetch<{ redirectTo?: string; role?: string }>('/api/auth/otp/verify', {
      method: 'POST',
      body: {
        phone: phone.value.trim() || maskedPhone.value,
        code: code.value,
        purpose: purpose.value,
        returnTo: safeReturnTo.value,
      },
    })
    await fetchAuth()
    await showWelcome(
      welcomeVariantForAuth(purpose.value, data.role || role.value),
      data.redirectTo || fallbackAuthRedirect(data.role || role.value),
    )
  } catch (err: unknown) {
    const { statusCode, statusMessage } = extractHttpError(err)
    error.value = otpVerifyErrorText(err)
    if (statusCode === 403 && /password/i.test(statusMessage)) {
      channel.value = 'password'
      step.value = 'login'
    }
  } finally {
    pending.value = false
  }
}

let stopSmsOtpAutofill = () => {}

function restartSmsOtpAutofill() {
  stopSmsOtpAutofill()
  stopSmsOtpAutofill = () => {}
  if (!open.value || step.value !== 'otp' || debugCode.value) return
  stopSmsOtpAutofill = startSmsOtpAutofill((next) => {
    if (code.value.replace(/\D/g, '').length < 6) code.value = next
  })
}

watch(open, (isOpen) => {
  if (!isOpen) {
    resetForm()
    return
  }
  selectedRole.value = role.value
  prefillFromSessionIfAddingRole()
})

watch([open, step, otpAutofillGen], restartSmsOtpAutofill)

onUnmounted(() => {
  stopSmsOtpAutofill()
})

/** Auto-flip to OTP when SMS becomes MULTI-live while auth sheet is open. */
watch(smsLive, (live) => {
  if (!open.value || !live) return
  if (step.value === 'login' || step.value === 'register' || step.value === 'gate' || step.value === 'role') {
    channel.value = 'otp'
  }
})

watch(step, (next) => {
  if (next === 'role') selectedRole.value = role.value
  if (next === 'register') prefillFromSessionIfAddingRole()
})

// Dismiss leftover session notice when user navigates to a public page (e.g. club detail).
// Do NOT close while an auth sheet is active — /login intentionally navigates away first.
watch(
  () => route.fullPath,
  (next, prev) => {
    if (!open.value || next === prev) return
    const path = (next.split('?')[0] || next).replace(/^\/en(?=\/|$)/, '') || '/'
    const onRoleDesk = /^\/(owner|coach|athlete)(\/|$)/.test(path)
    if (onRoleDesk) {
      if (step.value === 'welcome' || step.value === 'gate' || step.value === 'login') {
        handleClose()
      }
      return
    }
    if (!notice.value) return
    if (step.value === 'login' || step.value === 'register' || step.value === 'otp' || step.value === 'gate' || step.value === 'role') {
      return
    }
    if (path.endsWith('/login')) return
    if (!isAuthProtectedPath(path)) handleClose()
  },
)

/** Dev-only: `?authStep=gate|login|otp|welcome|role` for HTML-vs-live screenshots. */
onMounted(() => {
  if (!import.meta.dev) return
  const s = String(route.query.authStep || '')
  if (!s) return
  purpose.value = s === 'role' ? 'register' : 'login'
  channel.value = 'otp'
  if (s === 'otp') maskedPhone.value = '۰۹۱۲***۴۵۶۷'
  if (s === 'welcome') welcomeVariant.value = 'login'
  step.value = s as typeof step.value
  open.value = true
})
</script>

<template>
  <AppModal
    :open="open"
    :patterned="step === 'welcome'"
    :popup-redesign="step !== 'welcome'"
    :redesign-tall="step === 'register'"
    :sheet="step !== 'welcome'"
    :title="authSheetTitle"
    :subtitle="authSheetSubtitle"
    :show-back="step !== 'welcome' && step !== 'gate'"
    max-width-class="max-w-sm"
    overlay-class="z-[70]"
    @close="step === 'welcome' ? dismissWelcome() : handleClose()"
    @back="goBack"
  >
    <template v-if="step !== 'welcome' && authPhotoHeader && !summary" #photo>
      <div
        class="canva-auth-photo popup-redesign-photo"
        :style="{ backgroundImage: `url(${authPhotoHeader.image})` }"
      >
        <InboxBrandLockup on-dark height-class="h-6" />
        <div class="canva-auth-photo-copy mt-3">
          <b>{{ t(authPhotoHeader.titleKey) }}</b>
          <small>{{ t(authPhotoHeader.subKey) }}</small>
        </div>
      </div>
    </template>
    <div class="relative z-[1] min-w-0 overflow-x-hidden">
      <template v-if="step === 'welcome'">
      <div class="canva-auth-accent" />
      <div class="canva-auth-header">
        <button
          type="button"
          class="relative z-10 inline-flex min-h-11 min-w-11 items-center gap-1 text-xs font-bold text-brand-gray-600"
          style="pointer-events: auto; -webkit-tap-highlight-color: transparent;"
          @click.stop.prevent="dismissWelcome()"
        >
          <AppIcon name="close" size="sm" />
          {{ t('common.close') }}
        </button>
        <NuxtLink
          :to="localePath('/')"
          class="inline-flex"
          :aria-label="t('brand.name')"
          @click.prevent="handleGateLogoClick()"
        >
          <InboxBrandLockup height-class="h-7" />
        </NuxtLink>
      </div>
      </template>

      <div class="canva-auth-body">
        <h2 v-if="title && step === 'welcome'" class="text-center text-lg font-bold text-brand-primary">{{ title }}</h2>
        <div
          v-if="summary && step !== 'welcome'"
          class="popup-redesign-summary"
          data-testid="auth-booking-summary"
        >
          <div v-if="summaryDate" class="popup-redesign-summary-dt" aria-hidden="true">
            <b>{{ summaryDate.day }}</b>
            <small>{{ summaryDate.month }}</small>
          </div>
          <div class="popup-redesign-summary-tx">
            <b>{{ summaryClub || t('auth.bookingSummaryTitle') }}</b>
            <small>{{ summaryDetail || summary }}</small>
          </div>
        </div>
        <p
          v-if="notice && step !== 'welcome'"
          class="popup-redesign-note popup-redesign-note-y text-start"
        >
          {{ notice }}
        </p>

        <!-- Welcome / success — HTML ti-hand-stop in crimson square (not Material ligature) -->
        <div v-if="step === 'welcome'" class="canva-auth-welcome">
          <div class="canva-auth-welcome-logo" aria-hidden="true">
            <InboxBrandLockup height-class="h-10" />
          </div>
          <p class="canva-auth-welcome-title">{{ t('auth.welcomeInbox') }}</p>
          <p class="text-center text-sm text-brand-gray-600">{{ t('auth.welcomeHandSub') }}</p>
          <p v-if="welcomeVariant === 'owner'" class="mt-3 text-center text-xs text-brand-gray-600">
            {{ t('auth.welcomeOwnerReview') }}
          </p>
          <p v-else-if="welcomeVariant === 'coach'" class="mt-3 text-center text-xs text-brand-gray-600">
            {{ t('auth.welcomeCoachReview') }}
          </p>
          <button type="button" class="canva-gate-btn-primary mt-8" @click="dismissWelcome">
            {{ t('auth.welcomeCta') }}
          </button>
        </div>

        <template v-else-if="step === 'gate'">
          <div class="space-y-2">
            <button type="button" class="canva-gate-btn-primary" @click="goRole">{{ t('auth.register') }}</button>
            <button type="button" class="canva-gate-btn-secondary" @click="goLogin">{{ t('auth.login') }}</button>
          </div>
          <!-- Intentional: SMS/password only — no Google (product exclusion). -->
          <div
            v-if="stagingPhoneLoginEnabled"
            class="space-y-3 border border-emerald-400 bg-emerald-50 p-4"
            style="border-radius: var(--sz-canva-radius);"
          >
            <p class="text-start text-sm font-bold text-emerald-950">
              {{ t('auth.stagingQuickLoginTitle') }}
            </p>
            <p class="text-start text-xs font-bold text-emerald-900">
              {{ t('auth.stagingQuickLoginHint') }}
            </p>
            <AppFormField field-id="staging-gate-phone" :label="t('common.mobile')" numeric>
              <input
                id="staging-gate-phone"
                v-model="phone"
                dir="ltr"
                inputmode="tel"
                class="neo-input bg-white/95"
                :placeholder="t('auth.phonePlaceholder')"
                autocomplete="tel"
              />
            </AppFormField>
            <p v-if="error" role="alert" aria-live="assertive" class="venus-alert-error text-start">{{ error }}</p>
            <button
              type="button"
              class="canva-gate-btn-primary"
              :disabled="pending"
              @click="stagingPhoneLogin"
            >
              {{ pending ? t('common.loading') : t('auth.stagingQuickLoginButton') }}
            </button>
          </div>
        </template>

        <template v-else-if="step === 'role'">
          <p class="text-center text-sm text-brand-gray-600">{{ t('auth.roleTitle') }}</p>
          <button
            v-for="item in roles"
            :key="item.id"
            type="button"
            class="canva-role-card"
            :class="selectedRole === item.id ? 'canva-role-card-active' : ''"
            @click="selectedRole = item.id"
          >
            <span
              class="canva-role-check"
              :class="selectedRole === item.id ? 'canva-role-check-on' : ''"
              aria-hidden="true"
            />
            <div class="min-w-0 flex-1 text-start">
              <p class="font-bold text-brand-navy">{{ t(item.title) }}</p>
              <p class="mt-0.5 text-xs text-brand-gray-600">{{ t(item.body) }}</p>
            </div>
          </button>
        </template>

        <!-- Phone OTP register (Canva primary) — password is desk fallback only -->
        <form
          novalidate
          v-else-if="step === 'register' && channel === 'otp'"
          id="auth-register-otp"
          class="space-y-4"
          @submit.prevent="requestOtp"
        >
          <div class="popup-redesign-steps" aria-hidden="true"><i class="on" /><i class="on" /><i /></div>
          <!-- Single notice banner: when a caller notice is shown, demote this hint to plain text. -->
          <p
            v-if="!notice"
            class="popup-redesign-note popup-redesign-note-y text-start"
          >
            {{ t('auth.phoneLoginHintMulti') }}
          </p>
          <template v-if="role === 'CLUB_ADMIN'">
            <AppFormField field-id="auth-otp-club" :label="t('auth.clubName')">
              <input id="auth-otp-club" v-model="clubNameFa" class="neo-input bg-white/95" required />
            </AppFormField>
            <AppFormField field-id="auth-otp-gender" :label="t('common.gender')">
              <select id="auth-otp-gender" v-model="gender" class="neo-select bg-white/95" required>
                <option value="" disabled>{{ t('auth.genderPlaceholder') }}</option>
                <option value="MALE">{{ t('common.genderMale') }}</option>
                <option value="FEMALE">{{ t('common.genderFemale') }}</option>
              </select>
            </AppFormField>
            <AppFormField field-id="auth-otp-phone" :label="t('auth.ownerPhone')" numeric>
              <input
                id="auth-otp-phone"
                v-model="phone"
                dir="ltr"
                inputmode="tel"
                class="neo-input bg-white/95"
                :class="phoneLocked ? 'opacity-80' : ''"
                placeholder="۰۹xxxxxxxxx"
                autocomplete="tel"
                :readonly="phoneLocked"
                required
              />
            </AppFormField>
            <AppFormField field-id="auth-otp-address" :label="t('auth.addressRegion')">
              <input id="auth-otp-address" v-model="addressFa" class="neo-input bg-white/95" />
            </AppFormField>
            <div class="grid grid-cols-2 gap-2">
              <AppFormField field-id="auth-otp-sport" class="order-first" :label="t('auth.sport')">
                <select id="auth-otp-sport" v-model="sport" class="neo-select bg-white/95">
                  <option v-for="opt in sportOptions" :key="opt.value" :value="opt.value">
                    {{ t(opt.labelKey) }}
                  </option>
                </select>
              </AppFormField>
            </div>
            <div class="canva-auth-upload">
              <div class="min-w-0 flex-1 text-start">
                <p class="text-xs font-bold text-brand-navy">{{ t('auth.licenseUpload') }}</p>
                <p class="mt-0.5 text-[10px] text-brand-gray-500">{{ t('auth.licenseHint') }}</p>
                <p v-if="licenseName" class="mt-1 truncate text-[10px] text-brand-primary">{{ licenseName }}</p>
              </div>
              <button
                type="button"
                class="canva-auth-upload-btn"
                :disabled="licenseUploading"
                @click="openLicensePicker('otp')"
              >
                {{ licenseUploading ? t('common.loading') : t('auth.selectFile') }}
              </button>
              <input
                ref="licenseInputOtpRef"
                type="file"
                class="pointer-events-none sr-only"
                :accept="licenseAccept"
                :disabled="licenseUploading"
                @change="onLicenseFile"
              >
            </div>
          </template>
          <template v-else-if="role === 'COACH'">
            <div class="grid grid-cols-2 gap-2">
              <AppFormField field-id="auth-otp-coach-name" :label="t('common.name')">
                <input id="auth-otp-coach-name" v-model="name" class="neo-input bg-white/95" autocomplete="given-name" required />
              </AppFormField>
              <AppFormField field-id="auth-otp-coach-family" :label="t('common.family')">
                <input id="auth-otp-coach-family" v-model="nameFamily" class="neo-input bg-white/95" autocomplete="family-name" />
              </AppFormField>
            </div>
            <AppFormField field-id="auth-otp-coach-gender" :label="t('common.gender')">
              <select id="auth-otp-coach-gender" v-model="gender" class="neo-select bg-white/95" required>
                <option value="" disabled>{{ t('auth.genderPlaceholder') }}</option>
                <option value="MALE">{{ t('common.genderMale') }}</option>
                <option value="FEMALE">{{ t('common.genderFemale') }}</option>
              </select>
            </AppFormField>
            <AppFormField field-id="auth-otp-coach-phone" :label="t('common.mobile')" numeric>
              <input
                id="auth-otp-coach-phone"
                v-model="phone"
                dir="ltr"
                inputmode="tel"
                class="neo-input bg-white/95"
                :class="phoneLocked ? 'opacity-80' : ''"
                placeholder="۰۹xxxxxxxxx"
                autocomplete="tel"
                :readonly="phoneLocked"
                required
              />
            </AppFormField>
            <AppFormField field-id="auth-otp-coach-city" :label="t('admin.city')">
              <AppIranCityCombobox
                v-model="coachCity"
                input-id="auth-otp-coach-city"
                input-class="neo-select bg-white/95"
                :empty-label="t('coach.cityUnset')"
              />
            </AppFormField>
            <AppFormField field-id="auth-otp-coach-price" :label="t('auth.coachSessionPrice')" numeric>
              <input
                id="auth-otp-coach-price"
                v-model="sessionPrice"
                dir="ltr"
                inputmode="numeric"
                class="neo-input bg-white/95"
                :placeholder="t('auth.coachSessionPrice')"
              />
            </AppFormField>
            <div class="grid grid-cols-2 gap-2">
              <AppFormField field-id="auth-otp-coach-exp" :label="t('auth.coachExperience')">
                <select id="auth-otp-coach-exp" v-model.number="experienceYears" class="neo-select bg-white/95">
                  <option v-for="opt in coachExperienceOptions" :key="opt.value" :value="opt.value">
                    {{ t(opt.labelKey) }}
                  </option>
                </select>
              </AppFormField>
              <AppFormField field-id="auth-otp-coach-sport" :label="t('auth.sport')">
                <select id="auth-otp-coach-sport" v-model="sport" class="neo-select bg-white/95">
                  <option v-for="opt in sportOptions" :key="opt.value" :value="opt.value">
                    {{ t(opt.labelKey) }}
                  </option>
                </select>
              </AppFormField>
            </div>
            <div class="canva-auth-upload">
              <div class="min-w-0 flex-1 text-start">
                <p class="text-xs font-bold text-brand-navy">{{ t('auth.coachCertUpload') }}</p>
                <p class="mt-0.5 text-[10px] text-brand-gray-500">{{ t('auth.coachCertHint') }}</p>
                <p v-if="licenseName" class="mt-1 truncate text-[10px] text-brand-primary">{{ licenseName }}</p>
              </div>
              <button
                type="button"
                class="canva-auth-upload-btn"
                :disabled="licenseUploading"
                @click="openLicensePicker('otp')"
              >
                {{ licenseUploading ? t('common.loading') : t('auth.selectFile') }}
              </button>
              <input
                ref="licenseInputOtpRef"
                type="file"
                class="pointer-events-none sr-only"
                :accept="licenseAccept"
                :disabled="licenseUploading"
                @change="onLicenseFile"
              >
            </div>
          </template>
          <template v-else>
            <div class="grid grid-cols-2 gap-2">
              <AppFormField field-id="auth-otp-name" :label="t('common.name')">
                <input id="auth-otp-name" v-model="name" class="neo-input bg-white/95" autocomplete="given-name" required />
              </AppFormField>
              <AppFormField field-id="auth-otp-family" :label="t('common.family')">
                <input id="auth-otp-family" v-model="nameFamily" class="neo-input bg-white/95" autocomplete="family-name" />
              </AppFormField>
            </div>
            <AppFormField field-id="auth-otp-gender" :label="t('common.gender')">
              <select id="auth-otp-gender" v-model="gender" class="neo-select bg-white/95" required>
                <option value="" disabled>{{ t('auth.genderPlaceholder') }}</option>
                <option value="MALE">{{ t('common.genderMale') }}</option>
                <option value="FEMALE">{{ t('common.genderFemale') }}</option>
              </select>
            </AppFormField>
            <AppFormField field-id="auth-otp-phone" :label="t('common.mobile')" numeric>
              <input
                id="auth-otp-phone"
                v-model="phone"
                dir="ltr"
                inputmode="tel"
                class="neo-input bg-white/95"
                :class="phoneLocked ? 'opacity-80' : ''"
                placeholder="۰۹xxxxxxxxx"
                autocomplete="tel"
                :readonly="phoneLocked"
                required
              />
            </AppFormField>
          </template>
          <p v-if="error" role="alert" aria-live="assertive" class="venus-alert-error text-start">{{ error }}</p>
          <button
            v-if="registerNeedsLogin"
            type="button"
            class="canva-gate-btn-primary"
            @click="goLoginFromRegister"
          >
            {{ t('auth.goToLoginWithPhone') }}
          </button>
          <button type="submit" class="canva-gate-btn-primary" :disabled="pending || licenseUploading">
            {{ pending ? t('common.loading') : t('auth.continueConfirm') }}
          </button>
          <button
            v-if="role === 'CLUB_ADMIN' || role === 'COACH'"
            type="button"
            class="block w-full text-center text-xs font-bold text-brand-gray-600 underline"
            @click="goRegisterPassword"
          >
            {{ t('auth.registerWithPassword') }}
          </button>
        </form>

        <!-- Password register (owner/coach desk fallback — athletes OTP-only) -->
        <form
          v-else-if="step === 'register' && channel === 'password' && (role === 'CLUB_ADMIN' || role === 'COACH')"
          class="space-y-4"
          @submit.prevent="registerWithPassword"
        >
          <p
            class="border border-brand-gray-200 bg-white/80 px-3 py-2 text-start text-xs text-brand-gray-600"
            style="border-radius: var(--sz-canva-radius);"
          >
            {{ t('auth.registerPasswordHint') }}
          </p>

          <template v-if="role === 'CLUB_ADMIN'">
            <AppFormField field-id="auth-club" :label="t('auth.clubName')">
              <input
                id="auth-club"
                v-model="clubNameFa"
                class="neo-input bg-white/95"
                :placeholder="t('auth.clubName')"
                required
              />
            </AppFormField>
            <AppFormField field-id="auth-gender" :label="t('common.gender')">
              <select id="auth-gender" v-model="gender" class="neo-select bg-white/95" required>
                <option value="" disabled>{{ t('auth.genderPlaceholder') }}</option>
                <option value="MALE">{{ t('common.genderMale') }}</option>
                <option value="FEMALE">{{ t('common.genderFemale') }}</option>
              </select>
            </AppFormField>
            <AppFormField field-id="auth-phone" :label="t('auth.ownerPhone')" numeric>
              <input
                id="auth-phone"
                v-model="phone"
                dir="ltr"
                inputmode="tel"
                class="neo-input bg-white/95"
                :class="phoneLocked ? 'opacity-80' : ''"
                :placeholder="t('auth.ownerPhone')"
                autocomplete="tel"
                :readonly="phoneLocked"
                required
              />
            </AppFormField>
            <AppFormField field-id="auth-address" :label="t('auth.addressRegion')">
              <input
                id="auth-address"
                v-model="addressFa"
                class="neo-input bg-white/95"
                :placeholder="t('auth.addressRegion')"
              />
            </AppFormField>
            <div class="grid grid-cols-2 gap-2">
              <AppFormField field-id="auth-sport" :label="t('auth.sport')">
                <select id="auth-sport" v-model="sport" class="neo-select bg-white/95">
                  <option v-for="opt in sportOptions" :key="opt.value" :value="opt.value">
                    {{ t(opt.labelKey) }}
                  </option>
                </select>
              </AppFormField>
            </div>
            <div class="canva-auth-upload">
              <div class="min-w-0 flex-1 text-start">
                <p class="text-xs font-bold text-brand-navy">{{ t('auth.licenseUpload') }}</p>
                <p class="mt-0.5 text-[10px] text-brand-gray-500">{{ t('auth.licenseHint') }}</p>
                <p v-if="licenseName" class="mt-1 truncate text-[10px] text-brand-primary">{{ licenseName }}</p>
              </div>
              <button
                type="button"
                class="canva-auth-upload-btn"
                :disabled="licenseUploading"
                @click="openLicensePicker('password')"
              >
                {{ licenseUploading ? t('common.loading') : t('auth.selectFile') }}
              </button>
              <input
                ref="licenseInputPasswordRef"
                type="file"
                class="pointer-events-none sr-only"
                :accept="licenseAccept"
                :disabled="licenseUploading"
                @change="onLicenseFile"
              >
            </div>
            <AppFormField field-id="auth-password" :label="t('auth.password')">
              <input
                id="auth-password"
                v-model="password"
                type="password"
                class="neo-input bg-white/95"
                autocomplete="new-password"
                required
                minlength="6"
              />
            </AppFormField>
          </template>

          <template v-else-if="role === 'COACH'">
            <div class="grid grid-cols-2 gap-2">
              <AppFormField field-id="auth-coach-name" :label="t('common.name')">
                <SmoothCaretInput
                  id="auth-coach-name"
                  v-model="name"
                  autocomplete="given-name"
                  required
                />
              </AppFormField>
              <AppFormField field-id="auth-coach-family" :label="t('common.family')">
                <SmoothCaretInput
                  id="auth-coach-family"
                  v-model="nameFamily"
                  autocomplete="family-name"
                />
              </AppFormField>
            </div>
            <AppFormField field-id="auth-coach-gender" :label="t('common.gender')">
              <select id="auth-coach-gender" v-model="gender" class="neo-select bg-white/95" required>
                <option value="" disabled>{{ t('auth.genderPlaceholder') }}</option>
                <option value="MALE">{{ t('common.genderMale') }}</option>
                <option value="FEMALE">{{ t('common.genderFemale') }}</option>
              </select>
            </AppFormField>
            <AppFormField field-id="auth-coach-phone" :label="t('common.mobile')" numeric>
              <input
                id="auth-coach-phone"
                v-model="phone"
                dir="ltr"
                inputmode="tel"
                class="neo-input bg-white/95"
                :class="phoneLocked ? 'opacity-80' : ''"
                :placeholder="t('common.mobile')"
                autocomplete="tel"
                :readonly="phoneLocked"
              />
            </AppFormField>
            <AppFormField field-id="auth-coach-city" :label="t('admin.city')">
              <AppIranCityCombobox
                v-model="coachCity"
                input-id="auth-coach-city"
                input-class="neo-select bg-white/95"
                :empty-label="t('coach.cityUnset')"
              />
            </AppFormField>
            <AppFormField field-id="auth-coach-price" :label="t('auth.coachSessionPrice')" numeric>
              <input
                id="auth-coach-price"
                v-model="sessionPrice"
                dir="ltr"
                inputmode="numeric"
                class="neo-input bg-white/95"
                :placeholder="t('auth.coachSessionPrice')"
              />
            </AppFormField>
            <div class="grid grid-cols-2 gap-2">
              <AppFormField field-id="auth-coach-exp" :label="t('auth.coachExperience')">
                <select id="auth-coach-exp" v-model.number="experienceYears" class="neo-select bg-white/95">
                  <option v-for="opt in coachExperienceOptions" :key="opt.value" :value="opt.value">
                    {{ t(opt.labelKey) }}
                  </option>
                </select>
              </AppFormField>
              <AppFormField field-id="auth-coach-sport" :label="t('auth.sport')">
                <select id="auth-coach-sport" v-model="sport" class="neo-select bg-white/95">
                  <option v-for="opt in sportOptions" :key="opt.value" :value="opt.value">
                    {{ t(opt.labelKey) }}
                  </option>
                </select>
              </AppFormField>
            </div>
            <div class="canva-auth-upload">
              <div class="min-w-0 flex-1 text-start">
                <p class="text-xs font-bold text-brand-navy">{{ t('auth.coachCertUpload') }}</p>
                <p class="mt-0.5 text-[10px] text-brand-gray-500">{{ t('auth.coachCertHint') }}</p>
                <p v-if="licenseName" class="mt-1 truncate text-[10px] text-brand-primary">{{ licenseName }}</p>
              </div>
              <button
                type="button"
                class="canva-auth-upload-btn"
                :disabled="licenseUploading"
                @click="openLicensePicker('password')"
              >
                {{ licenseUploading ? t('common.loading') : t('auth.selectFile') }}
              </button>
              <input
                ref="licenseInputPasswordRef"
                type="file"
                class="pointer-events-none sr-only"
                :accept="licenseAccept"
                :disabled="licenseUploading"
                @change="onLicenseFile"
              >
            </div>
            <AppFormField field-id="auth-coach-email" :label="t('auth.emailOptional')">
              <input
                id="auth-coach-email"
                v-model="email"
                dir="ltr"
                type="email"
                class="neo-input bg-white/95"
                autocomplete="email"
              />
            </AppFormField>
            <AppFormField field-id="auth-coach-password" :label="t('auth.password')">
              <SmoothCaretInput
                id="auth-coach-password"
                v-model="password"
                type="password"
                autocomplete="new-password"
                required
                minlength="6"
              />
            </AppFormField>
          </template>

          <p v-if="error" role="alert" aria-live="assertive" class="venus-alert-error text-start">{{ error }}</p>
          <button type="submit" class="canva-gate-btn-primary" :disabled="pending || licenseUploading">
            {{ pending ? t('common.loading') : t('auth.continueConfirm') }}
          </button>
          <button
            type="button"
            class="block w-full text-center text-xs font-bold text-brand-primary underline"
            @click="goRegisterOtp"
          >
            {{ t('auth.registerWithPhone') }}
          </button>
        </form>

        <!-- Password login -->
        <form
          v-else-if="step === 'login' && channel === 'password'"
          id="auth-login-password"
          class="space-y-4"
          @submit.prevent="loginWithPassword"
        >
          <p class="popup-redesign-note popup-redesign-note-y text-start">{{ t('auth.emailOrPhonePasswordHint') }}</p>
          <AppFormField field-id="login-identifier" :label="t('auth.emailOrPhone')">
            <SmoothCaretInput
              id="login-identifier"
              v-model="identifier"
              dir="ltr"
              autocomplete="username"
              :placeholder="t('auth.emailOrPhone')"
              required
            />
          </AppFormField>
          <AppFormField field-id="login-password" :label="t('auth.password')">
            <SmoothCaretInput
              id="login-password"
              v-model="password"
              type="password"
              autocomplete="current-password"
              :placeholder="t('auth.passwordPlaceholder')"
              required
            />
          </AppFormField>
          <p v-if="error" role="alert" aria-live="assertive" class="venus-alert-error text-start">{{ error }}</p>
          <button type="submit" class="canva-gate-btn-primary" :disabled="pending">
            {{ pending ? t('common.loading') : t('auth.continueConfirm') }}
          </button>
          <div class="flex items-center justify-between gap-3">
            <button
              type="button"
              class="popup-redesign-btn-link !w-auto"
              @click="goForgotPassword"
            >
              {{ t('auth.forgotPassword') }}
            </button>
            <button
              type="button"
              class="popup-redesign-btn-link !w-auto"
              @click="goLoginOtp"
            >
              {{ t('auth.loginWithPhone') }}
            </button>
          </div>
        </form>

        <!-- OTP login request -->
        <form
          novalidate
          v-else-if="step === 'login' && channel === 'otp'"
          id="auth-login-otp"
          class="space-y-4"
          @submit.prevent="requestOtp"
        >
          <!-- Single notice banner: when a caller notice is shown, demote this hint to plain text. -->
          <p
            v-if="!notice"
            class="popup-redesign-note popup-redesign-note-y text-start"
          >
            {{ t('auth.phoneLoginHintMulti') }}
          </p>
          <div
            v-if="stagingPhoneLoginEnabled"
            class="space-y-3 border border-emerald-400 bg-emerald-50 p-4"
            style="border-radius: var(--sz-canva-radius);"
          >
            <p class="text-start text-sm font-bold text-emerald-950">
              {{ t('auth.stagingQuickLoginTitle') }}
            </p>
            <p class="text-start text-xs font-bold text-emerald-900">
              {{ t('auth.stagingQuickLoginHint') }}
            </p>
            <button
              type="button"
              class="canva-gate-btn-primary"
              :disabled="pending"
              @click="stagingPhoneLogin"
            >
              {{ pending ? t('common.loading') : t('auth.stagingQuickLoginButton') }}
            </button>
          </div>
          <AppFormField field-id="login-phone" :label="t('common.mobile')" numeric>
            <input
              id="login-phone"
              v-model="phone"
              dir="ltr"
              inputmode="tel"
              class="neo-input bg-white/95"
              :placeholder="loginPhonePlaceholder"
              autocomplete="tel"
              required
            />
          </AppFormField>
          <p v-if="error" role="alert" aria-live="assertive" class="venus-alert-error text-start">{{ error }}</p>
          <button
            v-if="loginNeedsRegister"
            type="button"
            class="canva-gate-btn-primary"
            @click="goRegisterFromLogin"
          >
            {{ t('auth.goToRegisterWithPhone') }}
          </button>
          <button type="submit" class="canva-gate-btn-primary" :disabled="pending">
            {{ pending ? t('common.loading') : t('auth.continueConfirm') }}
          </button>
          <button
            type="button"
            class="block w-full text-center text-xs font-bold text-brand-gray-600 underline"
            @click="goLoginPassword"
          >
            {{ t('auth.loginWithPassword') }}
          </button>
        </form>

        <form v-else-if="step === 'otp'" id="auth-otp" novalidate class="space-y-4" @submit.prevent="verifyOtp">
          <p class="popup-redesign-note popup-redesign-note-r text-start">
            {{ otpHint }}
          </p>
          <div class="relative">
            <div class="popup-redesign-otp" aria-hidden="true">
              <span
                v-for="idx in 6"
                :key="idx"
                :class="{ 'is-focus': code.length === idx - 1 }"
              >{{ code[idx - 1] ? formatNumber(code[idx - 1]) : '' }}</span>
            </div>
            <input
              id="login-otp"
              v-model="code"
              name="one-time-code"
              type="text"
              dir="ltr"
              inputmode="numeric"
              pattern="[0-9]{6}"
              maxlength="6"
              enterkeyhint="done"
              class="absolute inset-0 z-[1] h-full w-full cursor-text opacity-0"
              style="font-size: 16px;"
              :aria-label="t('auth.otpCode')"
              autocomplete="one-time-code"
            >
          </div>
          <p
            v-if="debugCode"
            class="bg-brand-primary-soft px-3 py-2 text-center text-xs font-bold text-brand-primary"
            style="border-radius: var(--sz-canva-radius);"
          >
            {{ t('auth.debugOtpHint', { code: debugCode }) }}
            <span class="mt-1 block font-medium text-brand-navy/80">{{ t('auth.debugOtpDevOnly') }}</span>
          </p>
          <p v-if="error" role="alert" aria-live="assertive" class="venus-alert-error text-start">{{ error }}</p>
          <button type="submit" class="canva-gate-btn-primary" :disabled="pending">
            {{ pending ? t('common.loading') : t('auth.continueConfirm') }}
          </button>
          <div class="popup-redesign-otp-row">
            <button
              type="button"
              class="popup-redesign-btn-link !w-auto"
              :disabled="pending || resendCooldownSec > 0"
              @click="requestOtp"
            >
              {{
                resendCooldownSec > 0
                  ? t('auth.otpResendWait', { seconds: formatNumber(resendCooldownSec) })
                  : t('auth.resendOtp')
              }}
            </button>
            <button
              type="button"
              class="popup-redesign-btn-link !w-auto"
              @click="goBack"
            >
              {{ t('auth.otpEditPhone') }}
            </button>
          </div>
        </form>
      </div>
    </div>
    <template v-if="step !== 'welcome' && step !== 'gate'" #footer>
      <button v-if="step === 'role'" type="button" class="canva-gate-btn-primary" @click="continueRole">
        {{ t('auth.continue') }}
      </button>
      <template v-else-if="step === 'login' && channel === 'otp'">
        <button type="submit" form="auth-login-otp" class="canva-gate-btn-primary" :disabled="pending">
          {{ pending ? t('common.loading') : t('auth.continueConfirm') }}
        </button>
      </template>
      <template v-else-if="step === 'login' && channel === 'password'">
        <button type="submit" form="auth-login-password" class="canva-gate-btn-primary" :disabled="pending">
          {{ pending ? t('common.loading') : t('auth.continueConfirm') }}
        </button>
        <button type="button" class="canva-gate-btn-secondary" @click="goRole">{{ t('auth.register') }}</button>
      </template>
      <template v-else-if="step === 'otp'">
        <button type="submit" form="auth-otp" class="canva-gate-btn-primary" :disabled="pending">
          {{ pending ? t('common.loading') : t('auth.continueConfirm') }}
        </button>
        <button
          v-if="purpose === 'login'"
          type="button"
          class="popup-redesign-btn-link"
          @click="goLoginPassword"
        >
          {{ t('auth.loginWithPassword') }}
        </button>
      </template>
      <button
        v-else-if="step === 'register'"
        type="submit"
        :form="channel === 'otp' ? 'auth-register-otp' : undefined"
        class="canva-gate-btn-primary"
        :disabled="pending || licenseUploading"
        @click="channel === 'password' ? registerWithPassword() : undefined"
      >
        {{ pending ? t('common.loading') : t('auth.continueConfirm') }}
      </button>
    </template>
  </AppModal>
  <AppUploadSheets
    :failure-open="licenseShowFailure"
    :failure-message="licenseUploadError"
    overlay-class="z-[80]"
    @close-failure="licenseDismissFailure"
  />
</template>
