<script setup lang="ts">
import { PERSIAN_MONTHS, isoToJalaali, jalaaliDaysInMonth, jalaaliToIso } from '#shared/jalali.ts'
import {
  DEFAULT_BOOKING_HORIZON_DAYS,
  isDateBeyondBookingHorizon,
} from '#shared/bookingHorizon.ts'
import { computeBookingPrice, computeListedSlotPrice, parseCourtPricingJson } from '#shared/courtPricing.ts'
import { isBookableEquipmentCategory } from '#shared/equipmentAvailability.ts'
import { clubCatalogPriceRange } from '#shared/clubReadiness.ts'
import { resolveClubSlugAlias } from '#shared/clubSlugAliases.ts'
import { hasRole } from '#shared/roles.ts'
import {
  courtIdsFromSlots,
  isSlotFree,
  joinWithAnd,
  resolveBasketSlots,
  slotCourtId,
  sortSlotsByTimeThenCourt,
  timesFromSlots,
  removeSlotsForCourt,
  toggleHourOnCourts,
  uniqueOrdered,
  upsertBasketSlots,
} from '#shared/courtSlotSelection.ts'
import { courtDisplayNumber, sortCourtsByOrdinal } from '#shared/courtDisplay.ts'
import {
  courtAudienceDisplayKey,
  firstAudienceBlockForCourtIds,
  parseCourtAudience,
  restrictedAudiencesInBasket,
  type CourtAudience,
} from '#shared/courtAudience.ts'
import { parseGender } from '#shared/gender.ts'
import { buildClubSportsActivityLocationJsonLd } from '#shared/clubJsonLd.ts'
import {
  buildClubCitationCopy,
  buildClubFaqPageJsonLd,
  clubCitationFaqHeading,
} from '#shared/clubCitationCopy.ts'
import { serializeJsonLd } from '#shared/jsonLd.ts'
import { buildReturnTo } from '#shared/returnTo.ts'
import { normalizeTod, slotMatchesTod } from '#shared/timeOfDay.ts'
import { buildClubGallerySlides } from '#shared/clubGallery.ts'
import { courtSlotRules, parseCourtRules } from '#shared/courtRules.ts'
import { addDaysToIsoDate, daysBetweenCalendarDates } from '#shared/localDate.ts'

type ClubSlot = {
  id: string
  date?: string
  startTime: string
  endTime?: string
  price?: number
  displayStatus?: string
  courtId?: string
  court?: { id?: string }
}

type ClubCourt = {
  id: string
  nameFa: string
  nameEn?: string
  image?: string | null
  imagesJson?: string | null
  price?: number
  pricingJson?: string | null
  audience?: string | null
  description?: string | null
  sport?: { slug?: string; nameFa?: string; nameEn?: string }
}

type ClubDetail = {
  id: string
  listOnly?: boolean
  listProvince?: string | null
  listSportSlug?: string | null
  listSports?: string[]
  isUnlisted?: boolean
  image?: string | null
  media?: Array<{ url: string }>
  reviewSummary?: { count: number; average: number | null }
  city?: string
  district?: string
  courts?: ClubCourt[]
  waitlistEnabled?: boolean
  allowCashAtClub?: boolean
  cancellationWindowHours?: number | null
  bookingHorizonDays?: number
  equipment?: Array<{ id: string; nameFa: string; nameEn: string; price: number; quantity?: number; category?: string }>
  pricing?: Array<{ labelFa?: string; labelEn?: string; from?: number; to?: number; price?: number }>
  priceFrom?: number | null
  priceTo?: number | null
  defaultSessionDurationMinutes?: number
  coordinates?: { lat: number; lng: number } | null
  addressFa?: string
  addressEn?: string
  nameFa?: string
  nameEn?: string
  descriptionFa?: string
  descriptionEn?: string
  amenities?: string[]
  phone?: string
  whatsapp?: string | null
  instagram?: string | null
  telegram?: string | null
  website?: string | null
  eitaa?: string | null
  rubika?: string | null
  bale?: string | null
  openHour?: number | null
  closeHour?: number | null
  testimonials?: Array<{ id: string; authorName: string; rating: number; body: string }>
  coaches?: Array<{
    id: string
    nameFa?: string
    nameEn?: string
    photo?: string | null
    rating?: number | null
    headlineFa?: string | null
    headlineEn?: string | null
  }>
  policies?: Array<{
    titleFa?: string
    titleEn?: string
    title?: string
    bodyFa?: string
    bodyEn?: string
    body?: string
  }>
}

const route = useRoute()
const localePath = useLocalePath()
const config = useRuntimeConfig()
const { t, te } = useI18n()
const { localizedField } = useLocalizedField()
const { formatNumber, formatYear, formatWeekday, formatTimeLabel, formatPhone, formatFaDigits } = useFormatters()
const { today } = useLocalDate()
const { onlineEnabled } = useCheckout()
const rawSlug = route.params.slug as string
const slug = resolveClubSlugAlias(rawSlug)

if (rawSlug && slug !== rawSlug) {
  await navigateTo(
    { path: localePath(`/clubs/${slug}`), query: route.query },
    { redirectCode: 301, replace: true },
  )
}

const { data: club, pending, error, refresh: refreshClub } = await useFetch<ClubDetail>(`/api/clubs/${slug}`)

if (import.meta.server && !club.value && error.value) {
  const event = useRequestEvent()
  const status = error.value.statusCode || error.value.status || 500
  if (event) setResponseStatus(event, status)
}

type ReviewEligibility = { code: string; eligibleBookingId: string | null }
const reviewEligibility = ref<ReviewEligibility | null>(null)

async function loadReviewEligibility() {
  if (!club.value) return
  try {
    reviewEligibility.value = await $fetch<ReviewEligibility>(`/api/clubs/${slug}/review-eligibility`)
  }
  catch {
    reviewEligibility.value = { code: 'not_athlete', eligibleBookingId: null }
  }
}

watch(club, () => { void loadReviewEligibility() }, { immediate: true })

async function onClubReviewsSubmitted() {
  await Promise.all([refreshClub(), loadReviewEligibility()])
}
const showClubPending = useHeldPending(pending, { forceRelease: () => Boolean(error.value) })
const { isFavorite, toggleFavorite } = useClubFavorites()
const favorited = computed(() => (club.value?.id ? isFavorite(club.value.id) : false))
const { user, fetch: fetchAuth } = useAuth()
const { startChat: startClubChat, starting: clubChatStarting } = useStartChat('ATHLETE')
const clubChatError = ref('')
const canMessageClub = computed(() => {
  if (club.value?.listOnly) return false
  const current = user.value
  if (!current) return true
  return hasRole(current, 'ATHLETE') && !hasRole(current, 'CLUB_ADMIN')
})

async function openClubChat() {
  clubChatError.value = ''
  if (!user.value) {
    openLogin()
    return
  }
  if (!club.value?.id) return
  try {
    await startClubChat({ kind: 'CLUB_ATHLETE', clubId: club.value.id })
  } catch {
    clubChatError.value = t('chat.startFailed')
  }
}
const { activeRole, pathForRole } = usePlatformRoles()
const selectedClubId = useCookie<string | null>('owner_club_id', { sameSite: 'lax' })
const { openLogin } = useAuthFlow()
const { openMatchAthleteVisible, openMatchGate } = useOpenMatchAthleteNav()
const showOpenMatchClubCta = computed(() => {
  if (!openMatchAthleteVisible.value) return false
  const allowlist = openMatchGate.value?.allowlist || []
  if (!allowlist.length) return true
  const slugLower = slug.trim().toLowerCase()
  return allowlist.some((entry) => {
    const token = String(entry || '').trim()
    if (!token) return false
    return token === club.value?.id || token.toLowerCase() === slugLower
  })
})
const { fetchErrorMessage } = useFetchError()

function membershipsReadyForOwnerRedirect(
  memberships: NonNullable<typeof user.value>['memberships'] | undefined,
) {
  return Boolean(
    memberships?.length
    && memberships.every((m) => typeof m.club?.id === 'string' && m.club.id.length > 0),
  )
}

/** Manager opening their own club from public /clubs → owner panel (no athlete-booking flash). */
if (club.value?.id && activeRole.value === 'CLUB_ADMIN') {
  if (user.value && !membershipsReadyForOwnerRedirect(user.value.memberships)) {
    await fetchAuth()
  }
  const ownsThisClub = user.value?.memberships?.some((m) => m.club?.id === club.value?.id)
  if (ownsThisClub) {
    selectedClubId.value = club.value.id
    await navigateTo(localePath(pathForRole('CLUB_ADMIN')), { replace: true })
  }
}

const waitlistSlotId = ref<string | null>(null)
const joiningWaitlist = ref(false)
const waitlistFeedback = ref('')
const waitlistFeedbackTone = ref<'success' | 'error'>('success')
const waitlistEnabled = computed(() => Boolean(club.value?.waitlistEnabled))
const bookingHorizonDays = computed(() =>
  club.value?.bookingHorizonDays ?? DEFAULT_BOOKING_HORIZON_DAYS,
)

function isCalendarDayClosed(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return true
  const parsed = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) return true
  return iso < today() || isDateBeyondBookingHorizon(iso, bookingHorizonDays.value, today())
}

function parseQueryCsv(raw: unknown): string[] {
  if (typeof raw === 'string') {
    return raw.split(',').map((s) => s.trim()).filter(Boolean)
  }
  if (Array.isArray(raw)) {
    return raw.flatMap((v) => (typeof v === 'string' ? v.split(',') : [])).map((s) => s.trim()).filter(Boolean)
  }
  return []
}

/** Deep-link handoff from legacy `/book/court/:slug?date&slot&court` and athlete rebook. */
const deepLinkDate = typeof route.query.date === 'string' && route.query.date ? route.query.date : null
const deepLinkCourtIds = parseQueryCsv(route.query.court)
const deepLinkSlotIds = [
  ...parseQueryCsv(route.query.slot),
  ...parseQueryCsv(route.query.slots),
]
const deepLinkTimes = parseQueryCsv(route.query.time).map((t) => t.slice(0, 5))
/** Reactive so same-slug query updates (rebook / in-app replace) keep tod highlight. */
const preferredTod = computed(() => normalizeTod(route.query.tod))
const invalidDeepLinkDate = Boolean(deepLinkDate && isCalendarDayClosed(deepLinkDate))
const dateFallbackNotice = ref(invalidDeepLinkDate)
const deepLinkSlotsPending = ref(!invalidDeepLinkDate && (deepLinkSlotIds.length > 0 || deepLinkTimes.length > 0))
let suppressSlotClear = deepLinkSlotsPending.value

