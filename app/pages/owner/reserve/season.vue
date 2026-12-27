<script setup lang="ts">
import { IRAN_WEEKDAY_ORDER, isEndAfterStart, weekdayNameFromDate } from '#shared/recurringSessions.ts'
import { buildHourlyOptions } from '#shared/courtFacilities.ts'
import { jalaliMonthEndIso } from '#shared/jalali.ts'
import { expandSeasonRules, type SeasonSessionRule } from '#shared/seasonSessions.ts'
import { normalizeGuestNamePair } from '#shared/guestName.ts'
import { normalizeIranPhone } from '#shared/phone.ts'
import { whatsappHrefForIranMobile } from '#shared/payPin.ts'
import { addDaysToIsoDate } from '#shared/localDate.ts'
import { parseDeskPercent } from '#shared/deskCharge.ts'
import { resolveCourtOnlyDeskCharge } from '#shared/courtOnlyDiscount.ts'
import { computeListedSlotPrice } from '#shared/courtPricing.ts'
import { resolveLinkedGuestDisplayName } from '#shared/guestName.ts'
import type { GuestSearchHit } from '#shared/guestSearch.ts'
import { groupSeasonRulesForUi } from '#shared/seasonFormHydrate.ts'
import { parseSeasonReserveRulesFromQuery } from '#shared/ownerSeasonReserveQuery.ts'
import { seasonEditLocksStart } from '#shared/rangePick.ts'
import { seasonUnitKey } from '#shared/seasonEditDiff.ts'
import {
  expandSeasonUnitRanges,
  seasonEditAddedKeySet,
  seasonEditStep3NeedsPayment,
  seasonEditStep3SaveOnly,
} from '#shared/seasonEditPreview.ts'

definePageMeta({ layout: 'dashboard-owner', middleware: ['auth', 'role'], role: 'CLUB_ADMIN', ssr: false })

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { formatDate, formatCurrency, formatNumber, formatTimeLabel, formatFaDigits, formatPhone, formatDayNumber, formatMonth } = useFormatters()
const { today } = useLocalDate()
const { fetchErrorMessage } = useFetchError()
const { user } = useAuth()
const selectedClubId = useCookie<string | null>('owner_club_id', { sameSite: 'lax' })
const { recurringReserveEnabled } = usePilotFlags()
const { public: { paymentsMode } } = useRuntimeConfig()
const payAtClubMode = computed(() => (paymentsMode || 'pay_at_club') === 'pay_at_club')

type CourtRow = { id: string; nameFa: string; nameEn: string; price?: number; pricingJson?: string | null }
type PreviewRow = { date: string; startTime: string; endTime?: string; courtId: string; price?: number }
type ConflictRow = { date: string; startTime: string; courtId?: string; reason: string }

/** UI rule: multi weekday × multi court; expands to SeasonSessionRule[] for APIs. */
type RuleRow = {
  id: string
  weekdays: string[]
  startTime: string
  endTime: string
  courtIds: string[]
}

type SessionListRow =
  | { kind: 'free'; index: number; row: PreviewRow }
  | { kind: 'added'; index: number; row: PreviewRow }
  | { kind: 'unchanged'; index: number; row: PreviewRow }
  | { kind: 'removed'; row: PreviewRow }
  | { kind: 'conflict'; row: ConflictRow }

const step = ref<1 | 2 | 3>(1)
const saving = ref(false)
const previewing = ref(false)
const formError = ref('')
const successOpen = ref(false)
const lastPayMode = ref<'cash' | 'unpaid' | null>(null)
const lastSmsSent = ref(false)

/** When set, POST uses replace semantics (cancel future + recreate under same season id). */
const editingSeasonId = ref('')
/** Stored start of the season being edited (a past start is kept and locked in the calendar). */
const storedSeasonStart = ref('')
const startLocked = computed(() =>
  Boolean(editingSeasonId.value) && seasonEditLocksStart(storedSeasonStart.value, today()))

const guestName = ref('')
const guestFamily = ref('')
const guestMobile = ref('')
useAsciiDigits(guestMobile)
const guestNameInput = ref<HTMLInputElement | null>(null)
const guestFamilyInput = ref<HTMLInputElement | null>(null)
const guestMobileInput = ref<HTMLInputElement | null>(null)
const {
  guestSuggestions,
  guestSearchOpen,
  guestSearchPending,
  guestSearchSource,
  onGuestNameFieldInput,
  onGuestFamilyFieldInput,
  onGuestMobileInput,
  selectGuestSuggestion,
  closeGuestSearchSoon,
} = useOwnerGuestSearch({
  guestName,
  guestFamily,
  guestMobile,
  guestNameInput,
  guestFamilyInput,
  guestMobileInput,
})

/** Registered User.name/nameFamily for this mobile (confirm step / desk typos). */
const linkedAccountFromPhone = ref<{ userName: string; userNameFamily: string } | null>(null)
let linkedPhoneLookup = 0

async function refreshLinkedAccountFromPhone() {
  const phone = normalizeIranPhone(guestMobile.value)
  if (!phone || phone.length < 10) {
    linkedAccountFromPhone.value = null
    return
  }
  const requestId = ++linkedPhoneLookup
  try {
    const res = await $fetch<{ guests: GuestSearchHit[] }>('/api/owner/guests/search', {
      query: { q: phone, field: 'mobile' },
    })
    if (requestId !== linkedPhoneLookup) return
    const userHit = res.guests?.find((g) => g.source === 'user')
    linkedAccountFromPhone.value = userHit
      ? { userName: userHit.guestName, userNameFamily: userHit.guestFamily }
      : null
  }
  catch {
    if (requestId === linkedPhoneLookup) linkedAccountFromPhone.value = null
  }
}

watch(guestMobile, () => {
  void refreshLinkedAccountFromPhone()
})

const seasonGuestDisplayName = computed(() =>
  resolveLinkedGuestDisplayName({
    guestName: guestName.value,
    guestFamily: guestFamily.value,
    userName: linkedAccountFromPhone.value?.userName,
    userNameFamily: linkedAccountFromPhone.value?.userNameFamily,
  }) || '—',
)

const startDate = ref('')
const finishDate = ref('')
const comments = ref('')

const rules = ref<RuleRow[]>([])
/** Calendar handed off a gapped multi-select (multiple weekly rows). */
const calendarScheduleGap = ref(false)
const occurrences = ref<PreviewRow[]>([])
const conflicts = ref<ConflictRow[]>([])
const totalAmount = ref(0)
type EditRange = { date: string; courtId: string; startTime: string; endTime: string; hours: number }
type EditDiffSummary = {
  unchanged: number
  added: number
  removed: number
  keptPast?: number
  addedRanges?: EditRange[]
  removedRanges?: EditRange[]
  addedSessions?: Array<{ date: string; startTime: string; courtId: string }>
}
/** Edit flow: what save will change (unchanged hours keep their booking and payment). */
const editDiff = ref<EditDiffSummary | null>(null)
/** Unit keys for newly added hours (edit preview); unchanged keys are everything else in occurrences. */
const editAddedKeys = ref<Set<string>>(new Set())
const lastEditResult = ref<EditDiffSummary | null>(null)
const discountInput = ref('')
const discountApplying = ref(false)
const discountError = ref('')
const deskDiscount = ref<{ code: string; percent: number; discountAmount: number } | null>(null)
const deskPercentInput = ref('')

const lastPayLink = ref<{ url: string; pin: string; mobile: string; guestName?: string } | null>(null)
const payLinkCopied = ref(false)
const done = ref(false)
const slotsCreated = ref(0)

const { data: courtsData } = await useAuthedFetch<CourtRow[]>('/api/owner/courts')
const courts = computed(() => courtsData.value || [])

/** Include 24:00 so owners can book the last hour (e.g. 23:00–24:00). */
const timeOptions = computed(() => buildHourlyOptions(7, 24, 60, true))
const endTimeOptions = computed(() => timeOptions.value)