const gallerySlide = ref(0)
const selectedDate = ref(deepLinkDate && !invalidDeepLinkDate ? deepLinkDate : today())
const focusedCourtId = ref<string | null>(deepLinkCourtIds[0] || null)
/** Only seed court multi-select from the URL when a slot/time handoff is pending. */
const selectedCourtIds = ref<string[]>(
  deepLinkSlotIds.length || deepLinkTimes.length ? deepLinkCourtIds : [],
)
/** Survive AuthFlow navigateTo and calendar day changes. Cleared on confirm, conflict, or waitlist. */
const selectedSlotIds = useState<string[]>(`club-book-slot-ids-${slug}`, () => [])
const basketSlotsById = useState<Record<string, ClubSlot>>(`club-book-slot-map-${slug}`, () => ({}))
const confirmOpen = ref(false)
/** Survive AuthFlow navigateTo so confirm reopens after login on the same club page. */
const resumeConfirmAfterAuth = useState(`club-book-resume-${slug}`, () => false)

/** Dev-only: `?openConfirm=1` for HTML-vs-live confirm sheet screenshots (no auth). */
if (import.meta.dev) {
  onMounted(() => {
    if (String(route.query.openConfirm || '') === '1') confirmOpen.value = true
  })
}

function clearBasket() {
  selectedSlotIds.value = []
  basketSlotsById.value = {}
}

function stampSlotDate(slot: ClubSlot, date = selectedDate.value): ClubSlot {
  return slot.date ? slot : { ...slot, date }
}

const { data: slots, pending: slotsPending, error: slotsError, refresh: refreshSlots } = await useFetch<ClubSlot[]>('/api/slots/available', {
  query: computed(() => ({
    club: slug,
    date: selectedDate.value,
    includeUnavailable: '1',
  })),
})
const showSlotsPending = useHeldPending(slotsPending, { forceRelease: () => Boolean(slotsError.value) })

const {
  enabled: externalSuspectedEnabled,
  isSlotSuspected,
  isSlotUncertain,
} = useExternalSuspectedSlots({
  clubSlug: slug,
  date: selectedDate,
})

/** Not bookable on Inboxs: external busy (call club) or external status uncertain. */
function isSlotLocked(slot: ClubSlot) {
  return isSlotSuspected(slot) || isSlotUncertain(slot)
}

/** Listed per-slot price (thousand toman) for guests before login. */
function slotPriceLabel(slot: ClubSlot): string {
  const courtId = slotCourtId(slot)
  const court = courts.value.find((c) => c.id === courtId)
  const base = court?.price ?? slot.price ?? club.value?.priceFrom ?? null
  if (base == null || !Number.isFinite(Number(base)) || Number(base) <= 0) return ''
  const start = (slot.startTime || '').slice(0, 5)
  const listed = computeListedSlotPrice(Number(base), start, court?.pricingJson ?? null)
  // Same payable price as checkout + server (incl. last-second court discount).
  const date = slot.date || selectedDate.value
  const price = date && start ? computeBookingPrice(listed, court?.pricingJson ?? null, date, start) : listed
  return price > 0 ? toThousand(price) : ''
}

/** Court chip: HTML .rnums shows bare index; non-generic names stay. */
function courtChipLabel(court: { nameFa?: string; nameEn?: string | null }, idx: number) {
  const name = (localizedField(court as Record<string, unknown>, 'nameFa', 'nameEn') || court.nameFa || '').trim()
  const n = courtDisplayNumber({ nameFa: court.nameFa || '', nameEn: court.nameEn }, idx)
  if (/^زمین\s*[\d۰-۹]+$/.test(name) || /^[\d۰-۹\s]+$/.test(name) || !name) return formatNumber(n)
  return name
}

function onLockedSlotTap(slot: ClubSlot) {
  // «تماس بگیرید»: hand off to the club phone instead of a dead-end button.
  if (isSlotSuspected(slot) && club.value?.phone && import.meta.client) {
    window.location.href = `tel:${club.value.phone}`
  }
}

const gallerySlides = computed(() => {
  if (!club.value) return [] as string[]
  const court = club.value.courts?.find((item) => item.id === focusedCourtId.value)
  return buildClubGallerySlides({
    courtImage: court?.image,
    courtImagesJson: court?.imagesJson,
    clubImage: club.value.image,
    clubMedia: club.value.media,
  })
})

const activeGallery = computed(() => gallerySlides.value[gallerySlide.value] || gallerySlides.value[0])

watch(focusedCourtId, () => {
  gallerySlide.value = 0
})

const ratingDisplay = computed(() => {
  if (!club.value) return '—'
  // Only show ratings backed by reviews — never the schema default (4.5) as a demo score.
  const summary = club.value.reviewSummary
  if (summary && summary.count > 0 && summary.average != null && Number(summary.average) > 0) {
    return Number(summary.average).toFixed(1)
  }
  return '—'
})

const isListOnlyListing = computed(() => Boolean(club.value?.listOnly))

const locationLine = computed(() => {
  if (!club.value) return ''
  const parts = club.value.listOnly && club.value.listProvince
    ? [club.value.listProvince, club.value.city]
    : [club.value.city, club.value.district]
  return [...new Set(parts.map(part => part?.trim()).filter(Boolean))].join('، ') || club.value.city || ''
})

const courts = computed(() => sortCourtsByOrdinal(club.value?.courts || []))

function courtAudienceOf(court: ClubCourt | null | undefined): CourtAudience {
  return parseCourtAudience(court?.audience) || 'MIXED'
}

function courtAudienceTag(court: ClubCourt) {
  const audience = courtAudienceOf(court)
  return t(`clubs.audience.${courtAudienceDisplayKey(audience)}`)
}

watch(
  courts,
  (list) => {
    if (!list.length) return
    if (!focusedCourtId.value || !list.some((c) => c.id === focusedCourtId.value)) {
      focusedCourtId.value = list[0]!.id
    }
    selectedCourtIds.value = selectedCourtIds.value.filter((id) => list.some((c) => c.id === id))
  },
  { immediate: true },
)

watch(selectedDate, () => {
  if (suppressSlotClear) return
  // Keep prior-day hours. Each cached slot has its own date, so the footer names
  // every day instead of reading the old hour as the newly selected day.
  // Reset court multi-select so the next tap applies to one court, not yesterday's set.
  selectedCourtIds.value = []
  waitlistSlotId.value = null
  waitlistFeedback.value = ''
})

const allSlots = computed(() => slots.value || [])

const courtSlots = computed(() => {
  const list = allSlots.value
  if (!focusedCourtId.value) return list
  return list.filter((s) => slotCourtId(s) === focusedCourtId.value)
})

function syncBasketFromKnown(known: ClubSlot[]) {
  const stamped = known.map((slot) => stampSlotDate(slot))
  basketSlotsById.value = upsertBasketSlots(
    basketSlotsById.value,
    selectedSlotIds.value,
    stamped,
  )
}

watch(
  () => slots.value,
  (list) => {
    if (!list) return
    // Drop basket hours that became unavailable on the day currently loaded.
    const drop = new Set(
      selectedSlotIds.value.filter((id) => {
        const slot = list.find((s) => s.id === id)
        return Boolean(slot && (!isSlotFree(slot) || isSlotLocked(slot)))
      }),
    )
    if (drop.size) {
      selectedSlotIds.value = selectedSlotIds.value.filter((id) => !drop.has(id))
    }
    syncBasketFromKnown(list)

    if (!deepLinkSlotsPending.value) return
    const available = list
    let valid = deepLinkSlotIds.filter((id) => {
      const slot = available.find((s) => s.id === id)
      return Boolean(slot && isSlotFree(slot) && !isSlotLocked(slot))
    })
    // Rebook fallback: match free slots by clock time when prior slot id is gone.
    if (!valid.length && deepLinkTimes.length) {
      valid = available
        .filter((s) => {
          if (!isSlotFree(s) || isSlotLocked(s)) return false
          const start = (s.startTime || '').slice(0, 5)
          if (!deepLinkTimes.includes(start)) return false
          if (!deepLinkCourtIds.length) return true
          return deepLinkCourtIds.includes(slotCourtId(s))
        })
        .map((s) => s.id)
    }
    if (valid.length) {
      // Keep other-day basket picks; replace only the day currently loaded (deep-link / rebook).
      const otherDayIds = selectedSlotIds.value.filter((id) => {
        if (available.some((s) => s.id === id)) return false
        return Boolean(basketSlotsById.value[id])
      })
      selectedSlotIds.value = uniqueOrdered([...otherDayIds, ...valid])
      syncBasketFromKnown(available)
      const fromSlots = courtIdsFromSlots(
        valid
          .map((id) => available.find((s) => s.id === id))
          .filter((s): s is ClubSlot => Boolean(s)),
      )
      const courtIds = uniqueOrdered([...deepLinkCourtIds, ...fromSlots])
      if (courtIds.length) {
        selectedCourtIds.value = courtIds
        focusedCourtId.value = courtIds[0]!
      }
      // Guests: keep selection + login CTA — do not open confirm until signed in.
      if (user.value) {
        // Rebook / deep-link must use openConfirmSheet (court audience + deferral).
        openConfirmSheet()
      }
    }
    deepLinkSlotsPending.value = false
    nextTick(() => {
      suppressSlotClear = false
    })
  },
  { immediate: true },
)

function isSlotBooked(slot: ClubSlot) {
  return !isSlotFree(slot)
}

function isSlotSelected(id: string) {
  return selectedSlotIds.value.includes(id)
}

function isSlotTodPreferred(slot: ClubSlot) {
  const tod = preferredTod.value
  if (!tod) return false
  if (isSlotBooked(slot) || isSlotLocked(slot)) return false
  return slotMatchesTod(slot.startTime, tod)
}

function courtNumberLabel(courtId: string) {
  const idx = courts.value.findIndex((c) => c.id === courtId)
  if (idx < 0) return ''
  const court = courts.value[idx]!
  const n = courtDisplayNumber(
    { nameFa: court.nameFa || '', nameEn: court.nameEn },
    idx,
  )
  return t('booking.courtNumber', { n: formatNumber(n) })
}

function formatBasketDateLabel(iso: string) {
  const j = isoToJalaali(iso)
  const weekday = formatWeekday(iso, 'long')
  return `${formatNumber(j.jd)} ${PERSIAN_MONTHS[j.jm - 1] ?? ''} ${weekday}`
}

const selectedSlots = computed(() => {
  const courtOrder = courts.value.map((c) => c.id)
  const liveById = new Map(allSlots.value.map((s) => [s.id, s]))
  const resolved = resolveBasketSlots(
    selectedSlotIds.value,
    basketSlotsById.value,
    allSlots.value.map((s) => stampSlotDate(s)),
  )
  const picked = resolved.filter((slot) => {
    const live = liveById.get(slot.id)
    if (live) return isSlotFree(live) && !isSlotLocked(live)
    // Other calendar day: keep cached pick until that day is loaded again.
    return Boolean(slot.date)
  })
  return sortSlotsByTimeThenCourt(picked, courtOrder)
})

/** Focused/selected court that carries a gender policy — drives the warning banner. */
const audienceWarnCourt = computed(() => {
  const ids = uniqueOrdered([
    focusedCourtId.value,
    ...selectedCourtIds.value,
    ...courtIdsFromSlots(selectedSlots.value),
  ].filter(Boolean) as string[])
  for (const id of ids) {
    const court = courts.value.find((c) => c.id === id)
    const audience = courtAudienceOf(court)
    if (audience === 'WOMEN' || audience === 'MEN') return court || null
  }
  return null
})

const audienceWarnText = computed(() => {
  const audience = courtAudienceOf(audienceWarnCourt.value)
  if (audience === 'WOMEN') return t('clubs.audienceWarningWomen')
  if (audience === 'MEN') return t('clubs.audienceWarningMen')
  return ''
})

const basketCourtIds = computed(() =>
  uniqueOrdered([
    ...selectedCourtIds.value,
    ...courtIdsFromSlots(selectedSlots.value),
  ].filter(Boolean) as string[]),
)

function audienceForBasketCourtId(courtId: string): CourtAudience {
  const court = courts.value.find((c) => c.id === courtId)
  return courtAudienceOf(court)
}

/** Only after login — guests still reach the auth gate, then gender is enforced. */
const audienceBlocksBooker = computed(() => {
  if (!user.value) return false
  const gender = parseGender(user.value.gender)
  return firstAudienceBlockForCourtIds(
    basketCourtIds.value,
    audienceForBasketCourtId,
    gender,
  ) !== null
})

const confirmAudienceNotices = computed(() => {
  const hasExceptions = selectedSlots.value.some(slot => slotRules(slot).hasException)
  const policies = hasExceptions
    ? [...new Set(selectedSlots.value.map(slot => slotRules(slot).audience))]
    : restrictedAudiencesInBasket(
        courtIdsFromSlots(selectedSlots.value),
        audienceForBasketCourtId,
      )
  const lines: string[] = []
  if (policies.includes('WOMEN')) lines.push(t('clubs.audienceWarningWomen'))
  if (policies.includes('MEN')) lines.push(t('clubs.audienceWarningMen'))
  return lines
})

const basketDates = computed(() =>
  uniqueOrdered(
    selectedSlots.value
      .map((s) => s.date || '')
      .filter(Boolean),
  ).sort(),
)

function dayHasBasket(iso: string) {
  return basketDates.value.includes(iso)
}

/** Solid green = this court has basket hours (matches slot legend). Never focus-only. */
function isCourtChipActive(courtId: string) {
  return selectedSlots.value.some((s) => slotCourtId(s) === courtId)
}

/** Armed for multi-court hour apply, but no basket hours yet — outline, not green. */
function isCourtChipTargeted(courtId: string) {
  if (isCourtChipActive(courtId)) return false
  return selectedCourtIds.value.includes(courtId)
}

function courtHasChipSelection(courtId: string) {
  return isCourtChipActive(courtId) || isCourtChipTargeted(courtId)
}

function toggleCourt(courtId: string) {
  waitlistSlotId.value = null
  waitlistFeedback.value = ''
  const selected = selectedCourtIds.value
  const chipOn = courtHasChipSelection(courtId)
  if (chipOn) {
    // One click off: drop chip + that court's basket slots across all days.
    const nextSelected = selected.filter((id) => id !== courtId)
    selectedCourtIds.value = nextSelected
    const known = [
      ...Object.values(basketSlotsById.value),
      ...allSlots.value.map((s) => stampSlotDate(s)),
    ]
    selectedSlotIds.value = removeSlotsForCourt(selectedSlotIds.value, courtId, known)
    syncBasketFromKnown(known)
    if (nextSelected.length) {
      focusedCourtId.value = nextSelected.includes(focusedCourtId.value || '')
        ? focusedCourtId.value
        : nextSelected[0]!
      return
    }
    // Prefer a court that still has basket hours; else first court for browsing
    // (focus alone must not light the chip — see isCourtChipActive).
    const basketCourts = courtIdsFromSlots(selectedSlots.value)
    focusedCourtId.value = basketCourts[0] || courts.value[0]?.id || null
    return
  }
  focusedCourtId.value = courtId
  // Empty basket: browsing only — do not accumulate empty multi-select greens.
  // With basket hours: add this court so the next hour applies across the set.
  if (selectedSlots.value.length) {
    selectedCourtIds.value = [...selected, courtId]
  } else {
    selectedCourtIds.value = []
  }
}

function maybeResumeConfirm() {
  if (!user.value || !resumeConfirmAfterAuth.value) return
  if (!selectedSlots.value.length) return
  resumeConfirmAfterAuth.value = false
  // Reuse openConfirmSheet so court audience gate runs after login.
  openConfirmSheet()
}

watch(
  () => [Boolean(user.value), selectedSlots.value.map((s) => s.id).join(',')] as const,
  () => maybeResumeConfirm(),
)

const bookConfirmCtaLabel = computed(() =>
  user.value ? t('auth.continueConfirm') : t('booking.loginToContinue'),
)

const bookingSummary = computed(() => {
  const picked = selectedSlots.value
  if (!picked.length) return ''
  const courtLabels = uniqueOrdered(
    courtIdsFromSlots(picked).map((id) => courtNumberLabel(id)).filter(Boolean),
  )
  const times = timesFromSlots(picked).map((time) => formatTimeLabel(time))
  const dateLabels = basketDates.value.map((iso) => formatBasketDateLabel(iso))
  return t('clubs.bookingSummarySelected', {
    date: joinWithAnd(dateLabels),
    courts: joinWithAnd(courtLabels),
    times: joinWithAnd(times),
  })
})

const selectedCourtLabel = computed(() => {
  const ids = courtIdsFromSlots(selectedSlots.value)
  const labels = ids.map((id) => courtNumberLabel(id)).filter(Boolean)
  return joinWithAnd(labels)
})

const selectedCourtIdsForReturn = computed(() => {
  const fromSlots = courtIdsFromSlots(selectedSlots.value)
  return uniqueOrdered([...fromSlots, ...selectedCourtIds.value]).join(',')
})

const sportLabel = computed(() => {
  const listingSlug = club.value?.listSportSlug || club.value?.listSports?.[0]
  if (isListOnlyListing.value && listingSlug === 'padel') return t('clubs.sportCourtPadel')
  if (isListOnlyListing.value && listingSlug === 'tennis') return t('clubs.sportCourtTennis')
  const court = courts.value.find((c) => c.id === focusedCourtId.value) || courts.value[0]
  const sportKey = court?.sport?.slug
  if (sportKey === 'padel') return t('clubs.sportCourtPadel')
  if (sportKey === 'tennis') return t('clubs.sportCourtTennis')
  return t('clubs.sportCourtGeneric')
})

/** Sport name only (پدل/تنیس) — never prefix with «زمین» (SEO templates already include it). */
const sportSeoLabel = computed(() => {
  const court = courts.value.find((c) => c.id === focusedCourtId.value) || courts.value[0]
  const sportKey = court?.sport?.slug
  if (sportKey === 'padel') return t('clubs.sportPadel')
  if (sportKey === 'tennis') return t('clubs.sportTennis')
  const slugs = new Set(
    courts.value.map((c) => c.sport?.slug).filter((s): s is string => Boolean(s)),
  )
  if (slugs.has('padel') && slugs.has('tennis')) return t('home.sportsLabel')
  if (slugs.has('padel')) return t('clubs.sportPadel')
  if (slugs.has('tennis')) return t('clubs.sportTennis')
  return t('home.sportsLabel')
})

const bookableEquipment = computed(() => {
  const list = club.value?.equipment || []
  return list.filter((item) => {
    if (!isBookableEquipmentCategory(item.category)) return false
    return Math.max(0, Number(item.quantity ?? 1)) > 0
  })
})

/** Canva (3): rate footnotes under slot grid — only from real pricing, never invent a second band. */
function toThousand(value: number) {
  return formatNumber(Math.round(value / 1000))
}

const selectedCourt = computed(() => {
  if (!focusedCourtId.value) return courts.value[0]
  return courts.value.find((c) => c.id === focusedCourtId.value) || courts.value[0]
})

const selectedCourtDescription = computed(() => {
  const text = selectedCourt.value?.description?.trim()
  return text || ''
})

/**
 * Prefer club catalog range (same priceFrom/priceTo as listing cards). Only expand into
 * labeled time-bands when the focused court has 2+ distinct band prices — never collapse
 * a club-wide range to a single court/slot sample (QA: list vs detail mismatch).
 */