function courtLabel(court: CourtRow) {
  return locale.value === 'fa'
    ? formatFaDigits(court.nameFa || court.nameEn)
    : (court.nameEn || court.nameFa)
}

function courtNameById(id: string) {
  const court = courts.value.find((c) => c.id === id)
  return court ? courtLabel(court) : id
}

/** Listed price for one session at the rule’s start time (time bands + base). */
function courtSessionPrice(court: CourtRow, startTime: string): number | null {
  if (court.price == null) return null
  const hhmm = startTime.slice(0, 5)
  return computeListedSlotPrice(court.price, hhmm, court.pricingJson)
}

function courtSessionPriceLabel(court: CourtRow, startTime: string) {
  const price = courtSessionPrice(court, startTime)
  if (price == null) return '—'
  return t('owner.seasonPage.courtPricePerSession', { price: formatCurrency(price) })
}

function newRuleId() {
  return `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

function addRule(partial?: Partial<RuleRow> & { weekday?: string; courtId?: string; blank?: boolean }) {
  if (partial?.blank) {
    rules.value.push({
      id: newRuleId(),
      weekdays: [],
      startTime: partial.startTime || '18:00',
      endTime: partial.endTime || '19:00',
      courtIds: [],
    })
    return
  }
  const courtId = partial?.courtId || partial?.courtIds?.[0] || courts.value[0]?.id || ''
  const weekday = partial?.weekday || partial?.weekdays?.[0] || 'Sat'
  rules.value.push({
    id: newRuleId(),
    weekdays: partial?.weekdays?.length ? [...partial.weekdays] : [weekday],
    startTime: partial?.startTime || '18:00',
    endTime: partial?.endTime || '19:00',
    courtIds: partial?.courtIds?.length ? [...partial.courtIds] : (courtId ? [courtId] : []),
  })
}

function removeRule(id: string) {
  rules.value = rules.value.filter((r) => r.id !== id)
}

function toggleWeekday(rule: RuleRow, day: string) {
  const ix = rule.weekdays.indexOf(day)
  if (ix >= 0) rule.weekdays.splice(ix, 1)
  else rule.weekdays.push(day)
}

function toggleCourt(rule: RuleRow, courtId: string) {
  const ix = rule.courtIds.indexOf(courtId)
  if (ix >= 0) rule.courtIds.splice(ix, 1)
  else rule.courtIds.push(courtId)
}

function removeOccurrence(index: number) {
  occurrences.value = occurrences.value.filter((_, i) => i !== index)
  totalAmount.value = billableOccurrences.value.reduce((sum, row) => sum + (row.price || 0), 0)
}

const ownerClubId = computed(() => {
  const memberships = user.value?.memberships || []
  return memberships.find((m) => m.club?.id === selectedClubId.value)?.club?.id
    || memberships[0]?.club?.id
    || ''
})

const billableOccurrences = computed(() => {
  if (!editingSeasonId.value) return occurrences.value
  if (!editAddedKeys.value.size) return []
  return occurrences.value.filter((row) => editAddedKeys.value.has(seasonUnitKey(row)))
})

const seasonSubtotal = computed(() =>
  billableOccurrences.value.reduce((sum, row) => sum + (row.price || 0), 0),
)

/** Owner season desk UI has no per-session equipment add-ons in this step. */
const seasonNonCourtSubtotal = computed(() => 0)
const seasonDeskCharge = computed(() => resolveCourtOnlyDeskCharge({
  courtSubtotal: seasonSubtotal.value,
  nonCourtSubtotal: seasonNonCourtSubtotal.value,
  percent: deskDiscount.value?.percent ?? parseDeskPercent(deskPercentInput.value),
}))

const seasonDiscountAmount = computed(() => seasonDeskCharge.value.discountAmount)
const seasonPayTotal = computed(() => seasonDeskCharge.value.amount)

function onDeskPercentInput() {
  if (!deskDiscount.value) return
  deskDiscount.value = null
  discountInput.value = ''
}

async function applyDeskDiscount() {
  discountError.value = ''
  const clubId = ownerClubId.value
  if (!clubId || !discountInput.value.trim()) return
  discountApplying.value = true
  try {
    const result = await $fetch<{ code: string; percent: number; discountAmount: number }>('/api/discounts/validate', {
      method: 'POST',
      body: {
        code: discountInput.value,
        clubId,
        courtSubtotal: seasonSubtotal.value,
        nonCourtSubtotal: seasonNonCourtSubtotal.value,
      },
    })
    deskDiscount.value = {
      code: result.code,
      percent: result.percent,
      discountAmount: result.discountAmount,
    }
    deskPercentInput.value = String(result.percent)
    discountInput.value = result.code
  }
  catch {
    deskDiscount.value = null
    discountError.value = t('booking.discountApplyFailed')
  }
  finally {
    discountApplying.value = false
  }
}

function clearDeskDiscount() {
  deskDiscount.value = null
  discountError.value = ''
  discountInput.value = ''
  deskPercentInput.value = ''
}

const dateRangeInvalid = computed(() =>
  Boolean(startDate.value && finishDate.value && finishDate.value < startDate.value),
)
const datesValid = computed(() =>
  Boolean(startDate.value && finishDate.value && !dateRangeInvalid.value),
)

const editNeedsPayment = computed(() =>
  seasonEditStep3NeedsPayment(Boolean(editingSeasonId.value), editDiff.value))

const editSaveOnly = computed(() =>
  seasonEditStep3SaveOnly(Boolean(editingSeasonId.value), editDiff.value))

const editHasSessionChanges = computed(() =>
  Boolean(editDiff.value && (editDiff.value.added > 0 || editDiff.value.removed > 0)))

const rangeHintText = computed(() =>
  startLocked.value ? t('owner.seasonPage.editStartLocked') : t('owner.seasonPage.rangeHint'))

const rangeLabel = computed(() => {
  if (startDate.value && finishDate.value) {
    return t('owner.seasonPage.rangeSelected', {
      start: formatDate(startDate.value),
      end: formatDate(finishDate.value),
    })
  }
  if (startDate.value) {
    return t('owner.seasonPage.rangeStartOnly', { start: formatDate(startDate.value) })
  }
  return t('owner.seasonPage.rangeEmpty')
})

function guestNameParts() {
  return {
    guestName: guestName.value.trim(),
    guestFamily: guestFamily.value.trim(),
  }
}

/** Browser autofill can paint values into the DOM without updating v-model. */
function syncGuestFieldsFromDom() {
  const nameEl = guestNameInput.value
  const familyEl = guestFamilyInput.value
  const mobileEl = guestMobileInput.value
  if (nameEl?.value.trim()) guestName.value = nameEl.value
  if (familyEl?.value.trim()) guestFamily.value = familyEl.value
  if (mobileEl?.value.trim()) guestMobile.value = mobileEl.value
}

function guestFieldsErrorMessage() {
  syncGuestFieldsFromDom()
  if (!guestName.value.trim() || !guestMobile.value.trim()) return t('owner.guestRequired')
  if (!normalizeIranPhone(guestMobile.value)) return t('owner.guestMobileInvalid')
  return ''
}

function rulesValid() {
  return rules.value.length > 0 && rules.value.every((r) =>
    r.weekdays.length > 0
    && r.courtIds.length > 0
    && r.startTime
    && r.endTime
    && isEndAfterStart(r.startTime, r.endTime),
  )
}

/** Expand multi-select UI rules into one weekday × one court API rows. */
function toApiRules(): SeasonSessionRule[] {
  return rules.value.flatMap((r) =>
    r.weekdays.flatMap((weekday) =>
      r.courtIds.map((courtId) => ({
        weekday,
        startTime: r.startTime,
        endTime: r.endTime,
        courtId,
      })),
    ),
  )
}

function applyMonthDefault() {
  if (!startDate.value) startDate.value = today()
  if (startLocked.value) {
    // Locked past start: end on the month end of today or later (never before today).
    const anchor = startDate.value > today() ? startDate.value : today()
    finishDate.value = jalaliMonthEndIso(anchor)
    return
  }
  finishDate.value = jalaliMonthEndIso(startDate.value)
}

function goStep(n: 1 | 2 | 3) {
  if (n >= step.value) return
  step.value = n
  formError.value = ''
}

function initFromQuery() {
  const q = route.query
  const start = String(q.start || q.date || '').trim() || today()
  startDate.value = start
  const finishFromQuery = String(q.finish || '').trim()
  finishDate.value = finishFromQuery
  const fromQuery = String(q.guestName || '').trim()
  const familyQuery = String(q.guestFamily || '').trim()
  if (familyQuery) {
    guestFamily.value = familyQuery
    guestName.value = fromQuery
  }
  else if (fromQuery) {
    const pair = normalizeGuestNamePair(fromQuery, '')
    if (pair.guestFamily) {
      guestName.value = pair.guestName
      guestFamily.value = pair.guestFamily
    }
    else {
      const parts = fromQuery.split(/\s+/).filter(Boolean)
      guestName.value = parts[0] || ''
      guestFamily.value = parts.slice(1).join(' ')
    }
  }
  guestMobile.value = String(q.guestMobile || '').trim()
  comments.value = String(q.comments || '').trim()
  calendarScheduleGap.value = String(q.scheduleGap || '').trim() === '1'

  const prefills = parseSeasonReserveRulesFromQuery(q as Record<string, unknown>)
  if (prefills.length) {
    rules.value = []
    for (const seed of prefills) {
      addRule({
        courtIds: seed.courtIds,
        startTime: seed.startTime,
        endTime: seed.endTime,
        weekday: seed.weekday,
      })
    }
  }
}

type LoadedSeason = {
  guestName: string
  guestFamily: string
  guestMobile: string
  startDate: string | null
  finishDate: string | null
  comments: string | null
  rules: SeasonSessionRule[]
}

async function fetchSeason(seasonId: string): Promise<LoadedSeason> {
  const res = await $fetch<{ season: LoadedSeason }>(`/api/owner/seasons/${seasonId}`)
  return res.season
}

function applyLoadedSeason(season: LoadedSeason, opts: { resetDateRange?: boolean } = {}) {
  guestName.value = season.guestName || ''
  guestFamily.value = season.guestFamily || ''
  guestMobile.value = season.guestMobile || ''
  comments.value = season.comments || ''
  if (opts.resetDateRange) {
    startDate.value = today()
    finishDate.value = ''
  }
  else {
    startDate.value = season.startDate || today()
    finishDate.value = season.finishDate || jalaliMonthEndIso(startDate.value)
  }
  rules.value = groupSeasonRulesForUi(season.rules || []).map((rule) => ({
    id: newRuleId(),
    weekdays: [...rule.weekdays],
    startTime: rule.startTime,
    endTime: rule.endTime,
    courtIds: [...rule.courtIds],
  }))
}

async function loadSeasonForEdit(seasonId: string) {
  const season = await fetchSeason(seasonId)
  applyLoadedSeason(season)
  storedSeasonStart.value = season.startDate || ''
  editingSeasonId.value = seasonId
}

async function loadSeasonForRepeat(seasonId: string) {
  applyLoadedSeason(await fetchSeason(seasonId), { resetDateRange: true })
  editingSeasonId.value = ''
}

onMounted(async () => {
  if (!recurringReserveEnabled.value) return
  editingSeasonId.value = ''
  storedSeasonStart.value = ''
  const editId = String(route.query.edit || '').trim()
  const repeatId = String(route.query.repeat || '').trim()
  if (editId || repeatId) {
    try {
      if (repeatId) await loadSeasonForRepeat(repeatId)
      else await loadSeasonForEdit(editId)
    }
    catch {
      initFromQuery()
    }
    return
  }
  initFromQuery()
})

watch(courts, (list) => {
  if (list.length && !rules.value.length && recurringReserveEnabled.value) {
    initFromQuery()
  }
}, { once: true })

async function goStep2() {
  formError.value = ''
  const guestError = guestFieldsErrorMessage()
  if (guestError) {
    formError.value = guestError
    return
  }
  if (!datesValid.value) {
    formError.value = !finishDate.value
      ? t('owner.seasonPage.finishRequired')
      : t('owner.packagesPage.dateRangeInvalid')
    return
  }
  if (!rules.value.length) addRule({ blank: true })
  step.value = 2
}

async function runPreview() {
  formError.value = ''
  if (!rulesValid()) {
    formError.value = t('owner.seasonPage.rulesRequired')
    return
  }
  previewing.value = true
  try {
    const preview = await $fetch<{
      willCreate: PreviewRow[]
      willCreateCount: number
      conflicts: ConflictRow[]
      skippedCount: number
      totalAmount: number
      editDiff?: EditDiffSummary
    }>('/api/owner/recurring-preview', {
      method: 'POST',
      body: {
        startDate: startDate.value,
        finishDate: finishDate.value,
        rules: toApiRules(),
        ...(editingSeasonId.value ? { ignoreSeasonBookingId: editingSeasonId.value } : {}),
      },
    })
    occurrences.value = [...(preview.willCreate || [])]
    // Past slot starts are never booked — do not count as overlap/conflict in the wizard UI.
    conflicts.value = (preview.conflicts || []).filter((row) => row.reason !== 'PAST')
    const addedFromPreview = preview.editDiff?.addedSessions || []
    const addedSubtotal = addedFromPreview.reduce((sum, u) => {
      const row = (preview.willCreate || []).find((w) => seasonUnitKey(w) === seasonUnitKey(u))
      return sum + (row?.price || 0)
    }, 0)
    totalAmount.value = editingSeasonId.value
      ? addedSubtotal
      : (preview.totalAmount || occurrences.value.reduce((s, r) => s + (r.price || 0), 0))
    editDiff.value = preview.editDiff || null
    editAddedKeys.value = seasonEditAddedKeySet(preview.editDiff?.addedSessions || [])
    const canEnterStep3 = occurrences.value.length > 0
      || conflicts.value.length > 0
      || editHasSessionChanges.value
    if (!canEnterStep3) {
      formError.value = t('owner.seasonPage.noFreeSlots')
      return
    }
    step.value = 3
  }
  catch (error) {
    formError.value = fetchErrorMessage(error, t('common.error'))
  }
  finally {
    previewing.value = false
  }
}

async function confirmReserve(mode: 'cash' | 'unpaid') {
  formError.value = ''
  syncGuestFieldsFromDom()
  if (!occurrences.value.length && !editSaveOnly.value && !editHasSessionChanges.value) {
    formError.value = t('owner.seasonPage.noFreeSlots')
    return
  }
  saving.value = true
  lastPayLink.value = null
  try {
    const guest = guestNameParts()
    const result = await $fetch<{
      slotsCreated?: number
      payPin?: string
      payUrl?: string
      totalAmount?: number
      smsSent?: boolean
      edit?: EditDiffSummary
    }>('/api/owner/season', {
      method: 'POST',
      body: {
        guestName: guest.guestName,
        guestFamily: guest.guestFamily,
        guestMobile: normalizeIranPhone(guestMobile.value) || guestMobile.value,
        startDate: startDate.value,
        finishDate: finishDate.value,
        comments: comments.value || undefined,
        sessions: occurrences.value.map((o) => ({
          date: o.date,
          startTime: o.startTime,
          courtId: o.courtId,
        })),
        paymentStatus: mode === 'cash' ? 'PAID' : 'PAY_AT_CLUB',
        paymentMethod: mode === 'cash' ? 'CASH' : (payAtClubMode.value ? 'CASH' : 'IPG'),
        discountCode: deskDiscount.value?.code,
        deskDiscountPercent: !deskDiscount.value
          ? (parseDeskPercent(deskPercentInput.value) || undefined)
          : undefined,
        ...(editingSeasonId.value ? { replaceSeasonBookingId: editingSeasonId.value } : {}),
      },
    })
    lastEditResult.value = result.edit || null
    slotsCreated.value = result.edit ? (result.slotsCreated ?? 0) : (result.slotsCreated || occurrences.value.length)
    if (result.edit) totalAmount.value = result.totalAmount ?? 0
    lastPayMode.value = mode
    lastSmsSent.value = Boolean(result.smsSent)
    if (mode === 'unpaid' && result.payUrl && result.payPin) {
      lastPayLink.value = {
        url: result.payUrl,
        pin: result.payPin,
        mobile: normalizeIranPhone(guestMobile.value) || guestMobile.value,
        guestName: guest.guestName,
      }
    }
    done.value = true
    successOpen.value = true
  }
  catch (error) {
    formError.value = fetchErrorMessage(error, t('owner.seasonPage.reserveFailed'))
    if (import.meta.client) {
      nextTick(() => document.getElementById('season-wizard-error')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
    }
  }
  finally {
    saving.value = false
  }
}

async function copyPayLink() {
  const url = lastPayLink.value?.url
  if (!url || !import.meta.client) return
  try {
    await navigator.clipboard.writeText(url)
    payLinkCopied.value = true
  }
  catch {
    payLinkCopied.value = false
  }
}

const payLinkWhatsappHref = computed(() => {
  const link = lastPayLink.value
  if (!link) return ''
  const name = String(link.guestName || '').trim() || 'دوست'
  return whatsappHrefForIranMobile(link.mobile, t('owner.payLinkWhatsappText', { url: link.url, name }))
})

const localExpandCount = computed(() => {
  if (!datesValid.value || !rulesValid()) return 0
  return expandSeasonRules({
    startDate: startDate.value,
    finishDate: finishDate.value,
    rules: toApiRules(),
  }).length
})

const sessionList = computed((): SessionListRow[] => {
  const desired: SessionListRow[] = occurrences.value.map((row, index) => {
    if (!editingSeasonId.value) return { kind: 'free' as const, index, row }
    return editAddedKeys.value.has(seasonUnitKey(row))
      ? { kind: 'added' as const, index, row }
      : { kind: 'unchanged' as const, index, row }
  })
  const removed: SessionListRow[] = editingSeasonId.value && editDiff.value?.removedRanges?.length
    ? expandSeasonUnitRanges(editDiff.value.removedRanges).map((row) => ({ kind: 'removed' as const, row }))
    : []
  const busy: SessionListRow[] = conflicts.value.map((row) => ({ kind: 'conflict', row }))
  return [...desired, ...removed, ...busy].sort((a, b) =>
    a.row.date.localeCompare(b.row.date) || a.row.startTime.localeCompare(b.row.startTime))
})

/** Saturday that starts the Iranian week containing `iso`. */
function weekStartSat(iso: string) {
  return addDaysToIsoDate(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 1) % 7))
}

/** Preview grouped into Sat→Fri weeks so the owner can eyeball the weekly pattern. */
const previewWeeks = computed(() => {
  const rows = sessionList.value
  if (!rows.length) return []
  const byDate = new Map<string, SessionListRow[]>()
  for (const item of rows) byDate.set(item.row.date, [...(byDate.get(item.row.date) || []), item])
  const last = rows[rows.length - 1]!.row.date
  const weeks: Array<Array<{ date: string; items: SessionListRow[]; inRange: boolean }>> = []
  for (let start = weekStartSat(rows[0]!.row.date); start <= last; start = addDaysToIsoDate(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => {
      const date = addDaysToIsoDate(start, i)
      return { date, items: byDate.get(date) || [], inRange: date >= startDate.value && date <= finishDate.value }
    }))
  }
  return weeks
})

const step3Banner = computed(() => {
  const skip = conflicts.value.length
  if (editingSeasonId.value && editDiff.value) {
    const { added, removed, unchanged } = editDiff.value
    if (added === 0 && removed > 0 && unchanged >= 0) {
      return { tone: 'warn' as const, text: editDiffSummaryText.value }
    }
    if (added > 0 || removed > 0) {
      return { tone: 'ok' as const, text: editDiffSummaryText.value }
    }
  }
  const billable = billableOccurrences.value.length
  const displayCount = editingSeasonId.value ? billable : occurrences.value.length
  if (!displayCount && !skip && !occurrences.value.length) {
    return { tone: 'err' as const, text: t('owner.seasonPage.bannerEmpty') }
  }
  if (skip) {
    return {
      tone: 'warn' as const,
      text: t('owner.seasonPage.previewSummary', {
        create: formatNumber(displayCount),
        skip: formatNumber(skip),
      }),
    }
  }
  if (editingSeasonId.value && editDiff.value) {
    return { tone: 'ok' as const, text: editDiffSummaryText.value }
  }
  return {
    tone: 'ok' as const,
    text: t('owner.seasonPage.bannerOk', { count: formatNumber(displayCount) }),
  }
})

function sessionPillClass(item: SessionListRow) {
  if (item.kind === 'conflict') return 'is-conf'
  if (item.kind === 'removed') return 'is-removed'
  if (item.kind === 'unchanged') return 'is-kept'
  return 'is-ok'
}

function sessionPillRemovable(item: SessionListRow) {
  return item.kind === 'free' || item.kind === 'added' || item.kind === 'unchanged'
}

async function confirmEditSave() {
  await confirmReserve('cash')
}

const successTitle = computed(() => {
  if (lastEditResult.value) return t('owner.seasonPage.editSavedTitle')
  return lastPayMode.value === 'cash'
    ? t('owner.seasonPage.successCashTitle')
    : t('owner.seasonPage.successLinkTitle')
})

function editRangeLabel(range: EditRange) {
  return `${formatDate(range.date)} ${courtNameById(range.courtId)} ${formatTimeLabel(range.startTime)}–${formatTimeLabel(range.endTime)}`
}

const editDiffSummaryText = computed(() => {
  const diff = editDiff.value
  if (!diff) return ''
  return t('owner.seasonPage.editDiffSummary', {
    unchanged: formatNumber(diff.unchanged),
    added: formatNumber(diff.added),
    removed: formatNumber(diff.removed),
  })
})

const successBody = computed(() => {
  if (lastEditResult.value) {
    return t('owner.seasonPage.editSavedBody', {
      unchanged: formatNumber(lastEditResult.value.unchanged),
      added: formatNumber(lastEditResult.value.added),
      removed: formatNumber(lastEditResult.value.removed),
    })
  }
  const name = seasonGuestDisplayName.value
  const count = formatNumber(slotsCreated.value)
  const amount = formatCurrency(totalAmount.value)
  const phone = guestMobile.value ? formatPhone(guestMobile.value) : '—'
  if (lastPayMode.value === 'cash') {
    return t(
      lastSmsSent.value ? 'owner.seasonPage.successCashBody' : 'owner.seasonPage.successCashBodyNoSms',
      { count, name, amount, phone },
    )
  }
  return t('owner.seasonPage.successLinkBody', { name, amount })
})

const phoneSmsHint = computed(() => t('owner.seasonPage.phoneSmsHint'))
</script>

<template>
  <div class="season-wiz mx-auto max-w-[920px] space-y-4 px-4 py-4">
    <CanvaSubpageHeader to="/owner/calendar" :title="t('owner.seasonPage.title')" />

    <p
      v-if="editingSeasonId && recurringReserveEnabled && !done"
      class="season-wiz-card p-3 text-start text-xs font-bold text-red-600"
      role="note"
    >
      {{ t('owner.seasonPage.editReplacesWarning') }}
    </p>

    <div v-if="!recurringReserveEnabled" class="season-wiz-card space-y-3 p-4">
      <p class="text-sm font-bold text-brand-navy">{{ t('owner.reserveRedirect.title') }}</p>
      <p class="text-sm text-brand-gray-600">{{ t('owner.reserveRedirect.body') }}</p>
      <NuxtLink
        :to="localePath('/owner/calendar')"
        class="season-wiz-btn season-wiz-btn-primary inline-flex w-full items-center justify-center"
      >
        {{ t('owner.reserveRedirect.cta') }}
      </NuxtLink>
    </div>

    <template v-else-if="done">
      <div class="season-wiz-card space-y-3 p-4">
        <p class="text-sm font-bold text-brand-navy">
          {{ t('owner.seasonPage.slotsCreatedFlash', { count: formatNumber(slotsCreated) }) }}
        </p>
        <template v-if="lastPayLink">
          <p class="text-start text-sm text-brand-gray-600">{{ t('owner.payLinkSentHint') }}</p>
          <p class="break-all text-start text-sm font-bold text-brand-navy" dir="ltr">{{ lastPayLink.url }}</p>
          <button type="button" class="season-wiz-btn season-wiz-btn-primary w-full" @click="copyPayLink">
            {{ payLinkCopied ? t('owner.payLinkCopied') : t('owner.copyPayLink') }}
          </button>
          <a
            v-if="payLinkWhatsappHref"
            :href="payLinkWhatsappHref"
            target="_blank"
            rel="noopener"
            class="season-wiz-btn season-wiz-btn-outline inline-flex w-full items-center justify-center"
          >
            {{ t('owner.sendPayLinkWhatsapp') }}
          </a>
        </template>
        <NuxtLink
          :to="localePath('/owner/calendar')"
          class="season-wiz-btn season-wiz-btn-primary inline-flex w-full items-center justify-center"
        >
          {{ t('owner.reserveRedirect.cta') }}
        </NuxtLink>
      </div>
    </template>

    <section v-else class="season-wiz-card p-5 sm:p-7" aria-label="wizard">
      <ol class="season-wiz-steps mb-6 flex list-none items-center gap-2 overflow-x-auto border-b border-[#ECE9E4] pb-5">
        <li v-for="n in ([1, 2, 3] as const)" :key="n" class="flex flex-none items-center gap-2">
          <button
            type="button"
            class="season-wiz-step"
            :class="{
              'is-active': step === n,
              'is-done': step > n,
              'is-todo': step < n,
            }"
            :aria-current="step === n ? 'step' : undefined"
            :disabled="n >= step"
            @click="goStep(n)"
          >
            <span class="season-wiz-step-num">{{ formatFaDigits(String(n)) }}</span>
            <span v-if="n === 1">{{ t('owner.seasonPage.stepGuest') }}</span>
            <span v-else-if="n === 2">{{ t('owner.seasonPage.stepRules') }}</span>
            <span v-else>{{ t('owner.seasonPage.stepConfirm') }}</span>
          </button>
        </li>
      </ol>

      <p v-if="formError" id="season-wizard-error" role="alert" class="venus-alert-error mb-4">{{ formError }}</p>

      <!-- Step 1 -->
      <div v-show="step === 1">
        <div class="season-wiz-p1 grid gap-6 lg:grid-cols-[5fr_6fr]">
          <div class="min-w-0 space-y-4">
            <div class="grid gap-3 sm:grid-cols-2">
              <AppFormField :label="t('owner.guestName')" required>
                <div class="relative w-full min-w-0">
                  <input
                    ref="guestNameInput"
                    v-model="guestName"
                    class="neo-input season-wiz-inp"
                    autocomplete="given-name"
                    required
                    :aria-expanded="guestSearchOpen && guestSearchSource === 'name'"
                    aria-autocomplete="list"
                    aria-controls="season-guest-suggestions-name"
                    @input="onGuestNameFieldInput"
                    @focus="onGuestNameFieldInput"
                    @blur="closeGuestSearchSoon"
                  >
                  <OwnerGuestSearchDropdown
                    list-id="season-guest-suggestions-name"
                    :open="guestSearchOpen && guestSearchSource === 'name'"
                    :pending="guestSearchPending"
                    :suggestions="guestSuggestions"
                    @select="selectGuestSuggestion"
                  />
                </div>
              </AppFormField>
              <AppFormField :label="t('owner.guestFamily')">
                <div class="relative w-full min-w-0">
                  <input
                    ref="guestFamilyInput"
                    v-model="guestFamily"
                    class="neo-input season-wiz-inp"
                    autocomplete="family-name"
                    :aria-expanded="guestSearchOpen && guestSearchSource === 'family'"
                    aria-autocomplete="list"
                    aria-controls="season-guest-suggestions-family"
                    @input="onGuestFamilyFieldInput"
                    @focus="onGuestFamilyFieldInput"
                    @blur="closeGuestSearchSoon"
                  >
                  <OwnerGuestSearchDropdown
                    list-id="season-guest-suggestions-family"
                    :open="guestSearchOpen && guestSearchSource === 'family'"
                    :pending="guestSearchPending"
                    :suggestions="guestSuggestions"
                    @select="selectGuestSuggestion"
                  />
                </div>
              </AppFormField>
            </div>
            <AppFormField :label="t('owner.guestMobile')" required>
              <div class="relative w-full min-w-0">
                <input
                  ref="guestMobileInput"
                  v-model="guestMobile"
                  dir="ltr"
                  class="neo-input season-wiz-inp tabular-nums"
                  inputmode="tel"
                  autocomplete="off"
                  required
                  :aria-expanded="guestSearchOpen && guestSearchSource === 'mobile'"
                  aria-autocomplete="list"
                  aria-controls="season-guest-suggestions-mobile"
                  @input="onGuestMobileInput"
                  @focus="onGuestMobileInput"
                  @blur="closeGuestSearchSoon"
                >
                <OwnerGuestSearchDropdown
                  list-id="season-guest-suggestions-mobile"
                  :open="guestSearchOpen && guestSearchSource === 'mobile'"
                  :pending="guestSearchPending"
                  :suggestions="guestSuggestions"
                  @select="selectGuestSuggestion"
                />
              </div>
              <p class="mt-1 text-start text-[12px] text-[#8C8A84]">{{ phoneSmsHint }}</p>
            </AppFormField>
            <div class="season-wiz-range-box">
              <p class="text-sm font-extrabold text-[#C0141F]" aria-live="polite">{{ rangeLabel }}</p>
              <p class="mt-1 text-start text-[12px] text-[#8C8A84]">{{ rangeHintText }}</p>
              <button type="button" class="mt-2 text-xs font-bold text-brand-primary" @click="applyMonthDefault">
                {{ t('owner.seasonPage.useMonthEnd') }}
              </button>
            </div>
            <AppFormField :label="t('owner.comments')" field-id="season-comments">
              <textarea id="season-comments" v-model="comments" class="neo-textarea" rows="2" />
            </AppFormField>
          </div>
          <div class="season-wiz-cal min-w-0 border border-[#ECE9E4] bg-white p-4">
            <AppJalaliCalendar
              v-model="startDate"
              v-model:range-end="finishDate"
              mode="range"
              variant="owner"
              selected-tone="green"
              square-cells
              :lock-start="startLocked"
              :sequential-range="!editingSeasonId"
              :min-date="today()"
            />
            <div class="mt-3 flex flex-wrap gap-4 text-[11.5px] text-[#8C8A84]">
              <span class="inline-flex items-center gap-1.5">
                <i class="season-wiz-lg season-wiz-lg-edge" aria-hidden="true" />
                {{ t('owner.seasonPage.calLegendEdge') }}
              </span>
              <span class="inline-flex items-center gap-1.5">
                <i class="season-wiz-lg season-wiz-lg-in" aria-hidden="true" />
                {{ t('owner.seasonPage.calLegendIn') }}
              </span>
            </div>
          </div>
        </div>
        <div class="season-wiz-actions mt-6 flex gap-3 border-t border-[#ECE9E4] pt-5">
          <span class="flex-1" />
          <button type="button" class="season-wiz-btn season-wiz-btn-primary" @click="goStep2">
            {{ t('common.next') }}
          </button>
        </div>
      </div>

      <!-- Step 2 -->
      <div v-show="step === 2" class="space-y-4">
        <p class="text-start text-sm text-[#55534E]">{{ t('owner.seasonPage.rulesHint') }}</p>
        <p
          v-if="calendarScheduleGap || rules.length > 1"
          class="text-start text-xs text-[#8C8A84]"
        >
          {{ t('owner.seasonPage.timeGapHint') }}
        </p>
        <div
          v-for="(rule, ruleIndex) in rules"
          :key="rule.id"
          class="season-wiz-rule space-y-3 border border-[#ECE9E4] bg-white p-4"
        >
          <div class="season-wiz-rule-head flex items-start justify-between gap-3">
            <p class="min-w-0 text-sm font-extrabold text-brand-navy">
              {{ t('owner.seasonPage.sessionRuleN', { n: formatFaDigits(String(ruleIndex + 1)) }) }}
            </p>
            <button
              v-if="rules.length > 1"
              type="button"
              class="season-wiz-rule-remove shrink-0 text-xs font-bold text-[#8C8A84] bg-[#F5F3EF] px-3 py-1"
              @click="removeRule(rule.id)"
            >
              {{ t('common.remove') }}
            </button>
          </div>
          <div>
            <p class="mb-2 text-xs font-bold text-[#55534E]">{{ t('owner.packagesPage.weekdays') }}</p>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="day in IRAN_WEEKDAY_ORDER"
                :key="`${rule.id}-${day}`"
                type="button"
                class="season-wiz-chip"
                :class="rule.weekdays.includes(day) ? 'is-on' : ''"
                :aria-pressed="rule.weekdays.includes(day)"
                @click="toggleWeekday(rule, day)"
              >
                {{ t(`owner.weekdaysShort.${day}`) }}
              </button>
            </div>
          </div>
          <OwnerCompactTimeRange
            v-model:start-time="rule.startTime"
            v-model:end-time="rule.endTime"
            :options="timeOptions"
            :end-options="endTimeOptions"
          />
          <div>
            <p class="mb-2 text-xs font-bold text-[#55534E]">{{ t('owner.seasonPage.courtsLabel') }}</p>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                v-for="court in courts"
                :key="`${rule.id}-${court.id}`"
                type="button"
                class="season-wiz-fcard text-start"
                :class="rule.courtIds.includes(court.id) ? 'is-on' : ''"
                :aria-pressed="rule.courtIds.includes(court.id)"
                @click="toggleCourt(rule, court.id)"
              >
                <span class="block text-[13.5px] font-bold">{{ courtLabel(court) }}</span>
              </button>
            </div>
          </div>
        </div>
        <button type="button" class="season-wiz-add-rule w-full" @click="addRule({ blank: true })">
          {{ t('owner.seasonPage.addRule') }}
        </button>
        <p v-if="localExpandCount" class="text-start text-xs text-[#8C8A84]">
          {{ t('owner.seasonPage.expandHint', { count: formatNumber(localExpandCount) }) }}
        </p>
        <div class="season-wiz-actions flex flex-wrap gap-3 border-t border-[#ECE9E4] pt-5">
          <button type="button" class="season-wiz-btn season-wiz-btn-ghost" @click="goStep(1)">
            {{ t('common.back') }}
          </button>
          <span class="flex-1" />
          <button
            type="button"
            class="season-wiz-btn season-wiz-btn-primary"
            :disabled="previewing || !rulesValid()"
            @click="runPreview"
          >
            {{ previewing ? t('common.loading') : t('owner.seasonPage.preview') }}
          </button>
        </div>
      </div>

      <!-- Step 3 -->
      <div v-show="step === 3" class="space-y-4">
        <div v-if="editingSeasonId && editDiff" class="season-wiz-card space-y-1 p-3 text-start text-xs" role="status">
          <p class="font-bold text-brand-navy">{{ editDiffSummaryText }}</p>
          <p v-for="range in editDiff.removedRanges || []" :key="`rm-${range.date}-${range.courtId}-${range.startTime}`" class="text-red-600">
            − <bdi dir="ltr">{{ editRangeLabel(range) }}</bdi>
          </p>
          <p v-for="range in editDiff.addedRanges || []" :key="`add-${range.date}-${range.courtId}-${range.startTime}`" class="text-emerald-700">
            + <bdi dir="ltr">{{ editRangeLabel(range) }}</bdi>
          </p>
        </div>
        <div class="season-wiz-strip grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div>
            <span>{{ t('owner.seasonPage.stripPlayer') }}</span>
            <b>{{ seasonGuestDisplayName }}</b>
          </div>
          <div>
            <span>{{ t('owner.guestMobile') }}</span>
            <b dir="ltr" class="tabular-nums">{{ guestMobile ? formatPhone(guestMobile) : '—' }}</b>
          </div>
          <div>
            <span>{{ t('owner.seasonPage.stripRange') }}</span>
            <b>{{ startDate && finishDate ? `${formatDate(startDate)} – ${formatDate(finishDate)}` : '—' }}</b>
          </div>
          <div>
            <span>{{ t('owner.seasonPage.stripRules') }}</span>
            <b>{{ t('owner.seasonPage.rulesCount', { count: formatNumber(rules.length) }) }}</b>
          </div>
        </div>

        <div
          class="season-wiz-banner"
          :class="`is-${step3Banner.tone}`"
          aria-live="polite"
        >
          {{ step3Banner.text }}
        </div>
        <p class="text-start text-xs text-[#8C8A84]">{{ t('owner.seasonPage.conflictSoftHint') }}</p>

        <div class="season-wiz-week-wrap max-h-[32rem] overflow-y-auto border border-[#ECE9E4]">
          <div>
            <div class="season-wiz-week season-wiz-week-head">
              <span v-for="day in IRAN_WEEKDAY_ORDER" :key="day">
                <span class="sm:hidden">{{ t(`owner.weekdaysShort.${day}`) }}</span>
                <span class="hidden sm:inline">{{ t(`owner.weekdays.${day}`) }}</span>
              </span>
            </div>
            <div v-for="(week, wi) in previewWeeks" :key="wi" class="season-wiz-week">
              <div
                v-for="cell in week"
                :key="cell.date"
                class="season-wiz-day"
                :class="cell.inRange ? '' : 'is-out'"
              >
                <span class="season-wiz-day-num tabular-nums">
                  {{ formatDayNumber(cell.date) }} {{ formatMonth(cell.date, 'short') }}
                </span>
                <div
                  v-for="(item, idx) in cell.items"
                  :key="item.kind === 'conflict'
                    ? `c-${item.row.courtId || ''}-${item.row.startTime}-${idx}`
                    : `${item.kind}-${item.row.courtId}-${item.row.startTime}-${'index' in item ? item.index : idx}`"
                  class="season-wiz-pill"
                  :class="sessionPillClass(item)"
                  :title="item.kind === 'conflict'
                    ? t('owner.seasonPage.badgeConflict', {
                      reason: t(`owner.seasonPage.conflictReason.${item.row.reason}`),
                    })
                    : item.kind === 'removed'
                      ? t('owner.seasonPage.badgeRemoved')
                      : item.kind === 'unchanged'
                        ? t('owner.seasonPage.badgeKept')
                        : (item.row.price != null ? formatCurrency(item.row.price) : '')"
                >
                  <div class="flex items-center justify-between gap-1">
                    <bdi dir="ltr" class="font-bold tabular-nums">{{ formatTimeLabel(item.row.startTime) }}</bdi>
                    <button
                      v-if="sessionPillRemovable(item)"
                      type="button"
                      class="season-wiz-pill-x"
                      :aria-label="t('common.remove')"
                      @click="removeOccurrence(item.index)"
                    >
                      ×
                    </button>
                  </div>
                  <span class="line-clamp-2 break-words">{{ courtNameById(item.row.courtId || '') }}</span>
                  <span v-if="item.kind === 'conflict'" class="block truncate">
                    {{ t(`owner.seasonPage.conflictReason.${item.row.reason}`) }}
                  </span>
                  <span v-else-if="item.kind === 'removed'" class="block truncate text-red-700">
                    {{ t('owner.seasonPage.badgeRemoved') }}
                  </span>
                  <span v-else-if="item.kind === 'unchanged'" class="block truncate text-[#55534E]">
                    {{ t('owner.seasonPage.badgeKept') }}
                  </span>
                  <span v-else-if="item.kind === 'added'" class="block truncate text-emerald-800">
                    {{ t('owner.seasonPage.badgeAdded') }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-4 text-xs text-[#55534E]">
          <template v-if="editingSeasonId">
            <span class="inline-flex items-center gap-1.5">
              <i class="season-wiz-lg season-wiz-pill-lg is-kept" aria-hidden="true" />
              {{ t('owner.seasonPage.badgeKept') }}
            </span>
            <span class="inline-flex items-center gap-1.5">
              <i class="season-wiz-lg season-wiz-pill-lg is-ok" aria-hidden="true" />
              {{ t('owner.seasonPage.badgeAdded') }}
            </span>
            <span class="inline-flex items-center gap-1.5">
              <i class="season-wiz-lg season-wiz-pill-lg is-removed" aria-hidden="true" />
              {{ t('owner.seasonPage.badgeRemoved') }}
            </span>
          </template>
          <template v-else>
            <span class="inline-flex items-center gap-1.5">
              <i class="season-wiz-lg season-wiz-pill-lg is-ok" aria-hidden="true" />
              {{ t('owner.seasonPage.badgeFree') }}
            </span>
          </template>
          <span class="inline-flex items-center gap-1.5">
            <i class="season-wiz-lg season-wiz-pill-lg is-conf" aria-hidden="true" />
            {{ t('owner.seasonPage.legendConflict') }}
          </span>
        </div>

        <p
          v-if="editingSeasonId && editDiff && editDiff.removed > 0"
          class="text-start text-xs text-[#55534E] leading-6"
          role="note"
        >
          {{ t('owner.seasonPage.editRefundNote') }}
        </p>

        <div v-if="!editSaveOnly" class="canva-confirm-book-discount mt-4 text-start">
          <div class="canva-confirm-book-discount-row">
            <input
              v-model="discountInput"
              type="text"
              class="canva-confirm-book-discount-input"
              :placeholder="t('booking.discountPlaceholder')"
              :disabled="discountApplying || saving"
              autocomplete="off"
              @keydown.enter.prevent="applyDeskDiscount"
            >
            <button
              v-if="deskDiscount"
              type="button"
              class="canva-confirm-book-discount-btn"
              :disabled="saving"
              @click="clearDeskDiscount"
            >
              {{ t('booking.discountClear') }}
            </button>
            <button
              v-else
              type="button"
              class="canva-confirm-book-discount-btn"
              :disabled="discountApplying || saving || !discountInput.trim()"
              @click="applyDeskDiscount"
            >
              {{ discountApplying ? t('common.loading') : t('booking.discountApply') }}
            </button>
          </div>
          <div class="mt-2 text-start">
            <label class="canva-confirm-book-discount-note" for="season-desk-percent">{{ t('owner.deskPercentLabel') }}</label>
            <input
              id="season-desk-percent"
              v-model="deskPercentInput"
              type="text"
              inputmode="numeric"
              class="canva-confirm-book-discount-input mt-1 w-full"
              :placeholder="t('owner.deskPercentPlaceholder')"
              :disabled="saving"
              autocomplete="off"
              @input="onDeskPercentInput"
            >
          </div>
          <p v-if="discountError" class="canva-confirm-book-discount-note text-brand-primary">{{ discountError }}</p>
          <p v-else class="canva-confirm-book-discount-note">{{ t('owner.deskPercentHint') }}</p>
        </div>
        <div
          v-if="seasonDiscountAmount > 0"
          class="flex items-center justify-between gap-2 pt-2 text-sm text-brand-primary"
        >
          <span v-if="deskDiscount">
            {{ t('booking.confirmLineDiscount', {
              code: deskDiscount.code,
              percent: formatNumber(deskDiscount.percent),
            }) }}
          </span>
          <span v-else>
            {{ t('owner.deskPercentLine', { percent: formatNumber(seasonDeskCharge.percent) }) }}
          </span>
          <span class="tabular-nums" dir="ltr">−{{ formatCurrency(seasonDiscountAmount) }}</span>
        </div>
        <div
          v-if="editNeedsPayment || !editingSeasonId"
          class="flex items-center justify-between gap-2 border-t border-dashed border-[#E0DDD6] pt-4"
        >
          <span class="text-sm font-semibold text-[#55534E]">
            {{ editingSeasonId ? t('owner.seasonPage.totalAdded') : t('owner.seasonPage.totalFree') }}
          </span>
          <b class="text-[21px] font-extrabold tabular-nums">{{ formatCurrency(seasonPayTotal) }}</b>
        </div>
        <p v-if="editSaveOnly" class="text-start text-xs text-[#8C8A84]">{{ t('owner.seasonPage.editSaveHint') }}</p>
        <p v-else-if="editNeedsPayment" class="text-start text-xs text-[#8C8A84]">{{ t('owner.seasonPage.editPaymentHint') }}</p>
        <p v-else-if="!editingSeasonId" class="text-start text-xs text-[#8C8A84]">{{ t('owner.seasonPage.onePaymentHint') }}</p>

        <div class="season-wiz-actions flex flex-wrap gap-3 border-t border-[#ECE9E4] pt-5">
          <button type="button" class="season-wiz-btn season-wiz-btn-ghost" :disabled="saving" @click="goStep(2)">
            {{ t('common.back') }}
          </button>
          <span class="flex-1" />
          <template v-if="editSaveOnly">
            <button
              type="button"
              class="season-wiz-btn season-wiz-btn-primary"
              :disabled="saving || !editHasSessionChanges"
              @click="confirmEditSave"
            >
              {{ saving ? t('common.loading') : t('owner.seasonPage.saveChanges') }}
            </button>
          </template>
          <template v-else>
            <button
              type="button"
              class="season-wiz-btn season-wiz-btn-primary"
              :disabled="saving || (!billableOccurrences.length && !occurrences.length && !editHasSessionChanges)"
              @click="confirmReserve('cash')"
            >
              {{ saving ? t('common.loading') : t('owner.payCash') }}
            </button>
            <button
              type="button"
              class="season-wiz-btn season-wiz-btn-dark"
              :disabled="saving || (!billableOccurrences.length && !occurrences.length && !editHasSessionChanges)"
              @click="confirmReserve('unpaid')"
            >
              {{ saving ? t('common.loading') : (payAtClubMode ? t('owner.reserveUnpaid') : t('owner.sendPayLink')) }}
            </button>
          </template>
        </div>
      </div>
    </section>

    <AppModal :open="successOpen" :title="successTitle" max-width-class="max-w-md" @close="successOpen = false">
      <p class="text-start text-sm text-[#55534E] leading-7">{{ successBody }}</p>
      <div class="mt-5 flex flex-col gap-2 sm:flex-row">
        <button type="button" class="season-wiz-btn season-wiz-btn-primary flex-1" @click="successOpen = false">
          {{ t('common.close') }}
        </button>
        <NuxtLink
          :to="localePath('/owner/calendar')"
          class="season-wiz-btn season-wiz-btn-ghost flex-1 inline-flex items-center justify-center"
          @click="successOpen = false"
        >
          {{ t('owner.reserveRedirect.cta') }}
        </NuxtLink>
      </div>
    </AppModal>
  </div>
</template>

<style scoped>
.season-wiz {
  background: transparent;
}
.season-wiz-card {
  border: 1px solid #ECE9E4;
  border-radius: 0;
  background: #fff;
  box-shadow: none;
}
.season-wiz-steps {
  scrollbar-width: none;
}
.season-wiz-steps::-webkit-scrollbar {
  display: none;
}
.season-wiz-step {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  font-size: 13.5px;
  font-weight: 600;
  color: #8C8A84;
  white-space: nowrap;
  border-radius: 0;
}
.season-wiz-step:disabled {
  cursor: default;
}
.season-wiz-step-num {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  font-size: 12.5px;
  font-weight: 700;
  background: #F1EFEA;
  color: #8C8A84;
  border-radius: 0;
}
.season-wiz-step.is-active {
  background: #FDEDEE;
  color: #C0141F;
}
.season-wiz-step.is-active .season-wiz-step-num {
  background: #E02330;
  color: #fff;
}
.season-wiz-step.is-done {
  color: #1D5C3F;
  cursor: pointer;
}
.season-wiz-step.is-done:hover {
  background: #E8F3EC;
}
.season-wiz-step.is-done .season-wiz-step-num {
  background: #E8F3EC;
  color: #1D5C3F;
}
.season-wiz-range-box {
  background: #FAF9F6;
  border: 1px dashed #E0DDD6;
  padding: 14px 16px;
  border-radius: 0;
}
.season-wiz-lg {
  width: 10px;
  height: 10px;
  display: inline-block;
}
.season-wiz-lg-edge {
  background: #1D5C3F;
}
.season-wiz-lg-in {
  background: #E8F3EC;
  border: 1px solid #CFE5D8;
}
.season-wiz-chip {
  min-width: 42px;
  height: 40px;
  border: 1px solid #E0DDD6;
  background: #fff;
  font-weight: 700;
  color: #55534E;
  border-radius: 0;
}
.season-wiz-chip.is-on {
  background: #E8F3EC;
  border-color: #1D5C3F;
  color: #1D5C3F;
}
.season-wiz-fcard {
  border: 1.5px solid #E0DDD6;
  padding: 11px 14px;
  border-radius: 0;
  background: #fff;
}
.season-wiz-fcard.is-on {
  border-color: #E02330;
  background: #FDEDEE;
}
.season-wiz-fcard.is-on span:last-child {
  color: #C0141F;
}
.season-wiz-add-rule {
  height: 48px;
  border: 1.5px dashed #E0DDD6;
  color: #55534E;
  font-weight: 700;
  font-size: 14px;
  border-radius: 0;
  background: transparent;
}
.season-wiz-add-rule:hover {
  border-color: #E02330;
  color: #C0141F;
  background: #FDEDEE;
}
.season-wiz-strip > div {
  background: #FAF9F6;
  border: 1px solid #ECE9E4;
  padding: 10px 14px;
  min-width: 0;
  border-radius: 0;
}
.season-wiz-strip span {
  display: block;
  font-size: 11.5px;
  color: #8C8A84;
}
.season-wiz-strip b {
  display: block;
  font-size: 13.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.season-wiz-banner {
  padding: 13px 16px;
  font-weight: 700;
  font-size: 14px;
  line-height: 1.7;
  border: 1px solid transparent;
  border-radius: 0;
}
.season-wiz-banner.is-ok {
  background: #E8F3EC;
  color: #1D5C3F;
  border-color: #CFE5D8;
}
.season-wiz-banner.is-warn {
  background: #FBF1DE;
  color: #95590A;
  border-color: #F1E1C0;
}
.season-wiz-banner.is-err {
  background: #FDEDEE;
  color: #C0141F;
  border-color: #F8D8DA;
}
.season-wiz-week {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
}
.season-wiz-week + .season-wiz-week {
  border-top: 1px solid #ECE9E4;
}
.season-wiz-week-head {
  position: sticky;
  top: 0;
  z-index: 1;
  background: #F1EFEA;
  font-size: 12px;
  font-weight: 700;
  color: #55534E;
}
.season-wiz-week-head > span {
  padding: 8px 6px;
  text-align: center;
}
.season-wiz-day {
  min-height: 72px;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: #fff;
}
.season-wiz-day + .season-wiz-day {
  border-inline-start: 1px solid #ECE9E4;
}
.season-wiz-day.is-out {
  background: #FAF9F6;
}
.season-wiz-day-num {
  font-size: 11px;
  color: #8C8A84;
}
.season-wiz-pill {
  padding: 4px 6px;
  font-size: 11.5px;
  line-height: 1.5;
  border: 1px solid transparent;
  border-radius: 0;
}
.season-wiz-pill.is-ok,
.season-wiz-pill-lg.is-ok {
  background: #E8F3EC;
  border-color: #CFE5D8;
  color: #1D5C3F;
}
.season-wiz-pill.is-conf,
.season-wiz-pill-lg.is-conf {
  background: #FDEDEE;
  border-color: #F8D8DA;
  color: #C0141F;
}
.season-wiz-pill.is-kept,
.season-wiz-pill-lg.is-kept {
  background: #F4F2EE;
  border-color: #E0DDD6;
  color: #55534E;
}
.season-wiz-pill.is-removed,
.season-wiz-pill-lg.is-removed {
  background: #FDEDEE;
  border-color: #F0C8CB;
  color: #A10F19;
  text-decoration: line-through;
  opacity: 0.9;
}
.season-wiz-pill.is-conf {
  text-decoration: line-through;
  opacity: 0.75;
}
.season-wiz-pill-x {
  font-size: 14px;
  line-height: 1;
  padding: 0 2px;
  color: #C0141F;
}
@media (max-width: 639px) {
  .season-wiz-week-head > span {
    padding: 6px 2px;
  }
  .season-wiz-day {
    min-height: 56px;
    padding: 3px;
    gap: 3px;
  }
  .season-wiz-day-num {
    font-size: 10px;
  }
  .season-wiz-pill {
    padding: 2px 3px;
    font-size: 10px;
  }
  .season-wiz-pill .flex {
    flex-direction: column;
    align-items: stretch;
  }
  .season-wiz-pill-x {
    padding: 2px 0 0;
  }
}
.season-wiz-btn {
  height: 46px;
  padding: 0 22px;
  font-weight: 700;
  font-size: 14.5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 0;
  border: 0;
  cursor: pointer;
  white-space: nowrap;
}
.season-wiz-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.season-wiz-btn-primary {
  background: #E02330;
  color: #fff;
}
.season-wiz-btn-primary:hover:not(:disabled) {
  background: #C0141F;
}
.season-wiz-btn-dark {
  background: #1F1F1D;
  color: #fff;
}
.season-wiz-btn-outline {
  background: #fff;
  color: #C0141F;
  border: 1.5px solid #E02330;
}
.season-wiz-btn-ghost {
  background: transparent;
  color: #55534E;
}
.season-wiz-btn-ghost:hover:not(:disabled) {
  background: #F1EFEA;
}
.season-wiz-rule-head {
  min-height: 2rem;
}
.season-wiz-rule-remove {
  border-radius: 0;
}
@media (max-width: 430px) {
  .season-wiz {
    padding-bottom: calc(var(--sz-tab-bar-height) + var(--sz-safe-bottom) + 1.5rem);
    scroll-padding-bottom: calc(var(--sz-tab-bar-height) + var(--sz-safe-bottom) + 1rem);
  }
  .season-wiz-actions {
    scroll-margin-bottom: calc(var(--sz-tab-bar-height) + var(--sz-safe-bottom) + 0.75rem);
  }
}
</style>