const pricingFootnotes = computed(() => {
  if (!club.value) return [] as string[]
  const notes: string[] = []
  const court = selectedCourt.value
  const bands = court ? (parseCourtPricingJson(court.pricingJson).timeBands || []) : []
  const distinctBandPrices = [...new Set(bands.map((b) => b.price))]

  if (bands.length >= 2 && distinctBandPrices.length >= 2) {
    const labeledBands = bands
      .map((band) => {
        const label = localizedField(band, 'labelFa', 'labelEn') || band.labelFa || band.labelEn
        return label ? { label, price: band.price } : null
      })
      .filter((row): row is { label: string; price: number } => row != null)
    if (labeledBands.length >= 2 && new Set(labeledBands.map((b) => b.price)).size >= 2) {
      for (const row of labeledBands) {
        notes.push(t('clubs.sessionRateBand', { label: row.label, price: toThousand(row.price) }))
      }
    } else {
      notes.push(t('clubs.sessionRateRangeNote', {
        from: toThousand(Math.min(...distinctBandPrices)),
        to: toThousand(Math.max(...distinctBandPrices)),
      }))
    }
  } else {
    const catalog = clubCatalogPriceRange(courts.value)
    const from = catalog.priceFrom ?? club.value.priceFrom
    const to = catalog.priceTo ?? club.value.priceTo
    if (from != null && to != null && from !== to) {
      notes.push(t('clubs.sessionRateRangeNote', {
        from: toThousand(from),
        to: toThousand(to),
      }))
    } else if (from != null || to != null) {
      notes.push(t('clubs.sessionRateSingle', {
        price: toThousand(from ?? to ?? 0),
      }))
    }
  }

  const minutes = club.value.defaultSessionDurationMinutes ?? 60
  notes.push(t('clubs.sessionDurationNote', { minutes: formatNumber(minutes) }))
  return notes
})

const confirmSlots = computed(() =>
  selectedSlots.value.map((slot) => {
    const courtId = slotCourtId(slot)
    const court = courts.value.find((c) => c.id === courtId)
    return {
      ...slot,
      date: slot.date || selectedDate.value,
      courtId,
      courtLabel: courtNumberLabel(courtId),
      courtPrice: court?.price,
      pricingJson: court?.pricingJson ?? null,
    }
  }),
)

/** Earliest basket day — equipment availability API is single-date (matches server primary). */
const confirmPrimaryDate = computed(() => basketDates.value[0] || selectedDate.value)

function openConfirmSheet() {
  // Prefer resolved free slots — orphan ids leave CTA enabled but open an empty sheet.
  if (!selectedSlots.value.length) return
  if (audienceBlocksBooker.value) {
    const gender = parseGender(user.value?.gender)
    const reason = firstAudienceBlockForCourtIds(
      basketCourtIds.value,
      audienceForBasketCourtId,
      gender,
    )
    let message = t('booking.errors.courtGenderRequired')
    if (reason === 'women_only') message = t('booking.errors.courtWomenOnly')
    else if (reason === 'men_only') message = t('booking.errors.courtMenOnly')
    else if (reason === 'gender_required') message = t('booking.errors.courtGenderRequired')
    waitlistFeedback.value = message
    waitlistFeedbackTone.value = 'error'
    return
  }
  if (!user.value) {
    resumeConfirmAfterAuth.value = true
    openLogin({
      returnTo: buildReturnTo(route.path, {
        date: confirmPrimaryDate.value,
        court: selectedCourtIdsForReturn.value || undefined,
        slots: selectedSlotIds.value.join(','),
      }),
      notice: t('booking.loginToConfirmNotice'),
      summary: [clubPageName.value, bookingSummary.value].filter(Boolean).join(' — '),
    })
    return
  }
  resumeConfirmAfterAuth.value = false
  waitlistSlotId.value = null
  waitlistFeedback.value = ''
  // Defer past the opening click so AppModal mounts after the gesture ends
  // (otherwise the same click can dismiss the sheet — dead «تایید و ادامه»).
  nextTick(() => {
    requestAnimationFrame(() => {
      confirmOpen.value = true
    })
  })
}

function onConfirmSuccess() {
  resumeConfirmAfterAuth.value = false
  confirmOpen.value = true
  waitlistSlotId.value = null
}

function onConfirmClose() {
  confirmOpen.value = false
  clearBasket()
  waitlistSlotId.value = null
}

async function onSlotConflict() {
  confirmOpen.value = false
  clearBasket()
  waitlistSlotId.value = null
  waitlistFeedback.value = ''
  await refreshSlots()
}

const mapEmbedSrc = computed(() => {
  const currentClub = club.value
  if (!currentClub) return ''
  const coords = currentClub.coordinates
  if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
    const pad = 0.012
    return `https://www.openstreetmap.org/export/embed.html?bbox=${coords.lng - pad}%2C${coords.lat - pad}%2C${coords.lng + pad}%2C${coords.lat + pad}&layer=mapnik&marker=${coords.lat}%2C${coords.lng}`
  }
  const address = localizedField(currentClub, 'addressFa', 'addressEn')
  const query = [address, currentClub.district, currentClub.city].filter(Boolean).join('، ')
  if (!query) return ''
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&output=embed`
})

const osmLink = computed(() => {
  const coords = club.value?.coordinates
  if (coords) {
    return `https://www.openstreetmap.org/?mlat=${coords.lat}&mlon=${coords.lng}#map=16/${coords.lat}/${coords.lng}`
  }
  const address = club.value
    ? localizedField(club.value, 'addressFa', 'addressEn') || club.value.city
    : ''
  if (!address) return ''
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(address)}`
})

/* ── Gallery ── */
function nextGallery() {
  gallerySlide.value = (gallerySlide.value + 1) % gallerySlides.value.length
}
function prevGallery() {
  gallerySlide.value = (gallerySlide.value - 1 + gallerySlides.value.length) % gallerySlides.value.length
}

const { onPointerDown: onGalleryPointerDown, onPointerUp: onGalleryPointerUp } = useSwipePager(
  gallerySlide,
  () => gallerySlides.value.length,
)

/* ── Calendar (sharp, clubs-detail only) ── */
const viewYear = ref(1404)
const viewMonth = ref(1)
const PERSIAN_WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] as const

function syncCalFromDate() {
  const j = isoToJalaali(selectedDate.value || today())
  viewYear.value = j.jy
  viewMonth.value = j.jm
}
watch(selectedDate, syncCalFromDate, { immediate: true })

const monthLabel = computed(() => `${PERSIAN_MONTHS[viewMonth.value - 1] ?? ''} ${formatYear(viewYear.value)}`)

const calendarCells = computed(() => {
  const daysInMonth = jalaaliDaysInMonth(viewYear.value, viewMonth.value)
  const [gy, gm, gd] = jalaaliToIso(viewYear.value, viewMonth.value, 1).split('-').map(Number)
  const weekday = new Date(gy ?? 0, (gm ?? 1) - 1, gd ?? 1).getDay()
  const leadingBlanks = (weekday + 1) % 7
  const cells: Array<{ day: number | null; iso: string | null }> = []
  for (let i = 0; i < leadingBlanks; i++) cells.push({ day: null, iso: null })
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ day, iso: jalaaliToIso(viewYear.value, viewMonth.value, day) })
  }
  return cells
})

function prevMonth() {
  if (viewMonth.value === 1) {
    viewMonth.value = 12
    viewYear.value -= 1
    return
  }
  viewMonth.value -= 1
}
function nextMonth() {
  if (viewMonth.value === 12) {
    viewMonth.value = 1
    viewYear.value += 1
    return
  }
  viewMonth.value += 1
}

const showFullCalendar = ref(false)
const compactDays = computed(() => {
  const current = today()
  const offset = Math.max(0, daysBetweenCalendarDates(current, selectedDate.value || current))
  const start = Math.floor(offset / 7) * 7
  return Array.from({ length: 7 }, (_, index) => addDaysToIsoDate(current, start + index))
    .filter(iso => !isCalendarDayClosed(iso))
    .map(iso => {
      const j = isoToJalaali(iso)
      return { day: j.jd, iso, month: PERSIAN_MONTHS[j.jm - 1] ?? '' }
    })
})

function selectDay(iso: string) {
  if (isCalendarDayClosed(iso)) return
  selectedDate.value = iso
  dateFallbackNotice.value = false
}

watch(
  () => [club.value?.bookingHorizonDays, selectedDate.value] as const,
  () => {
    if (selectedDate.value && isCalendarDayClosed(selectedDate.value)) {
      selectedDate.value = today()
      dateFallbackNotice.value = true
    }
  },
  { immediate: true },
)

function slotRules(slot: ClubSlot) {
  const court = courts.value.find(item => item.id === slotCourtId(slot))
  return courtSlotRules(court || {}, courtAudienceOf(court), slot.date || selectedDate.value, slot.startTime)
}

function audienceLabel(audience: CourtAudience) {
  if (audience === 'WOMEN') return 'بانوان'
  if (audience === 'MEN') return 'آقایان'
  return 'بانوان و آقایان'
}

const courtRuleLines = computed(() => parseCourtRules(selectedCourtDescription.value))

const dailyAudienceNotice = computed(() => {
  const court = selectedCourt.value
  if (!court) return ''
  const base = courtAudienceOf(court)
  const rules = courtSlotRules(court, base, selectedDate.value, '00:00')
  if (!rules.hasException) return audienceWarnText.value
  const exceptions = courtSlots.value.filter(slot => slotRules(slot).exception)
  if (!exceptions.length) return audienceWarnText.value
  const first = exceptions[0]!
  const last = exceptions[exceptions.length - 1]!
  const exceptionAudience = slotRules(first).audience
  return `در روز انتخاب‌شده، سانس‌های ${formatTimeLabel(first.startTime)} تا ${formatTimeLabel(last.endTime || last.startTime)} مختص ${audienceLabel(exceptionAudience)} است و سایر سانس‌ها برای ${audienceLabel(base)} در نظر گرفته شده است.`
})

const paymentMethodsText = computed(() => {
  const methods = onlineEnabled.value ? ['پرداخت آنلاین'] : []
  methods.push('کیف پول (در صورت داشتن اعتبار)')
  if (!onlineEnabled.value || club.value?.allowCashAtClub) methods.push('پرداخت در باشگاه')
  return methods.join('، ')
})

const cancellationText = computed(() => {
  const hours = Math.max(0, Number(club.value?.cancellationWindowHours ?? 0))
  if (hours <= 0) return 'لغو رزرو تا پیش از شروع سانس امکان‌پذیر است.'
  return `لغو رزرو حداکثر تا ${formatNumber(hours)} ساعت پیش از شروع سانس امکان‌پذیر است.`
})

function calendarDayAria(cell: { day: number | null; iso: string | null }) {
  if (!cell.iso || cell.day == null) return undefined
  const weekday = formatWeekday(cell.iso, 'long')
  const j = isoToJalaali(cell.iso)
  const dateLabel = `${formatNumber(cell.day)} ${PERSIAN_MONTHS[j.jm - 1] ?? ''} ${weekday}`
  if (isCalendarDayClosed(cell.iso)) return t('clubs.calendarDayDisabled', { date: dateLabel })
  if (cell.iso === selectedDate.value) return t('clubs.calendarDaySelected', { date: dateLabel })
  if (dayHasBasket(cell.iso)) return t('clubs.calendarDayBasket', { date: dateLabel })
  return t('clubs.calendarDaySelectable', { date: dateLabel })
}

function baseSlotAriaLabel(slot: ClubSlot) {
  const time = formatTimeLabel(slot.startTime || '')
  if (isSlotSelected(slot.id)) return t('clubs.slotAriaSelected', { time })
  if (waitlistSlotId.value === slot.id) return t('clubs.slotAriaWaitlist', { time })
  if (isSlotBooked(slot)) return t('clubs.slotAriaBooked', { time })
  if (isSlotUncertain(slot)) return t('clubs.slotAriaUncertain', { time })
  if (isSlotSuspected(slot)) {
    return club.value?.phone
      ? t('clubs.slotAriaSuspectedCall', { time })
      : t('clubs.slotAriaUnavailable', { time })
  }
  const price = slotPriceLabel(slot)
  if (price) return t('clubs.slotAriaFreePrice', { time, price })
  return t('clubs.slotAriaFree', { time })
}

function slotAriaLabel(slot: ClubSlot) {
  const rules = slotRules(slot)
  return [
    baseSlotAriaLabel(slot),
    rules.actualStart ? `شروع ${formatTimeLabel(rules.actualStart)}` : '',
    rules.hasException ? audienceLabel(rules.audience) : '',
  ].filter(Boolean).join('، ')
}

const clubPageName = computed(() =>
  club.value ? localizedField(club.value, 'nameFa', 'nameEn') : '',
)

const siteBase = computed(() => String(config.public.siteUrl || '').replace(/\/$/, '') || 'https://inboxs.ir')

const defaultOgImage = computed(() => `${siteBase.value}/hero/tennis-court.jpg`)

const clubSeoTitle = computed(() => {
  if (!club.value && error.value?.statusCode === 404) return `${t('clubs.notFoundTitle')} | اینباکس`
  if (!club.value || !clubPageName.value) return t('clubs.seoTitle')
  if (isListOnlyListing.value) {
    return t('clubs.seoTitleListOnly', { name: [clubPageName.value, club.value.city].filter(Boolean).join(' ') })
  }
  return t('clubs.seoTitleClub', {
    sport: sportSeoLabel.value,
    name: clubPageName.value,
    city: club.value.city || 'تهران',
  })
})

const clubSeoDescription = computed(() => {
  if (!club.value) return t('home.seoDescription')
  if (isListOnlyListing.value) {
    return t('clubs.seoDescriptionListOnly', { name: clubPageName.value })
  }
  return t('clubs.seoDescription', {
    name: clubPageName.value,
    location: locationLine.value || club.value.city || 'تهران',
    sport: sportSeoLabel.value,
  })
})

const clubCanonicalUrl = computed(() => {
  if (!club.value) return ''
  return `${siteBase.value}${localePath(`/clubs/${slug}`)}`
})

const clubOgImage = computed(() => {
  const image = club.value?.image || activeGallery.value
  if (!image) return defaultOgImage.value
  if (image.startsWith('http://') || image.startsWith('https://')) return image
  return `${siteBase.value}${image.startsWith('/') ? image : `/${image}`}`
})

/** Localized sport names for JSON-LD + citation copy (پدل/تنیس only when courts say so). */
const clubSportNames = computed(() => {
  if (!club.value) return [] as string[]
  return [...new Set(
    (club.value.courts || [])
      .map((court) => {
        if (court.sport?.slug === 'padel') return t('clubs.sportPadel')
        if (court.sport?.slug === 'tennis') return t('clubs.sportTennis')
        return ''
      })
      .filter(Boolean),
  )]
})

const clubAmenityNames = computed(() =>
  (club.value?.amenities || []).map((item) => amenityLabel(item)),
)

/** Crawlable FA prose + FAQs for Google snippets and AI citations — real fields only. */
const clubCitationCopy = computed(() => {
  if (!club.value || !clubPageName.value || !clubCanonicalUrl.value) return null
  return buildClubCitationCopy({
    name: clubPageName.value,
    city: club.value.city,
    district: club.value.district,
    address: localizedField(club.value, 'addressFa', 'addressEn') || null,
    sports: clubSportNames.value,
    amenities: clubAmenityNames.value,
    openHour: club.value.openHour,
    closeHour: club.value.closeHour,
    priceFrom: club.value.priceFrom,
    priceTo: club.value.priceTo,
    descriptionFa: club.value.descriptionFa,
    pageUrl: clubCanonicalUrl.value,
    listOnly: isListOnlyListing.value,
    listProvince: club.value.listProvince,
    ...(isListOnlyListing.value && club.value.listSportSlug
      ? { sports: [club.value.listSportSlug === 'padel' ? t('clubs.sportPadel') : t('clubs.sportTennis')] }
      : {}),
  })
})

useSeoMeta({
  title: () => clubSeoTitle.value,
  description: () => clubSeoDescription.value,
  ogTitle: () => clubSeoTitle.value,
  ogDescription: () => clubSeoDescription.value,
  ogImage: () => clubOgImage.value,
  ogUrl: () => clubCanonicalUrl.value || undefined,
  ogType: 'website',
  twitterCard: 'summary_large_image',
  twitterImage: () => clubOgImage.value,
  robots: () => (club.value?.isUnlisted || (!club.value && error.value) ? 'noindex' : undefined),
})

useHead(() => {
  const head: { link?: Array<{ rel: string; href: string }>; script?: Array<{ type: string; innerHTML: string }> } = {}
  if (clubCanonicalUrl.value) {
    head.link = [{ rel: 'canonical', href: clubCanonicalUrl.value }]
  }
  if (club.value && clubPageName.value) {
    const address = localizedField(club.value, 'addressFa', 'addressEn') || club.value.city || ''
    const description = localizedField(club.value, 'descriptionFa', 'descriptionEn')
    const coords = club.value.coordinates
    const summary = club.value.reviewSummary
    const scripts: Array<{ type: string; innerHTML: string }> = []
    const jsonLd = buildClubSportsActivityLocationJsonLd({
      name: clubPageName.value,
      url: clubCanonicalUrl.value || undefined,
      image: clubOgImage.value || undefined,
      description,
      telephone: club.value.phone,
      city: club.value.city,
      streetAddress: address || undefined,
      lat: coords?.lat,
      lng: coords?.lng,
      openHour: club.value.openHour,
      closeHour: club.value.closeHour,
      priceFrom: club.value.priceFrom,
      priceTo: club.value.priceTo,
      sports: clubSportNames.value,
      amenities: clubAmenityNames.value,
      aggregateRating:
        summary?.count && summary.average != null && summary.average > 0
          ? { ratingValue: summary.average, reviewCount: summary.count }
          : null,
    })
    // Escape `<` so club name/address cannot break out of the LD+JSON script tag.
    scripts.push({ type: 'application/ld+json', innerHTML: serializeJsonLd(jsonLd) })

    const faqJsonLd = clubCitationCopy.value
      ? buildClubFaqPageJsonLd(clubCitationCopy.value.faqs, {
          url: clubCanonicalUrl.value || undefined,
        })
      : null
    if (faqJsonLd) {
      scripts.push({ type: 'application/ld+json', innerHTML: serializeJsonLd(faqJsonLd) })
    }
    head.script = scripts
  }
  return head
})

function toggleSlot(slot: ClubSlot) {
  if (isSlotBooked(slot)) {
    if (!waitlistEnabled.value) return
    clearBasket()
    waitlistFeedback.value = ''
    waitlistSlotId.value = waitlistSlotId.value === slot.id ? null : slot.id
    return
  }
  // External suspected (مشکوک / تماس بگیرید): hard-lock — call club, no Inboxs reserve.
  if (isSlotLocked(slot)) {
    onLockedSlotTap(slot)
    return
  }
  waitlistSlotId.value = null
  waitlistFeedback.value = ''
  // Always include the slot's court + focused court so an empty chip selection
  // cannot no-op toggleHourOnCourts (selection looks dead, CTA stays disabled).
  const slotCourt = slotCourtId(slot)
  if (slotCourt && focusedCourtId.value !== slotCourt) {
    focusedCourtId.value = slotCourt
  }
  const applyCourtIds = uniqueOrdered(
    [...selectedCourtIds.value, focusedCourtId.value, slotCourt].filter((id): id is string => Boolean(id)),
  )
  if (!selectedCourtIds.value.length && slotCourt) {
    selectedCourtIds.value = [slotCourt]
  }
  // Only current-day slots participate in hour toggle so other days keep their picks.
  selectedSlotIds.value = toggleHourOnCourts({
    selectedSlotIds: selectedSlotIds.value,
    selectedCourtIds: applyCourtIds,
    startTime: slot.startTime,
    // Exclude suspected so multi-court hour apply cannot add EXTERNAL_BUSY hours.
    slots: allSlots.value.filter((s) => !isSlotLocked(s)),
    clickedSlotId: slot.id,
  })
  syncBasketFromKnown(allSlots.value)
}

async function joinCourtWaitlist() {
  const slot = courtSlots.value.find((s) => s.id === waitlistSlotId.value)
  if (!slot || !club.value) return
  if (!user.value) {
    openLogin({
      returnTo: route.fullPath,
      notice: t('booking.loginToConfirmNotice'),
    })
    return
  }
  joiningWaitlist.value = true
  waitlistFeedback.value = ''
  try {
    await $fetch('/api/waitlist', {
      method: 'POST',
      body: {
        clubSlug: slug,
        courtId: focusedCourtId.value || slot.courtId || slot.court?.id,
        date: selectedDate.value,
        startTime: slot.startTime,
        endTime: slot.endTime || slot.startTime,
        guestName: user.value.name,
        guestMobile: user.value.phone,
      },
    })
    waitlistFeedbackTone.value = 'success'
    waitlistFeedback.value = t('booking.waitlistJoined')
    waitlistSlotId.value = null
  }
  catch (err: unknown) {
    waitlistFeedbackTone.value = 'error'
    waitlistFeedback.value = fetchErrorMessage(err, t('booking.actionFailed'))
  }
  finally {
    joiningWaitlist.value = false
  }
}

function amenityLabel(item: string) {
  const key = `clubs.amenityOptions.${item}`
  return te(key) ? t(key) : item
}

async function shareClub() {
  if (!import.meta.client || !club.value) return
  const url = window.location.href
  const title = localizedField(club.value, 'nameFa', 'nameEn')
  try {
    if (navigator.share) {
      await navigator.share({ title, url })
      return
    }
  } catch {
    // fall through to clipboard
  }
  try {
    await navigator.clipboard.writeText(url)
  } catch {
    // ignore
  }
}
</script>

<template>
  <div v-if="showClubPending" class="tail-page-enter">
    <AppVenusSpinner :label="t('common.loading')" />
  </div>
  <div v-else-if="error || !club" class="space-y-4">
    <CanvaPublicChrome back-to="/clubs" hide-role-switch />
    <div class="canva-result-sheet mx-auto max-w-sm space-y-4 p-6 text-center">
      <p class="text-lg font-bold text-brand-navy">{{ t('clubs.notFoundTitle') }}</p>
      <p class="text-sm text-brand-gray-600">{{ t('clubs.notFoundBody') }}</p>
      <NuxtLink :to="localePath('/clubs')" class="canva-cta inline-flex w-full justify-center">
        {{ t('clubs.notFoundCta') }}
      </NuxtLink>
    </div>
  </div>
  <div v-else-if="club" class="tail-page-enter space-y-3">
    <CanvaPublicChrome back-to="/clubs" hide-role-switch />
    <div class="canva-club-detail" :class="{ 'canva-club-detail--inactive': isListOnlyListing }">
      <!-- 1. Gallery: full-bleed, arrows, red active dots -->
      <section
        class="canva-club-gallery"
        @pointerdown="onGalleryPointerDown"
        @pointerup="onGalleryPointerUp"
      >
        <CanvaHeroImg
          :src="activeGallery"
          :alt="t('clubs.galleryImageAlt', {
            name: localizedField(club, 'nameFa', 'nameEn'),
            index: formatNumber(gallerySlide + 1),
            total: formatNumber(gallerySlides.length),
          })"
          img-class="canva-club-gallery-media"
          img-style="object-position: 50% 38%;"
          fetchpriority="high"
        />
        <button type="button" class="canva-club-gallery-arrow canva-club-gallery-arrow-start" :aria-label="'تصویر قبلی'" @click="prevGallery">
          <AppIcon name="chevron_right" size="md" />
        </button>
        <button type="button" class="canva-club-gallery-arrow canva-club-gallery-arrow-end" :aria-label="'تصویر بعدی'" @click="nextGallery">
          <AppIcon name="chevron_left" size="md" />
        </button>
        <div class="canva-club-gallery-dots">
          <button
            v-for="(_, index) in gallerySlides"
            :key="index"
            type="button"
            class="canva-hero-dot"
            :class="index === gallerySlide ? 'canva-hero-dot-active' : 'canva-hero-dot-idle'"
            :aria-label="t('common.carouselSlide', { current: formatNumber(index + 1), total: formatNumber(gallerySlides.length) })"
            :aria-current="index === gallerySlide ? 'true' : undefined"
            @click="gallerySlide = index"
          />
        </div>
      </section>

      <div class="canva-club-detail-intro">
        <!-- 2. Title RIGHT + favorite/share LEFT · meta · description -->
        <header class="canva-club-detail-head">
          <div class="canva-club-detail-head-copy">
            <h1 class="canva-club-detail-name">{{ localizedField(club, 'nameFa', 'nameEn') }}</h1>
            <p class="canva-club-detail-rating-line">
              <span v-if="locationLine">{{ locationLine }}</span>
              <span v-if="locationLine" class="text-brand-gray-300">|</span>
              <span>{{ sportLabel }}</span>
              <span v-if="ratingDisplay && ratingDisplay !== '—'" class="canva-court-card-rating !mt-0 text-brand-navy">
                {{ ratingDisplay }}
                <span class="canva-court-card-star" aria-hidden="true">★</span>
              </span>
            </p>
          </div>
          <div class="canva-club-detail-icon-actions">
            <button
              type="button"
              class="canva-club-detail-icon-btn"
              :aria-label="favorited ? t('athlete.removeFavorite') : t('athlete.addFavorite')"
              @click="toggleFavorite(club.id)"
            >
              <AppIcon name="favorite" size="md" :filled="favorited" />
            </button>
            <button type="button" class="canva-club-detail-icon-btn" :aria-label="t('clubs.share')" @click="shareClub">
              <AppIcon name="share" size="md" />
            </button>
          </div>
        </header>

        <div
          v-if="!isListOnlyListing && (localizedField(club, 'addressFa', 'addressEn') || club.phone)"
          class="flex flex-wrap items-center gap-x-4 gap-y-2 text-start text-sm leading-6 text-[#2c2c2a]"
          data-testid="club-top-contact"
        >
          <a v-if="localizedField(club, 'addressFa', 'addressEn')" href="#club-location" class="inline-flex min-w-0 items-start gap-1 hover:underline">
            <span><b>آدرس: </b>{{ formatFaDigits(localizedField(club, 'addressFa', 'addressEn')) }}</span>
          </a>
          <a v-if="club.phone" :href="`tel:${club.phone}`" class="inline-flex min-h-9 items-center gap-1 font-bold text-[#C41E1E]">
            <span>تماس:</span>
            <bdi dir="ltr" class="tabular-nums">{{ formatPhone(club.phone) }}</bdi>
          </a>
        </div>

        <p
          v-if="localizedField(club, 'descriptionFa', 'descriptionEn') && !(isListOnlyListing && /^(تنیس|پدل|tennis|padel)\s*·\s*[^·]+$/i.test(localizedField(club, 'descriptionFa', 'descriptionEn').trim()))"
          class="canva-club-detail-desc"
        >
          {{ localizedField(club, 'descriptionFa', 'descriptionEn') }}
        </p>

        <!-- 3. Amenities — rectangular chips, right-grouped -->
        <section v-if="club.amenities?.length" class="canva-club-detail-section">
          <h2 class="canva-club-detail-section-title">{{ t('clubs.amenities') }}</h2>
          <div class="canva-clubs-chip-row flex-wrap">
            <span
              v-for="item in club.amenities"
              :key="item"
              class="canva-chip canva-clubs-chip-idle"
            >{{ amenityLabel(item) }}</span>
          </div>
        </section>

        <ClubDiscountPrograms v-if="!isListOnlyListing" :club-id="club.id" :club-slug="club.slug" />

        <section v-if="isListOnlyListing" class="canva-club-detail-section space-y-3">
          <p class="text-sm font-bold text-brand-primary">{{ t('clubs.listOnlyBadge') }}</p>
          <h2 class="canva-club-detail-section-title">{{ t('clubs.listOnlyTitle') }}</h2>
          <p class="canva-club-detail-desc">{{ t('clubs.listOnlyBody') }}</p>
          <div v-if="localizedField(club, 'addressFa', 'addressEn')" class="text-start">
            <p class="text-xs font-bold text-brand-gray-600">{{ t('clubs.addressLabel') }}</p>
            <p class="text-sm leading-relaxed text-brand-navy">
              <bdi>{{ localizedField(club, 'addressFa', 'addressEn') }}</bdi>
            </p>
          </div>
          <div v-if="club.phone" class="text-start">
            <p class="text-xs font-bold text-brand-gray-600">{{ t('clubs.contactLabel') }}</p>
            <a class="canva-club-detail-link text-sm" :href="`tel:${club.phone}`"><bdi dir="ltr">{{ formatPhone(club.phone) }}</bdi></a>
          </div>
          <NuxtLink
            :to="localePath({ path: '/clubs', query: { bookable: '1' } })"
            class="canva-gate-btn-primary inline-flex"
          >
            {{ t('clubs.showAllBookable') }}
          </NuxtLink>
        </section>

        <!-- HTML prototype: coaches on club (API coaches[]; empty = omit) -->
        <section v-if="club.coaches?.length" class="canva-club-detail-section">
          <h2 class="canva-club-detail-section-title">{{ t('clubs.clubCoaches') }}</h2>
          <div class="canva-club-coach-list">
            <NuxtLink
              v-for="coach in club.coaches"
              :key="coach.id"
              :to="localePath(`/coaches/${coach.id}`)"
              class="canva-club-coach-row"
            >
              <span class="canva-club-coach-copy">
                <span class="canva-club-coach-name">{{ localizedField(coach, 'nameFa', 'nameEn') }}</span>
                <span
                  v-if="localizedField(coach, 'headlineFa', 'headlineEn')"
                  class="canva-club-coach-meta"
                >{{ localizedField(coach, 'headlineFa', 'headlineEn') }}</span>
              </span>
              <span
                v-if="coach.rating != null && coach.rating > 0"
                class="canva-club-coach-rating tabular-nums"
              >
                {{ formatNumber(coach.rating) }}
                <span class="canva-court-card-star" aria-hidden="true">★</span>
              </span>
            </NuxtLink>
          </div>
        </section>

        <!-- HTML prototype: rules from policiesJson (empty = omit) -->
        <section v-if="club.policies?.length" class="canva-club-detail-section">
          <h2 class="canva-club-detail-section-title">{{ t('clubs.policies') }}</h2>
          <ul class="canva-club-policy-list">
            <li v-for="(policy, idx) in club.policies" :key="idx" class="canva-club-policy-item">
              <p class="canva-club-policy-title">
                {{ localizedField(policy, 'titleFa', 'titleEn') || policy.title }}
              </p>
              <p class="canva-club-detail-desc">
                {{ localizedField(policy, 'bodyFa', 'bodyEn') || policy.body }}
              </p>
            </li>
          </ul>
        </section>
      </div>

        <!-- 4. Booking widget: legend + courts + calendar/slots + square CTA -->
        <section v-if="!isListOnlyListing" class="canva-club-detail-section canva-club-detail-book">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 class="canva-club-detail-section-title mb-0">{{ t('clubs.selectDateTime') }}</h2>
            <NuxtLink
              v-if="showOpenMatchClubCta"
              :to="localePath({ path: '/athlete/open-match/new', query: { club: slug } })"
              class="border border-brand-primary bg-white px-3 py-2 text-sm font-bold text-brand-primary"
            >
              {{ t('openMatch.createCta') }}
            </NuxtLink>
          </div>

          <div v-if="dateFallbackNotice" role="status" class="mb-3 border border-[#b68a3b] bg-[#f3e9d3] p-3 text-start text-sm leading-6 text-[#2c2c2a]" data-testid="club-date-fallback">
            تاریخ درخواستی گذشته یا خارج از بازه رزرو است. سانس‌های امروز نمایش داده می‌شود.
          </div>

          <!-- Canva (3): calendar RIGHT · court nums + slots LEFT -->
          <div class="canva-club-book">
            <div class="canva-club-book-cal">
              <div v-if="!showFullCalendar" class="club-compact-days" role="group" aria-label="انتخاب روز" data-testid="club-compact-days">
                <button
                  v-for="cell in compactDays"
                  :key="cell.iso"
                  type="button"
                  class="club-compact-day"
                  :class="{
                    'club-compact-day-active': cell.iso === selectedDate,
                    'club-compact-day-basket': dayHasBasket(cell.iso) && cell.iso !== selectedDate,
                  }"
                  :aria-label="calendarDayAria(cell)"
                  :aria-current="cell.iso === selectedDate ? 'date' : undefined"
                  @click="selectDay(cell.iso)"
                >
                  <span>{{ cell.iso === today() ? 'امروز' : formatWeekday(cell.iso) }}</span>
                  <b class="tabular-nums">{{ formatNumber(cell.day) }}</b>
                  <span>{{ cell.month }}</span>
                </button>
              </div>
              <div id="club-full-calendar" v-show="showFullCalendar">
              <div class="canva-club-cal-nav">
                <button type="button" class="canva-club-cal-nav-btn" :aria-label="t('calendar.prevMonth')" @click="prevMonth">
                  <AppIcon name="chevron_right" size="sm" />
                </button>
                <p class="canva-club-cal-month">{{ monthLabel }}</p>
                <button type="button" class="canva-club-cal-nav-btn" :aria-label="t('calendar.nextMonth')" @click="nextMonth">
                  <AppIcon name="chevron_left" size="sm" />
                </button>
              </div>
              <div class="canva-club-cal-weekdays">
                <span v-for="wd in PERSIAN_WEEKDAYS" :key="wd">{{ wd }}</span>
              </div>
              <div class="canva-club-cal-grid">
                <template v-for="(cell, index) in calendarCells" :key="index">
                  <button
                    v-if="cell.day && cell.iso"
                    type="button"
                    class="canva-club-cal-day"
                    :class="{
                      'canva-club-cal-day-active': cell.iso === selectedDate,
                      'canva-club-cal-day-basket': dayHasBasket(cell.iso) && cell.iso !== selectedDate,
                      'canva-club-cal-day-disabled': isCalendarDayClosed(cell.iso),
                    }"
                    :disabled="isCalendarDayClosed(cell.iso)"
                    :aria-label="calendarDayAria(cell)"
                    :aria-current="cell.iso === selectedDate ? 'date' : undefined"
                    @click="selectDay(cell.iso!)"
                  >
                    {{ formatNumber(cell.day) }}
                  </button>
                  <span v-else class="canva-club-cal-day canva-club-cal-day-empty" />
                </template>
              </div>
              </div>
              <button
                type="button"
                class="mt-2 inline-flex min-h-9 items-center gap-1 text-xs font-bold text-[#2c2c2a] underline underline-offset-4"
                :aria-expanded="showFullCalendar"
                aria-controls="club-full-calendar"
                data-testid="club-full-calendar-toggle"
                @click="showFullCalendar = !showFullCalendar"
              >
                {{ showFullCalendar ? 'نمایش هفتگی' : 'نمایش تقویم ماهانه' }}
              </button>
            </div>

            <div class="canva-club-book-slots">
              <p class="canva-club-book-slots-label">{{ t('clubs.selectCourt') }}</p>
              <div class="canva-clubs-chip-row canva-club-court-list mb-2 flex-wrap">
                <button
                  v-for="(court, idx) in courts"
                  :key="court.id"
                  type="button"
                  class="canva-club-court-num"
                  :class="{
                    'canva-club-court-num-active': isCourtChipActive(court.id),
                    'canva-club-court-num-target': isCourtChipTargeted(court.id),
                    'canva-club-court-num-focus': focusedCourtId === court.id
                      && !isCourtChipActive(court.id)
                      && !isCourtChipTargeted(court.id),
                  }"
                  :aria-label="courtChipLabel(court, idx)"
                  :aria-pressed="courtHasChipSelection(court.id)"
                  :aria-current="focusedCourtId === court.id ? 'true' : undefined"
                  @click="toggleCourt(court.id)"
                >
                  <b class="canva-club-court-box">{{ formatNumber(courtDisplayNumber({ nameFa: court.nameFa || '', nameEn: court.nameEn }, idx)) }}</b>
                  <span class="canva-club-court-name">{{ localizedField(court as Record<string, unknown>, 'nameFa', 'nameEn') || court.nameFa }}<template v-if="court.sport?.nameFa"> · {{ localizedField(court.sport as Record<string, unknown>, 'nameFa', 'nameEn') || court.sport.nameFa }}</template></span>
                  <span
                    v-if="courtAudienceTag(court)"
                    class="canva-court-audience-tag"
                    :class="`canva-court-audience-${courtAudienceDisplayKey(courtAudienceOf(court))}`"
                  >{{ courtAudienceTag(court) }}</span>
                </button>
              </div>
              <p
                v-if="dailyAudienceNotice"
                class="canva-club-audience-warn mb-2 text-start"
                role="status"
              >
                {{ dailyAudienceNotice }}
              </p>
              <p
                v-if="selectedCourtIds.length > 1 || courtIdsFromSlots(selectedSlots).length > 1"
                class="mb-2 text-start text-[11px] leading-snug text-brand-gray-600"
              >
                {{ t('clubs.multiCourtTimeHint') }}
              </p>
              <div class="canva-club-slot-grid">
                <div v-if="showSlotsPending" class="col-span-full flex justify-center py-8" role="status">
                  <AppVenusSpinner size="sm" :label="t('common.loading')" compact />
                </div>
                <div v-else-if="slotsError" class="col-span-full space-y-3 py-8 text-center text-sm text-red-700" role="alert">
                  <p>{{ t('common.error') }}</p>
                  <button type="button" class="btn-secondary" @click="refreshSlots">{{ t('common.retry') }}</button>
                </div>
                <button
                  v-else
                  v-for="slot in courtSlots"
                  :key="slot.id"
                  type="button"
                  class="canva-club-slot"
                  :class="{
                    'canva-club-slot-booked': isSlotBooked(slot) && waitlistSlotId !== slot.id,
                    'canva-club-slot-suspected': !isSlotBooked(slot) && isSlotSuspected(slot),
                    'canva-club-slot-uncertain': !isSlotBooked(slot) && isSlotUncertain(slot),
                    'canva-club-slot-active': isSlotSelected(slot.id) || waitlistSlotId === slot.id,
                    'canva-club-slot-tod': isSlotTodPreferred(slot) && !isSlotSelected(slot.id),
                  }"
                  :disabled="(isSlotBooked(slot) && !waitlistEnabled)
                    || isSlotUncertain(slot)
                    || (isSlotSuspected(slot) && !club?.phone)"
                  :aria-label="slotAriaLabel(slot)"
                  :aria-pressed="isSlotSelected(slot.id) || waitlistSlotId === slot.id"
                  @click="toggleSlot(slot)"
                >
                  {{ formatTimeLabel(slot.startTime) }}
                  <span v-if="slotRules(slot).actualStart" class="club-slot-rule tabular-nums">
                    شروع <bdi dir="ltr">{{ formatTimeLabel(slotRules(slot).actualStart) }}</bdi>
                  </span>
                  <span v-if="slotRules(slot).hasException" class="club-slot-rule">
                    {{ audienceLabel(slotRules(slot).audience) }}
                  </span>
                  <span
                    v-if="!isSlotBooked(slot) && isSlotUncertain(slot)"
                    class="canva-club-slot-suspected-label"
                  >
                    {{ t('clubs.slotUncertainLabel') }}
                  </span>
                  <span
                    v-else-if="!isSlotBooked(slot) && isSlotSuspected(slot)"
                    class="canva-club-slot-suspected-label"
                  >
                    {{ club?.phone ? t('clubs.slotSuspectedLabel') : t('clubs.slotUnavailableLabel') }}
                  </span>
                  <span
                    v-else-if="!isSlotBooked(slot) && slotPriceLabel(slot)"
                    class="canva-club-slot-price"
                  >
                    {{ t('clubs.slotPriceShort', { price: slotPriceLabel(slot) }) }}
                  </span>
                </button>
                <div
                  v-if="!showSlotsPending && !slotsPending && !slotsError && !courtSlots.length"
                  class="canva-club-detail-desc col-span-full w-full space-y-2"
                  role="status"
                  data-testid="club-no-slots"
                >
                  <p>{{ t('clubs.noSlotsForDay') }}</p>
                  <button type="button" class="min-h-9 text-sm font-bold text-[#C41E1E] underline" @click="showFullCalendar = true">
                    انتخاب روز دیگر
                  </button>
                </div>
              </div>
          <div class="canva-club-slot-legend mt-3" role="list">
            <span class="canva-club-legend-item" role="listitem">
              <span class="canva-club-legend-swatch canva-club-legend-booked" aria-hidden="true" />
              {{ t('clubs.slotLegendBooked') }}
            </span>
            <span class="canva-club-legend-item" role="listitem">
              <span class="canva-club-legend-swatch canva-club-legend-selected" aria-hidden="true" />
              {{ t('clubs.slotLegendSelected') }}
            </span>
            <span class="canva-club-legend-item" role="listitem">
              <span class="canva-club-legend-swatch canva-club-legend-free" aria-hidden="true" />
              {{ t('clubs.slotLegendFree') }}
            </span>
            <span v-if="externalSuspectedEnabled && courtSlots.some(slot => !isSlotBooked(slot) && isSlotSuspected(slot))" class="canva-club-legend-item" role="listitem">
              <span class="canva-club-legend-swatch canva-club-legend-suspected" aria-hidden="true" />
              {{ club?.phone ? t('clubs.slotLegendSuspected') : t('clubs.slotLegendUnavailable') }}
            </span>
            <span v-if="externalSuspectedEnabled && courtSlots.some(slot => !isSlotBooked(slot) && isSlotUncertain(slot))" class="canva-club-legend-item" role="listitem">
              <span class="canva-club-legend-swatch canva-club-legend-uncertain" aria-hidden="true" />
              {{ t('clubs.slotLegendUncertain') }}
            </span>
          </div>

              <p
                v-if="waitlistEnabled && courtSlots.some((s) => isSlotBooked(s))"
                class="mt-2 text-[11px] leading-snug text-brand-gray-600"
              >
                {{ t('booking.waitlistHint') }}
              </p>
              <ul v-if="pricingFootnotes.length" class="mt-2 space-y-0.5 text-[11px] leading-snug text-brand-gray-600">
                <li v-for="(note, idx) in pricingFootnotes" :key="idx">{{ note }}</li>
              </ul>
              <div
                v-if="selectedCourtDescription"
                class="mt-3 text-start"
                data-testid="court-description"
              >
                <p class="mb-1 text-xs font-bold text-brand-gray-600">{{ t('clubs.courtDescriptionTitle') }}</p>
                <div class="space-y-1 text-sm leading-relaxed text-brand-navy">
                  <p
                    v-for="(line, index) in courtRuleLines"
                    :key="index"
                    :class="{ 'font-bold': line.kind === 'heading', 'flex items-start gap-1.5': line.kind === 'item' }"
                  >
                    <span v-if="line.kind === 'item'" class="shrink-0 tabular-nums">{{ formatFaDigits(line.marker) }}<template v-if="line.marker !== '•'">.</template></span>
                    <span><template v-for="(part, partIndex) in line.parts" :key="partIndex"><strong v-if="part.bold">{{ formatFaDigits(part.text) }}</strong><template v-else>{{ formatFaDigits(part.text) }}</template></template></span>
                  </p>
                </div>
              </div>
            </div>
          </div>

            <div class="mt-3 border border-[#2c2c2a]/10 bg-white p-3 text-start text-xs leading-6 text-[#2c2c2a]" data-testid="club-booking-terms">
              <p><b>روش پرداخت:</b> {{ paymentMethodsText }}</p>
              <p>
                <b>لغو رزرو:</b> {{ cancellationText }}
                <NuxtLink :to="localePath('/cancellation')" class="ms-1 font-bold text-[#C41E1E] underline">جزئیات</NuxtLink>
              </p>
            </div>

          <div class="canva-club-book-footer">
            <p
              v-if="waitlistFeedback"
              class="canva-club-book-summary"
              :class="waitlistFeedbackTone === 'success' ? 'text-brand-primary' : 'text-red-600'"
            >
              {{ waitlistFeedback }}
            </p>
            <p v-else-if="waitlistSlotId" class="canva-club-book-summary">{{ t('booking.waitlistSelectedHint') }}</p>
            <p v-else-if="bookingSummary" class="canva-club-book-summary text-start">{{ bookingSummary }}</p>
            <p v-else class="canva-club-book-summary text-start text-brand-gray-600">{{ t('clubs.selectSlotToContinue') }}</p>
            <button
              v-if="waitlistSlotId"
              type="button"
              class="canva-cta canva-club-book-cta"
              :disabled="joiningWaitlist"
              @click="joinCourtWaitlist"
            >
              {{ joiningWaitlist ? t('common.loading') : t('booking.joinWaitlist') }}
            </button>
            <button
              v-else
              type="button"
              class="canva-cta canva-club-book-cta"
              :disabled="!selectedSlots.length || audienceBlocksBooker"
              @click="openConfirmSheet"
            >
              {{ bookConfirmCtaLabel }}
            </button>
          </div>
        </section>

        <!-- 5. More info: address/contact RIGHT, map LEFT -->
        <section id="club-location" class="canva-club-detail-section canva-club-detail-more">
          <h2 class="canva-club-detail-section-title">{{ t('clubs.moreInfo') }}</h2>
          <div class="canva-club-more">
            <div class="canva-club-more-copy">
              <AppClubSocialLinks :club="club" />
              <button
                v-if="club?.id && canMessageClub"
                type="button"
                class="canva-gate-btn-secondary mt-2"
                :disabled="clubChatStarting"
                @click="openClubChat"
              >
                {{ t('chat.messageClub') }}
              </button>
              <p v-if="clubChatError" class="mt-1 text-xs text-brand-primary">{{ clubChatError }}</p>
            </div>
            <div class="canva-club-more-map">
              <iframe
                v-if="mapEmbedSrc"
                :src="mapEmbedSrc"
                :title="t('clubs.map')"
                class="canva-club-more-map-frame"
                loading="lazy"
                referrerpolicy="no-referrer-when-downgrade"
              />
              <a
                v-if="osmLink"
                class="canva-club-more-map-open mt-2"
                :href="osmLink"
                target="_blank"
                rel="noreferrer"
              >{{ t('clubs.openMap') }}</a>
              <div v-else class="canva-club-more-map-empty">{{ t('clubs.mapUnavailable') }}</div>
            </div>
          </div>
        </section>

        <ClubReviewsSection
          v-if="club"
          :slug="slug"
          :club-name="localizedField(club, 'nameFa', 'nameEn')"
          :review-summary="club.reviewSummary"
          :initial-reviews="club.testimonials || []"
          :can-submit="reviewEligibility?.code === 'eligible'"
          :eligibility-code="reviewEligibility?.code || null"
          :eligible-booking-id="reviewEligibility?.eligibleBookingId || null"
          @refreshed="onClubReviewsSubmitted"
        />

        <!-- 7. Crawlable FA citation copy + FAQ (Google + AI assistants) — real fields only -->
        <section
          v-if="clubCitationCopy"
          class="canva-club-detail-section canva-club-citation"
          :aria-label="isListOnlyListing ? 'اطلاعات باشگاه' : 'اطلاعات باشگاه برای رزرو'"
        >
          <p class="canva-club-detail-desc">{{ clubCitationCopy.intro }}</p>
          <div
            v-for="section in clubCitationCopy.sections"
            :key="section.heading"
            class="space-y-1"
          >
            <h2 class="canva-club-detail-section-title">{{ section.heading }}</h2>
            <p class="canva-club-detail-desc">{{ section.body }}</p>
          </div>
          <AppFaqAccordion
            :items="clubCitationCopy.faqs"
            heading-id="club-citation-faq-heading"
            :heading="clubCitationFaqHeading()"
            heading-level="h2"
          />
        </section>
    </div>

      <CourtBookingConfirmSheet
        :open="confirmOpen"
        :club-id="club.id"
        :club-name="localizedField(club, 'nameFa', 'nameEn')"
        :location-line="locationLine"
        :sport-label="sportLabel"
        :rating-display="ratingDisplay"
        :date="confirmPrimaryDate"
        :court-id="selectedCourtIdsForReturn || undefined"
        :court-label="selectedCourtLabel"
        :slots="confirmSlots"
        :audience-notices="confirmAudienceNotices"
        :bookable-equipment="bookableEquipment"
        :allow-cash-at-club="club.allowCashAtClub === true"
        @close="onConfirmClose"
        @success="onConfirmSuccess"
        @slot-conflict="onSlotConflict"
      />
  </div>
</template>

<style scoped>
/* SoT .mphone .mcld — square white dots, bottom center */
:deep(.canva-club-gallery-dots) {
  position: absolute;
  z-index: 2;
  bottom: 10px;
  left: 0;
  right: 0;
  display: flex;
  justify-content: center;
  gap: 6px;
}
:deep(.canva-club-gallery-dots .canva-hero-dot) {
  width: 8px;
  height: 8px;
  min-width: 8px;
  min-height: 8px;
  padding: 0;
  border-radius: 0;
}
:deep(.canva-club-gallery-dots .canva-hero-dot::after) {
  content: none;
}
:deep(.canva-club-gallery-dots .canva-hero-dot-active) {
  background: #fff;
}
:deep(.canva-club-gallery-dots .canva-hero-dot-idle) {
  background: #ffffff88;
}

.club-compact-days {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(48px, 1fr);
  gap: 4px;
  overflow-x: auto;
  padding-bottom: 4px;
}
.club-compact-day {
  display: flex;
  min-height: 68px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 6px 2px;
  border: 1px solid rgba(44, 44, 42, 0.15);
  border-radius: 0;
  background: #fff;
  color: #2c2c2a;
  font-size: 11px;
  line-height: 1.4;
  white-space: nowrap;
}
.club-compact-day b {
  font-size: 16px;
}
@media (max-width: 430px) {
  .club-compact-days {
    grid-auto-columns: minmax(0, 1fr);
    gap: 2px;
  }
  .club-compact-day {
    font-size: 9px;
    white-space: normal;
    text-align: center;
  }
}
.club-compact-day-active {
  background: #c41e1e;
  border-color: #c41e1e;
  color: #fff;
}
.club-compact-day-basket {
  background: #dcebe1;
  border-color: #2e7d4f;
}
.club-slot-rule {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  font-weight: 400;
  line-height: 1.3;
  color: inherit;
}

@media (min-width: 431px) {
  .canva-club-detail.canva-club-detail--inactive {
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
    grid-template-areas:
      "gallery intro"
      "more reviews"
      "citation citation" !important;
    grid-template-rows: auto auto auto !important;
  }
  .canva-club-detail--inactive .canva-club-more {
    flex-direction: column;
    align-items: stretch;
  }
  .canva-club-detail--inactive .canva-club-more-map {
    width: 100%;
  }
}
</style>
