<script setup lang="ts">
import {
  ALL_OWNER_PERMISSIONS,
  BASE_OWNER_PERMISSIONS,
  FINANCE_SUB_PERMISSIONS,
  defaultPermissionsForRole,
  parsePermissions,
  type OwnerPermission,
} from '#shared/ownerPermissions.ts'
import {
  BOOKING_HORIZON_OPTIONS,
  DEFAULT_BOOKING_HORIZON_DAYS,
  clampBookingHorizonDays,
} from '#shared/bookingHorizon.ts'
import { COURT_FACILITY_OPTIONS, DEFAULT_SESSION_DURATIONS, parseFacilitiesJson, parseSessionDurationsJson } from '#shared/courtFacilities.ts'
import { courtAudienceDisplayKey, parseCourtAudience } from '#shared/courtAudience.ts'
import { summarizeCourtPricing, type CourtPricingSummary } from '#shared/courtPricing.ts'
definePageMeta({ layout: 'dashboard-owner', middleware: ['auth', 'role'], role: 'CLUB_ADMIN', ssr: false })

interface OwnerSettingsClubMedia {
  id: string
  url: string
}

interface OwnerSettingsClub {
  id: string
  slug?: string
  nameFa: string
  nameEn: string
  city: string
  district?: string | null
  addressFa: string
  addressEn?: string | null
  lat?: number | null
  lng?: number | null
  phone?: string | null
  receiptPhone?: string | null
  bookingNotifyPhone?: string | null
  whatsapp?: string | null
  instagram?: string | null
  telegram?: string | null
  website?: string | null
  eitaa?: string | null
  rubika?: string | null
  bale?: string | null
  image?: string | null
  openHour?: number
  closeHour?: number
  defaultSessionDurationMinutes?: number
  sessionDurationsJson?: string | null
  amenitiesJson?: string | null
  descriptionFa?: string | null
  descriptionEn?: string | null
  cancellationWindowHours?: number
  insideWindowRefundBps?: number
  rescheduleWindowHours?: number
  bookingHorizonDays?: number
  waitlistEnabled?: boolean
  allowCashAtClub?: boolean
  sheba?: string | null
  media?: OwnerSettingsClubMedia[]
}

interface OwnerSettingsResponse {
  club: OwnerSettingsClub
  membership: { role: string; isPrimary?: boolean }
  counts?: { courts: number; coaches: number }
}

interface OwnerCourtListItem {
  id: string
  nameFa: string
  nameEn: string
  price: number
  image?: string | null
  imagesJson?: string | null
  openHour?: number | null
  closeHour?: number | null
  facilitiesJson?: string | null
  pricingJson?: string | null
  audience?: string | null
  description?: string | null
  sport?: { slug: string; nameFa?: string; nameEn?: string }
}

interface OwnerStaffMember {
  id: string
  role: string
  permissionsJson?: string | null
  user: {
    name: string
    nameEn?: string | null
    phone?: string | null
    email?: string | null
  }
  coach?: { id: string; nameFa: string; nameEn: string } | null
}

interface OwnerStaffResponse {
  staff: OwnerStaffMember[]
}

const { t } = useI18n()
const localePath = useLocalePath()
const { localizedField } = useLocalizedField()
const { formatNumber, formatCurrency, formatPhone, formatFaDigits, formatTimeRange } = useFormatters()
const { fetchErrorMessage } = useFetchError()
const { pilotNoCoach } = usePilotFlags()
const { fetch: fetchAuth } = useAuth()
const { data, pending, error, refresh } = await useAuthedFetch<OwnerSettingsResponse>('/api/owner/settings')
const { data: courtsData, pending: courtsPending, refresh: refreshCourts } = await useAuthedFetch<OwnerCourtListItem[]>('/api/owner/courts')
useOwnerClubRefresh(() => { refresh(); refreshCourts() })

const isOwner = computed(() => data.value?.membership?.role === 'OWNER')
const addClubOpen = ref(false)
const { data: staffData, refresh: refreshStaff } = await useAuthedFetch<OwnerStaffResponse>('/api/owner/staff', {
  immediate: false,
  watch: false,
})
/** Court-booking MVP: hide coach roster rows from staff-access UI. */
const staffMembers = computed(() => {
  const list = staffData.value?.staff || []
  if (!pilotNoCoach.value) return list
  return list.filter((member) => member.role !== 'COACH')
})
const staffSaving = ref<Record<string, boolean>>({})
const staffError = ref('')
const staffSuccess = ref('')
const invitePhone = ref('')
useAsciiDigits(invitePhone)
const inviteName = ref('')
const inviteNameFamily = ref('')
const inviteRole = ref<'MANAGER' | 'FRONT_DESK' | 'ANALYST'>('FRONT_DESK')
const invitePermissions = ref<OwnerPermission[]>(defaultPermissionsForRole('FRONT_DESK'))
const inviting = ref(false)
const inviteError = ref('')
const inviteResult = ref('')

watch(inviteRole, (role) => {
  invitePermissions.value = [...defaultPermissionsForRole(role)]
})

watch(isOwner, (owner) => {
  if (owner) refreshStaff()
}, { immediate: true })

const saving = ref(false)
const savingImage = ref(false)
const saveError = ref('')
const saveSuccess = ref(false)
const locatingClub = ref(false)
const locationError = ref('')
const locationSearchQuery = ref('')
const locationSearchBusy = ref(false)
const locationSearchError = ref('')
const locationSearchResults = ref<{ lat: number; lng: number; label: string }[]>([])
const selectedPlaceLabel = ref('')
const imageError = ref('')
const courtSaving = ref(false)
const courtError = ref('')
const editingCourtId = ref<string | null>(null)
const bulkEditCourts = ref(false)
const showCourtForm = ref(false)
const deleteCourtId = ref<string | null>(null)
const deletePending = ref(false)

const CANCEL_POLICY_OPTIONS = [24, 12, 0] as const

const form = reactive({
  nameFa: '',
  nameEn: '',
  sloganFa: '',
  addressFa: '',
  addressEn: '',
  lat: null as number | null,
  lng: null as number | null,
  city: '',
  district: '',
  openHour: 8,
  closeHour: 22,
  cancellationWindowHours: 12,
  insideWindowRefundBps: 10_000,
  rescheduleWindowHours: 24,
  bookingHorizonDays: DEFAULT_BOOKING_HORIZON_DAYS,
  waitlistEnabled: true,
  allowCashAtClub: false,
  phone: '',
  receiptPhone: '',
  bookingNotifyPhone: '',
  whatsapp: '',
  instagram: '',
  telegram: '',
  website: '',
  eitaa: '',
  rubika: '',
  bale: '',
  image: '',
  amenities: [] as string[],
  sessionDurations: [60] as number[],
})

watchAsciiDigits(() => form.receiptPhone, (next) => { form.receiptPhone = next })
watchAsciiDigits(() => form.phone, (next) => { form.phone = next })
watchAsciiDigits(() => form.whatsapp, (next) => { form.whatsapp = next })

/** Canva radios ۲۴ / ۱۲ / ندارد — maps both cancel + reschedule hours. */
const cancelPolicyHours = computed({
  get() {
    const h = form.cancellationWindowHours
    if ((CANCEL_POLICY_OPTIONS as readonly number[]).includes(h)) return h
    if (h > 18) return 24
    if (h > 6) return 12
    return 0
  },
  set(value: number) {
    const hours = Number(value)
    form.cancellationWindowHours = hours
    form.rescheduleWindowHours = hours
  },
})

function cancelPolicyLabel(hours: number) {
  if (hours === 0) return t('owner.settingsPage.cancelPolicyNone')
  return t('owner.settingsPage.cancelPolicyHours', { hours: formatNumber(hours) })
}

function bookingHorizonLabel(days: number) {
  return t('owner.settingsPage.bookingHorizonDays', { days: formatNumber(days) })
}

function staffRoleLabel(role?: string) {
  if (!role) return ''
  const key = `owner.roles.${role}` as const
  const translated = t(key)
  return translated === key ? role : translated
}

function permissionLabel(permission: OwnerPermission | string) {
  return t(`owner.permissions.${permission}`)
}

function memberPermissions(member: Pick<OwnerStaffMember, 'role' | 'permissionsJson'>) {
  if (member.role === 'OWNER') return [...ALL_OWNER_PERMISSIONS, 'finance' as OwnerPermission]
  return parsePermissions(member.permissionsJson)
}

function isPermissionChecked(member: Pick<OwnerStaffMember, 'role' | 'permissionsJson'>, permission: OwnerPermission) {
  return memberPermissions(member).includes(permission)
}

function toggleMemberPermission(member: OwnerStaffMember, permission: OwnerPermission) {
  if (member.role === 'OWNER') return
  const current = memberPermissions(member)
  const next = current.includes(permission)
    ? current.filter((item) => item !== permission)
    : [...current, permission]
  if (!staffData.value?.staff) return
  const target = staffData.value.staff.find((item) => item.id === member.id)
  if (target) target.permissionsJson = JSON.stringify(next)
}

async function saveMemberPermissions(member: OwnerStaffMember) {
  if (member.role === 'OWNER') return
  staffSaving.value[member.id] = true
  staffError.value = ''
  staffSuccess.value = ''
  try {
    const permissions = parsePermissions(member.permissionsJson)
    await $fetch(`/api/owner/staff/${member.id}`, {
      method: 'PATCH',
      body: { permissions },
    })
    staffSuccess.value = t('common.saved')
    await refreshStaff()
  } catch (err: unknown) {
    staffError.value = fetchErrorMessage(err, t('common.error'))
  } finally {
    staffSaving.value[member.id] = false
  }
}

function toggleInvitePermission(permission: OwnerPermission) {
  if (invitePermissions.value.includes(permission)) {
    invitePermissions.value = invitePermissions.value.filter((item) => item !== permission)
  }
  else {
    invitePermissions.value = [...invitePermissions.value, permission]
  }
}

async function sendStaffInvite() {
  inviting.value = true
  inviteError.value = ''
  inviteResult.value = ''
  try {
    const res = await $fetch<{ phone?: string; created?: boolean }>('/api/owner/staff/invite', {
      method: 'POST',
      body: {
        phone: invitePhone.value,
        name: inviteName.value,
        nameFamily: inviteNameFamily.value.trim() || undefined,
        role: inviteRole.value,
        permissions: invitePermissions.value,
      },
    })
    inviteResult.value = res.created
      ? t('owner.inviteCreated')
      : t('owner.inviteSent')
    invitePhone.value = ''
    inviteName.value = ''
    inviteNameFamily.value = ''
    invitePermissions.value = [...defaultPermissionsForRole(inviteRole.value)]
    await refreshStaff()
  }
  catch (err: unknown) {
    inviteError.value = fetchErrorMessage(err, t('common.error'))
  }
  finally {
    inviting.value = false
  }
}

function applyClubData() {
  const club = data.value?.club
  if (!club) return
  form.nameFa = club.nameFa || ''
  form.nameEn = club.nameEn || ''
  form.sloganFa = club.descriptionFa || ''
  form.addressFa = club.addressFa || ''
  form.addressEn = club.addressEn || ''
  locationSearchQuery.value = [club.addressFa, club.district, club.city].filter(Boolean).join(', ')
  locationSearchResults.value = []
  selectedPlaceLabel.value = ''
  form.lat = club.lat ?? null
  form.lng = club.lng ?? null
  form.city = club.city || ''
  form.district = club.district || ''
  form.openHour = club.openHour ?? 8
  form.closeHour = club.closeHour ?? 22
  form.cancellationWindowHours = club.cancellationWindowHours ?? 12
  form.insideWindowRefundBps = club.insideWindowRefundBps ?? 10_000
  form.rescheduleWindowHours = club.rescheduleWindowHours ?? 24
  form.bookingHorizonDays = clampBookingHorizonDays(club.bookingHorizonDays)
  form.waitlistEnabled = club.waitlistEnabled ?? true
  form.allowCashAtClub = club.allowCashAtClub ?? false
  form.phone = club.phone || ''
  form.receiptPhone = club.receiptPhone || ''
  form.bookingNotifyPhone = club.bookingNotifyPhone || ''
  form.whatsapp = club.whatsapp || ''
  form.instagram = club.instagram || ''
  form.telegram = club.telegram || ''
  form.website = club.website || ''
  form.eitaa = club.eitaa || ''
  form.rubika = club.rubika || ''
  form.bale = club.bale || ''
  loadedImage = club.image || null
  form.image = club.image || ''
  const allowedSlugs = new Set<string>(COURT_FACILITY_OPTIONS.map((item) => item.slug))
  form.amenities = parseFacilitiesJson(club.amenitiesJson)
    .filter((slug) => allowedSlugs.has(slug))
  form.sessionDurations = parseSessionDurationsJson(club.sessionDurationsJson)
  appliedClubId = club.id
  lastAppliedSnapshot = formSnapshot()
}

function formSnapshot() {
  return JSON.stringify({
    nameFa: form.nameFa,
    nameEn: form.nameEn,
    sloganFa: form.sloganFa,
    addressFa: form.addressFa,
    addressEn: form.addressEn,
    lat: form.lat,
    lng: form.lng,
    city: form.city,
    district: form.district,
    openHour: form.openHour,
    closeHour: form.closeHour,
    cancellationWindowHours: form.cancellationWindowHours,
    insideWindowRefundBps: form.insideWindowRefundBps,
    rescheduleWindowHours: form.rescheduleWindowHours,
    bookingHorizonDays: form.bookingHorizonDays,
    waitlistEnabled: form.waitlistEnabled,
    allowCashAtClub: form.allowCashAtClub,
    phone: form.phone,
    receiptPhone: form.receiptPhone,
    bookingNotifyPhone: form.bookingNotifyPhone,
    whatsapp: form.whatsapp,
    instagram: form.instagram,
    telegram: form.telegram,
    website: form.website,
    eitaa: form.eitaa,
    rubika: form.rubika,
    bale: form.bale,
    image: form.image,
    amenities: [...form.amenities],
    sessionDurations: [...form.sessionDurations],
  })
}

let appliedClubId: string | null = null
let lastAppliedSnapshot = ''
/** Cover URL as loaded from the server; omit from PATCH when unchanged. */
let loadedImage: string | null = null

function isFormDirty() {
  return Boolean(lastAppliedSnapshot) && formSnapshot() !== lastAppliedSnapshot
}
const locationPreviewSrc = computed(() => {
  if (form.lat == null || form.lng == null
    || !Number.isFinite(form.lat) || !Number.isFinite(form.lng)
    || form.lat < -90 || form.lat > 90 || form.lng < -180 || form.lng > 180) return ''
  const pad = 0.012
  return `https://www.openstreetmap.org/export/embed.html?bbox=${form.lng - pad}%2C${form.lat - pad}%2C${form.lng + pad}%2C${form.lat + pad}&layer=mapnik&marker=${form.lat}%2C${form.lng}`
})
function useCurrentLocation() {
  locationError.value = ''
  if (!navigator.geolocation) {
    locationError.value = t('owner.settingsPage.locationUnavailable')
    return
  }
  locatingClub.value = true
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      form.lat = Number(coords.latitude.toFixed(6))
      form.lng = Number(coords.longitude.toFixed(6))
      locatingClub.value = false
    },
    () => {
      locationError.value = t('owner.settingsPage.locationFailed')
      locatingClub.value = false
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
  )
}
async function searchClubLocation() {
  const query = locationSearchQuery.value.trim()
  locationSearchError.value = ''
  locationSearchResults.value = []
  if (query.length < 3) {
    locationSearchError.value = t('owner.settingsPage.locationSearchTooShort')
    return
  }
  locationSearchBusy.value = true
  try {
    const response = await $fetch<{ results: { lat: number; lng: number; label: string }[] }>('/api/owner/location-search', {
      method: 'POST',
      body: { query },
    })
    locationSearchResults.value = response.results
    if (!response.results.length) locationSearchError.value = t('owner.settingsPage.locationSearchEmpty')
  } catch {
    locationSearchError.value = t('owner.settingsPage.locationSearchFailed')
  } finally {
    locationSearchBusy.value = false
  }
}
function selectClubLocation(place: { lat: number; lng: number; label: string }) {
  form.lat = place.lat
  form.lng = place.lng
  selectedPlaceLabel.value = place.label
  locationError.value = ''
}
function setCoordinate(axis: 'lat' | 'lng', event: Event) {
  const raw = (event.target as HTMLInputElement).value.trim()
  form[axis] = raw === '' ? null : Number(raw)
  selectedPlaceLabel.value = ''
  locationError.value = ''
}
function toggleAmenity(slug: string) {
  if (form.amenities.includes(slug)) {
    form.amenities = form.amenities.filter((item) => item !== slug)
  } else {
    form.amenities = [...form.amenities, slug]
  }
}

function toggleSessionDuration(minutes: number) {
  if (form.sessionDurations.includes(minutes)) {
    const next = form.sessionDurations.filter((item) => item !== minutes)
    form.sessionDurations = next.length ? next : [minutes]
  } else {
    form.sessionDurations = [...form.sessionDurations, minutes].sort((a, b) => a - b)
  }
}

async function saveCourt(body: Record<string, unknown>) {
  courtSaving.value = true
  courtError.value = ''
  try {
    if (bulkEditCourts.value) {
      await $fetch('/api/owner/courts/bulk', { method: 'PATCH', body })
    } else if (editingCourtId.value) {
      await $fetch(`/api/owner/courts/${editingCourtId.value}`, { method: 'PATCH', body })
    } else {
      await $fetch('/api/owner/courts', { method: 'POST', body })
    }
    editingCourtId.value = null
    bulkEditCourts.value = false
    showCourtForm.value = false
    await refreshCourts()
    await refresh()
  } catch (err: unknown) {
    courtError.value = fetchErrorMessage(err, t('common.error'))
  } finally {
    courtSaving.value = false
  }
}

function requestDeleteCourt(id: string) {
  deleteCourtId.value = id
}

function closeDeleteCourt() {
  if (deletePending.value) return
  deleteCourtId.value = null
}

async function confirmDeleteCourt() {
  if (!deleteCourtId.value) return
  deletePending.value = true
  courtSaving.value = true
  courtError.value = ''
  try {
    await $fetch(`/api/owner/courts/${deleteCourtId.value}`, { method: 'DELETE' })
    if (editingCourtId.value === deleteCourtId.value) {
      editingCourtId.value = null
      showCourtForm.value = false
    }
    deleteCourtId.value = null
    await refreshCourts()
    await refresh()
  } catch (err: unknown) {
    courtError.value = fetchErrorMessage(err, t('common.error'))
    deleteCourtId.value = null
  } finally {
    deletePending.value = false
    courtSaving.value = false
  }
}

function startEditCourt(court: OwnerCourtListItem) {
  bulkEditCourts.value = false
  editingCourtId.value = court.id
  showCourtForm.value = true
}

function startCreateCourt() {
  bulkEditCourts.value = false
  editingCourtId.value = null
  showCourtForm.value = true
}

function startBulkEditCourts() {
  bulkEditCourts.value = true
  editingCourtId.value = null
  showCourtForm.value = true
}

function closeCourtForm() {
  if (courtSaving.value) return
  showCourtForm.value = false
  editingCourtId.value = null
  bulkEditCourts.value = false
}

const galleryUrls = computed(() =>
  (data.value?.club?.media || []).map((item) => item.url).slice(0, 4),
)
async function setGalleryUrls(urls: string[]) {
  const current = data.value?.club?.media || []
  const next = urls.filter(Boolean).slice(0, 4)
  const toRemove = current.filter((item) => !next.includes(item.url))
  for (const item of toRemove) {
    await $fetch(`/api/owner/media/${item.id}`, { method: 'DELETE' })
  }
  const existingUrls = new Set(current.map((item) => item.url))
  for (const url of next) {
    if (!existingUrls.has(url)) {
      await $fetch('/api/owner/media', { method: 'POST', body: { url } })
    }
  }
  await refresh()
}

function normalizeClubImage(url: string) {
  return url.replace(/^\/uploads\/uploads\//, '/uploads/')
}

/** Persist logo immediately so the header avatar updates without waiting for full form save. */
async function onClubImageChange(url: string) {
  const next = normalizeClubImage(url.trim())
  form.image = next
  if (next === (loadedImage || '')) return
  savingImage.value = true
  imageError.value = ''
  try {
    await $fetch('/api/owner/settings', {
      method: 'PATCH',
      body: { image: next || null },
    })
    loadedImage = next || null
    lastAppliedSnapshot = formSnapshot()
    await refresh()
    await fetchAuth()
  } catch (err: unknown) {
    imageError.value = fetchErrorMessage(err, t('common.error'))
    form.image = loadedImage || ''
  } finally {
    savingImage.value = false
  }
}

watch(data, () => {
  const clubId = data.value?.club?.id || null
  if (clubId && appliedClubId && clubId !== appliedClubId) {
    applyClubData()
    return
  }
  if (isFormDirty()) return
  applyClubData()
}, { immediate: true })

async function save() {
  const hasLat = form.lat != null
  const hasLng = form.lng != null
  if (hasLat !== hasLng
    || (hasLat && (!Number.isFinite(form.lat) || form.lat! < -90 || form.lat! > 90))
    || (hasLng && (!Number.isFinite(form.lng) || form.lng! < -180 || form.lng! > 180))) {
    locationError.value = t('owner.settingsPage.coordinatesInvalid')
    return
  }
  saving.value = true
  saveError.value = ''
  locationError.value = ''
  imageError.value = ''
  saveSuccess.value = false
  try {
    const body: Record<string, unknown> = {
      nameFa: form.nameFa,
      nameEn: form.nameEn,
      descriptionFa: form.sloganFa || null,
      addressFa: form.addressFa,
      addressEn: form.addressEn || form.addressFa,
      lat: form.lat,
      lng: form.lng,
      city: form.city,
      district: form.district || null,
      openHour: Number(form.openHour),
      closeHour: Number(form.closeHour),
      cancellationWindowHours: Number(form.cancellationWindowHours),
      insideWindowRefundBps: Number(form.insideWindowRefundBps),
      rescheduleWindowHours: Number(form.rescheduleWindowHours),
      bookingHorizonDays: clampBookingHorizonDays(form.bookingHorizonDays),
      waitlistEnabled: form.waitlistEnabled,
      allowCashAtClub: form.allowCashAtClub,
      phone: form.phone || null,
      receiptPhone: form.receiptPhone || null,
      bookingNotifyPhone: form.bookingNotifyPhone || null,
      whatsapp: form.whatsapp || null,
      instagram: form.instagram || null,
      telegram: form.telegram || null,
      website: form.website || null,
      eitaa: form.eitaa || null,
      rubika: form.rubika || null,
      bale: form.bale || null,
      amenitiesJson: JSON.stringify(form.amenities),
      sessionDurationsJson: JSON.stringify(form.sessionDurations),
      // Calendar grid uses this DB field; keep it synced to the shortest allowed duration.
      defaultSessionDurationMinutes: form.sessionDurations[0] || 60,
    }
    const nextImage = form.image.trim() || null
    if (nextImage !== loadedImage) body.image = nextImage
    await $fetch('/api/owner/settings', { method: 'PATCH', body })
    saveSuccess.value = true
    lastAppliedSnapshot = formSnapshot()
    await refresh()
    await fetchAuth()
  } catch (err: unknown) {
    const message = fetchErrorMessage(err, t('common.error'))
    saveError.value = message
    if (message === t('owner.settingsPage.errors.imageInvalid')) imageError.value = message
  } finally {
    saving.value = false
  }
}

function courtHoursLabel(court: Pick<OwnerCourtListItem, 'openHour' | 'closeHour'>) {
  const open = court.openHour ?? form.openHour
  const close = court.closeHour ?? form.closeHour
  return `${String(open).padStart(2, '0')}:00 تا ${String(close).padStart(2, '0')}:00`
}

function courtAudienceLabel(court: Pick<OwnerCourtListItem, 'audience'>) {
  const audience = parseCourtAudience(court.audience) || 'MIXED'
  return t(`owner.settingsPage.audience.${courtAudienceDisplayKey(audience)}`)
}

const editingCourt = computed(() => {
  if (!editingCourtId.value) return null
  return (courtsData.value || []).find((c) => c.id === editingCourtId.value) || null
})

/** Time bands + last-minute discount per court, shown under the base price in the list. */
const courtPricingSummaries = computed<Record<string, CourtPricingSummary>>(() =>
  Object.fromEntries((courtsData.value || []).map((court) => [court.id, summarizeCourtPricing(court.pricingJson)])),
)

const bulkEditSeedCourt = computed(() => {
  const courts = courtsData.value || []
  if (!courts.length) return null
  return courts[0]!
})

const courtFormCourt = computed(() => {
  if (bulkEditCourts.value) return bulkEditSeedCourt.value
  return editingCourt.value
})

const courtFormTitle = computed(() => {
  if (bulkEditCourts.value) return t('owner.settingsPage.bulkEditCourtsTitle')
  return t('owner.settingsPage.courtDetailsTitle')
})

</script>

<template>
  <div class="venus-page-stack owner-settings-page">
    <!-- HTML m5 set tab: photo banner + cxh title (not crimson dash hero) -->
    <section class="canva-photo-hero hidden max-[430px]:block">
      <CanvaHeroImg
        :src="data?.club?.image || '/hero/tennis-court.jpg'"
        alt=""
        img-class="canva-photo-hero-media"
        img-style="object-position: 50% 40%;"
        fetchpriority="high"
      />
      <div class="canva-photo-hero-wash canva-photo-hero-wash--sot" />
      <CanvaOwnerHeroChrome />
      <div class="canva-photo-hero-body !min-h-[8rem] !pb-6" />
    </section>
    <h1 class="text-start text-2xl font-bold text-brand-navy max-[430px]:mt-1">{{ t('owner.settings') }}</h1>
    <!-- SoT owner-settings: no subtitle under h1 -->
    <OwnerActiveClubBar class="mb-2" />
    <button
      v-if="isOwner"
      type="button"
      class="canva-owner-secondary-cta mb-3 flex w-full items-center justify-center gap-2"
      @click="addClubOpen = true"
    >
      <span aria-hidden="true">+</span>
      {{ t('owner.settingsPage.addClub') }}
    </button>

    <div class="mb-4 min-h-[2.75rem]">
      <RoleDashboardSwitcher current="CLUB_ADMIN" />
    </div>

    <AppAsyncState :pending="pending" :error="error" skeleton-variant="default">
      <form class="canva-settings-wide" @submit.prevent="save">
        <!-- مجموعه -->
        <div class="canva-panel space-y-3">
          <h2 class="font-bold text-brand-navy">{{ t('owner.settingsPage.clubGroup') }}</h2>
          <AppImageUpload
            crop
            :model-value="form.image"
            :label="t('owner.settingsPage.clubLogo')"
            placeholder="/placeholders/club.svg"
            @update:model-value="onClubImageChange"
          />
          <p class="text-xs text-brand-gray-600">{{ t('owner.settingsPage.clubLogoHint') }}</p>
          <p v-if="savingImage" class="flex items-center gap-2 text-xs font-bold text-brand-navy" role="status" aria-live="polite">
            <AppVenusSpinner size="sm" compact />
            {{ t('upload.uploading') }}
          </p>
          <p v-if="imageError" class="text-sm text-red-600" role="alert">{{ imageError }}</p>
          <div class="grid grid-cols-2 gap-2">
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('owner.settingsPage.nameFa') }}</span>
              <input v-model="form.nameFa" required class="neo-input">
            </label>
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('owner.settingsPage.nameEn') }}</span>
              <input v-model="form.nameEn" required dir="ltr" class="neo-input">
            </label>
          </div>
          <label class="block text-sm">
            <span class="mb-1 block font-bold">{{ t('owner.settingsPage.slogan') }}</span>
            <input v-model="form.sloganFa" class="neo-input" :placeholder="t('owner.settingsPage.sloganPlaceholder')">
          </label>
          <label class="block text-sm">
            <span class="mb-1 block font-bold">{{ t('owner.settingsPage.role') }}</span>
            <input :value="staffRoleLabel(data?.membership?.role)" readonly class="neo-input bg-brand-lavender/40">
          </label>
        </div>

        <!-- نشانی -->
        <div class="canva-panel space-y-3">
          <h2 class="font-bold text-brand-navy">{{ t('owner.settingsPage.addressGroup') }}</h2>
          <div class="grid grid-cols-2 gap-2">
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('owner.settingsPage.city') }}</span>
              <input v-model="form.city" required class="neo-input">
            </label>
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('owner.settingsPage.district') }}</span>
              <input v-model="form.district" class="neo-input">
            </label>
          </div>
          <label class="block text-sm">
            <span class="mb-1 block font-bold">{{ t('owner.settingsPage.addressExact') }}</span>
            <input v-model="form.addressFa" required class="neo-input">
          </label>
          <div class="space-y-2 rounded-xl border border-brand-gray-200 p-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p class="text-sm font-bold">{{ t('owner.settingsPage.mapLocation') }}</p>
                <p class="mt-1 text-xs text-brand-gray-600">{{ t('owner.settingsPage.mapLocationHint') }}</p>
              </div>
              <button type="button" class="rounded-lg border border-brand-primary px-3 py-2 text-xs font-bold text-brand-primary hover:bg-brand-primary hover:text-white disabled:opacity-60" :disabled="locatingClub" @click="useCurrentLocation">
                {{ locatingClub ? t('common.loading') : t('owner.settingsPage.useCurrentLocation') }}
              </button>
            </div>
            <div class="flex flex-col gap-2 sm:flex-row">
              <input v-model="locationSearchQuery" type="search" maxlength="160" class="neo-input min-w-0 flex-1" :placeholder="t('owner.settingsPage.locationSearchPlaceholder')" @keydown.enter.prevent="searchClubLocation">
              <button type="button" class="rounded-lg border border-brand-primary px-3 py-2 text-xs font-bold text-brand-primary hover:bg-brand-primary hover:text-white disabled:opacity-60" :disabled="locationSearchBusy" @click="searchClubLocation">
                {{ locationSearchBusy ? t('common.loading') : t('owner.settingsPage.locationSearchButton') }}
              </button>
            </div>
            <p v-if="locationSearchError" class="text-xs text-red-700" role="status">{{ locationSearchError }}</p>
            <div v-if="locationSearchResults.length" class="space-y-1" aria-live="polite">
              <button v-for="place in locationSearchResults" :key="`${place.lat},${place.lng}`" type="button" class="block w-full rounded-lg border px-3 py-2 text-start text-xs hover:border-brand-primary hover:bg-brand-primary/5" :class="selectedPlaceLabel === place.label ? 'border-brand-primary bg-brand-primary/5' : 'border-brand-gray-200'" @click="selectClubLocation(place)">
                {{ place.label }}
              </button>
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" class="block text-[10px] text-brand-gray-600">© OpenStreetMap contributors</a>
            </div>
            <p v-if="selectedPlaceLabel" class="text-xs text-brand-primary">{{ t('owner.settingsPage.locationSelected') }}: {{ selectedPlaceLabel }}</p>
            <p v-if="locationError" class="text-xs text-red-700">{{ locationError }}</p>
            <div class="grid grid-cols-2 gap-2">
              <label class="block text-sm">
                <span class="mb-1 block font-bold">{{ t('owner.settingsPage.latitude') }}</span>
                <input :value="form.lat ?? ''" type="number" step="any" min="-90" max="90" inputmode="decimal" dir="ltr" class="neo-input tabular-nums" @input="setCoordinate('lat', $event)">
              </label>
              <label class="block text-sm">
                <span class="mb-1 block font-bold">{{ t('owner.settingsPage.longitude') }}</span>
                <input :value="form.lng ?? ''" type="number" step="any" min="-180" max="180" inputmode="decimal" dir="ltr" class="neo-input tabular-nums" @input="setCoordinate('lng', $event)">
              </label>
            </div>
            <iframe
              v-if="locationPreviewSrc"
              :src="locationPreviewSrc"
              :title="t('owner.settingsPage.mapLocation')"
              class="owner-location-preview"
              loading="lazy"
              referrerpolicy="no-referrer-when-downgrade"
            />
          </div>
          <label class="block text-sm">
            <span class="mb-1 block font-bold">{{ t('common.mobile') }}</span>
            <input v-model="form.phone" dir="ltr" class="neo-input tabular-nums">
          </label>
          <label class="block text-sm">
            <span class="mb-1 block font-bold">{{ t('owner.settingsPage.receiptPhone') }}</span>
            <input v-model="form.receiptPhone" dir="ltr" inputmode="tel" class="neo-input tabular-nums" :placeholder="form.phone">
            <span class="mt-1 block text-xs opacity-70">{{ t('owner.settingsPage.receiptPhoneHint') }}</span>
          </label>
          <label class="block text-sm">
            <span class="mb-1 block font-bold">{{ t('owner.settingsPage.bookingNotifyPhone') }}</span>
            <input v-model="form.bookingNotifyPhone" dir="ltr" inputmode="tel" class="neo-input tabular-nums">
            <span class="mt-1 block text-xs opacity-70">{{ t('owner.settingsPage.bookingNotifyPhoneHint') }}</span>
          </label>
        </div>

        <div class="canva-panel space-y-3">
          <div>
            <h2 class="font-bold text-brand-navy">{{ t('owner.settingsPage.socialLinks') }}</h2>
            <p class="mt-1 text-sm text-brand-gray-600">{{ t('owner.settingsPage.socialLinksHint') }}</p>
          </div>
          <div class="grid gap-2 sm:grid-cols-2">
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('owner.settingsPage.socialInstagram') }}</span>
              <input v-model="form.instagram" dir="ltr" class="neo-input" autocomplete="off" placeholder="@club">
            </label>
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('owner.settingsPage.socialTelegram') }}</span>
              <input v-model="form.telegram" dir="ltr" class="neo-input" autocomplete="off" placeholder="@channel">
            </label>
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('common.whatsapp') }}</span>
              <input v-model="form.whatsapp" dir="ltr" class="neo-input tabular-nums" inputmode="tel">
            </label>
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('owner.settingsPage.socialWebsite') }}</span>
              <input v-model="form.website" dir="ltr" class="neo-input" autocomplete="off" placeholder="https://">
            </label>
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('owner.settingsPage.socialEitaa') }}</span>
              <input v-model="form.eitaa" dir="ltr" class="neo-input" autocomplete="off">
            </label>
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('owner.settingsPage.socialRubika') }}</span>
              <input v-model="form.rubika" dir="ltr" class="neo-input" autocomplete="off">
            </label>
            <label class="block text-sm">
              <span class="mb-1 block font-bold">{{ t('owner.settingsPage.socialBale') }}</span>
              <input v-model="form.bale" dir="ltr" class="neo-input" autocomplete="off">
            </label>
          </div>
        </div>

        <ClubMarketingLinksPanel mode="owner" class="mt-0" />

        <!-- مدت سانس‌ها -->
        <div class="canva-panel space-y-3">
          <div>
            <h2 class="font-bold text-brand-navy">{{ t('owner.settingsPage.sessionDurations') }}</h2>
            <p class="mt-1 text-sm text-brand-gray-600">{{ t('owner.settingsPage.sessionDurationsHint') }}</p>
          </div>
          <div class="canva-clubs-chip-row flex-wrap">
            <button
              v-for="minutes in DEFAULT_SESSION_DURATIONS"
              :key="`dur-${minutes}`"
              type="button"
              class="canva-chip canva-settings-chip"
              :class="form.sessionDurations.includes(minutes) ? 'canva-settings-chip-active' : 'canva-settings-chip-idle'"
              @click="toggleSessionDuration(minutes)"
            >
              {{ formatNumber(minutes) }} {{ t('owner.settingsPage.minutes') }}
            </button>
          </div>
        </div>

        <!-- امکانات -->
        <div class="canva-panel space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-bold text-brand-navy">{{ t('owner.settingsPage.amenities') }}</h2>
          </div>
          <div class="canva-clubs-chip-row flex-wrap">
            <button
              v-for="facility in COURT_FACILITY_OPTIONS"
              :key="facility.slug"
              type="button"
              class="canva-chip canva-settings-chip"
              :class="form.amenities.includes(facility.slug) ? 'canva-settings-chip-active' : 'canva-settings-chip-idle'"
              @click="toggleAmenity(facility.slug)"
            >
              {{ localizedField(facility, 'nameFa', 'nameEn') }}
            </button>
          </div>
        </div>

        <!-- زمین‌ها -->
        <div class="canva-panel space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-bold text-brand-navy">{{ t('owner.settingsPage.courtsSection') }}</h2>
            <div class="flex flex-wrap items-center justify-end gap-3">
              <button
                v-if="(courtsData || []).length > 1"
                type="button"
                class="canva-owner-add-link"
                @click="startBulkEditCourts"
              >
                {{ t('owner.settingsPage.bulkEditCourts') }}
              </button>
              <button type="button" class="canva-owner-add-link" @click="startCreateCourt">
                + {{ t('owner.settingsPage.addCourt') }}
              </button>
            </div>
          </div>
          <p v-if="courtError" class="text-sm text-red-600">{{ courtError }}</p>
          <ul class="space-y-2">
            <li
              v-for="court in courtsData || []"
              :key="court.id"
              class="canva-settings-court-row"
            >
              <div class="min-w-0 flex-1 text-start">
                <p class="text-sm font-bold text-brand-navy">
                  {{ formatFaDigits(localizedField(court, 'nameFa', 'nameEn')) }}
                  <span class="ms-2 font-medium text-brand-gray-600">{{ localizedField(court.sport, 'nameFa', 'nameEn') }}</span>
                  <span
                    v-if="courtAudienceLabel(court)"
                    class="canva-court-audience-tag ms-2"
                    :class="`canva-court-audience-${courtAudienceDisplayKey(parseCourtAudience(court.audience) || 'MIXED')}`"
                  >{{ courtAudienceLabel(court) }}</span>
                </p>
                <p class="text-xs text-brand-gray-600">
                  {{ courtHoursLabel(court) }}
                  · {{ formatCurrency(court.price) }}
                </p>
                <template v-if="courtPricingSummaries[court.id]">
                  <p
                    v-for="band in courtPricingSummaries[court.id]!.bands"
                    :key="`band-${court.id}-${band.startTime}-${band.endTime}`"
                    class="text-xs font-bold text-amber-700"
                    data-testid="court-row-band"
                  >
                    {{ t('owner.settingsPage.courtRowBand', { range: formatTimeRange(band.startTime, band.endTime), price: formatCurrency(band.price) }) }}
                  </p>
                  <p v-if="courtPricingSummaries[court.id]!.lastSecondDiscount" class="text-xs text-brand-gray-600" data-testid="court-row-last-second">
                    {{ t('owner.settingsPage.courtRowLastSecond', { percent: formatNumber(courtPricingSummaries[court.id]!.lastSecondDiscount!.percent), hours: formatNumber(courtPricingSummaries[court.id]!.lastSecondDiscount!.hoursBefore) }) }}
                  </p>
                </template>
              </div>
              <button type="button" class="canva-settings-edit-btn" @click="startEditCourt(court)">
                {{ t('common.edit') }}
              </button>
            </li>
            <li v-if="courtsPending" class="text-sm text-brand-gray-600">{{ t('common.loading') }}</li>
            <li v-else-if="!(courtsData || []).length" class="text-sm text-brand-gray-600">{{ t('common.empty') }}</li>
          </ul>
        </div>

        <!-- ساعات + لغو -->
        <div class="canva-panel space-y-3">
          <OwnerClubHoursFields v-model:open-hour="form.openHour" v-model:close-hour="form.closeHour" :show-heading="false" />

          <div>
            <h3 class="text-sm font-bold text-brand-navy">{{ t('owner.settingsPage.cancelReschedulePolicy') }}</h3>
            <div class="mt-2 flex flex-wrap gap-3" role="radiogroup" :aria-label="t('owner.settingsPage.cancelReschedulePolicy')">
              <label
                v-for="hours in CANCEL_POLICY_OPTIONS"
                :key="hours"
                class="canva-settings-radio"
              >
                <input
                  v-model="cancelPolicyHours"
                  type="radio"
                  class="sr-only"
                  :value="hours"
                >
                <span
                  class="canva-settings-radio-box"
                  :class="cancelPolicyHours === hours ? 'canva-settings-radio-box-on' : ''"
                  aria-hidden="true"
                />
                <span class="text-sm font-medium text-brand-navy">{{ cancelPolicyLabel(hours) }}</span>
              </label>
            </div>
          </div>

          <div>
            <h3 class="text-sm font-bold text-brand-navy">{{ t('owner.settingsPage.insideWindowRefund') }}</h3>
            <p class="mt-1 text-xs text-brand-gray-600">{{ t('owner.settingsPage.insideWindowRefundHint') }}</p>
            <div class="mt-2 flex flex-wrap gap-3" role="radiogroup" :aria-label="t('owner.settingsPage.insideWindowRefund')">
              <label
                v-for="bps in [10_000, 5000, 0]"
                :key="bps"
                class="canva-settings-radio"
              >
                <input
                  v-model.number="form.insideWindowRefundBps"
                  type="radio"
                  class="sr-only"
                  :value="bps"
                >
                <span
                  class="canva-settings-radio-box"
                  :class="form.insideWindowRefundBps === bps ? 'canva-settings-radio-box-on' : ''"
                  aria-hidden="true"
                />
                <span class="text-sm font-medium text-brand-navy">
                  {{ t('owner.settingsPage.insideWindowRefundPct', { pct: formatNumber(bps / 100) }) }}
                </span>
              </label>
            </div>
          </div>

          <div>
            <h3 class="text-sm font-bold text-brand-navy">{{ t('owner.settingsPage.allowCashAtClub') }}</h3>
            <p class="mt-1 text-xs text-brand-gray-600">{{ t('owner.settingsPage.allowCashAtClubHint') }}</p>
            <label class="mt-2 flex cursor-pointer items-start gap-2">
              <input
                v-model="form.allowCashAtClub"
                type="checkbox"
                class="mt-0.5 h-4 w-4 shrink-0 accent-brand-primary"
              >
              <span class="text-sm font-medium text-brand-navy">{{ t('owner.settingsPage.allowCashAtClubToggle') }}</span>
            </label>
          </div>

          <div>
            <h3 class="text-sm font-bold text-brand-navy">{{ t('owner.settingsPage.bookingHorizon') }}</h3>
            <p class="mt-1 text-xs text-brand-gray-600">{{ t('owner.settingsPage.bookingHorizonHint') }}</p>
            <div class="mt-2 flex flex-wrap gap-3" role="radiogroup" :aria-label="t('owner.settingsPage.bookingHorizon')">
              <label
                v-for="days in BOOKING_HORIZON_OPTIONS"
                :key="days"
                class="canva-settings-radio"
              >
                <input
                  v-model.number="form.bookingHorizonDays"
                  type="radio"
                  class="sr-only"
                  :value="days"
                >
                <span
                  class="canva-settings-radio-box"
                  :class="form.bookingHorizonDays === days ? 'canva-settings-radio-box-on' : ''"
                  aria-hidden="true"
                />
                <span class="text-sm font-medium text-brand-navy">{{ bookingHorizonLabel(days) }}</span>
              </label>
            </div>
          </div>

        </div>

        <!-- عکس مجموعه -->
        <div class="canva-panel space-y-3">
          <h2 class="font-bold text-brand-navy">{{ t('owner.settingsPage.clubPhotos') }}</h2>
          <OwnerPhotoSlots
            :model-value="galleryUrls"
            :max="4"
            @update:model-value="setGalleryUrls"
          />
        </div>

        <div v-if="isOwner" class="canva-panel canva-settings-span space-y-3">
          <h2 class="font-bold text-brand-navy">{{ t('owner.settingsPage.workersSection') }}</h2>
          <OwnerWorkersPanel embedded />
        </div>

        <div v-if="isOwner" class="canva-panel canva-settings-span space-y-3">
          <h2 class="font-bold text-brand-navy">{{ t('owner.settingsPage.staffAccess') }}</h2>
          <p class="text-sm text-brand-gray-600">{{ t('owner.settingsPage.staffAccessHint') }}</p>

          <div class="space-y-3 rounded border border-brand-gray-100 bg-brand-lavender/20 p-3">
            <h3 class="text-sm font-bold text-brand-navy">{{ t('owner.inviteStaff') }}</h3>
            <AppFormField :label="t('common.mobile')" required>
              <input
                v-model="invitePhone"
                type="tel"
                inputmode="numeric"
                dir="ltr"
                class="neo-input"
                autocomplete="tel"
                :placeholder="t('owner.invitePhonePlaceholder')"
              >
            </AppFormField>
            <div class="grid gap-3 sm:grid-cols-2">
              <AppFormField :label="t('common.name')" required>
                <input v-model="inviteName" class="neo-input" autocomplete="given-name">
              </AppFormField>
              <AppFormField :label="t('common.family')">
                <input v-model="inviteNameFamily" class="neo-input" autocomplete="family-name">
              </AppFormField>
            </div>
            <AppFormField :label="t('owner.settingsPage.role')">
              <select v-model="inviteRole" class="neo-select">
                <option value="FRONT_DESK">{{ t('owner.roles.FRONT_DESK') }}</option>
                <option value="MANAGER">{{ t('owner.roles.MANAGER') }}</option>
                <option value="ANALYST">{{ t('owner.roles.ANALYST') }}</option>
              </select>
            </AppFormField>
            <div class="canva-panel bg-white/70 p-3">
              <p class="mb-2 text-xs font-bold text-brand-gray-600">{{ t('owner.permissionsTitle') }}</p>
              <div class="grid gap-2 sm:grid-cols-2">
                <label v-for="permission in ALL_OWNER_PERMISSIONS" :key="`invite-${permission}`" class="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    :checked="invitePermissions.includes(permission)"
                    @change="toggleInvitePermission(permission)"
                  >
                  <span>{{ permissionLabel(permission) }}</span>
                </label>
              </div>
            </div>
            <p v-if="inviteError" class="text-sm text-red-600">{{ inviteError }}</p>
            <p v-if="inviteResult" class="text-sm text-green-700">{{ inviteResult }}</p>
            <button
              type="button"
              class="canva-settings-edit-btn w-full"
              :disabled="inviting || !invitePhone.trim() || !inviteName.trim()"
              @click="sendStaffInvite"
            >
              {{ inviting ? t('common.loading') : t('owner.sendInvite') }}
            </button>
          </div>

          <p v-if="staffError" class="text-sm text-red-600">{{ staffError }}</p>
          <p v-if="staffSuccess" class="text-sm text-green-700">{{ staffSuccess }}</p>
          <ul class="space-y-3">
            <li v-for="member in staffMembers" :key="member.id" class="canva-settings-staff-card">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="font-bold">{{ (!pilotNoCoach && member.coach) ? localizedField(member.coach, 'nameFa', 'nameEn') : member.user.name }}</p>
                  <p class="text-xs text-brand-gray-600">
                    <span class="canva-chip canva-settings-chip-idle px-2 py-0.5">{{ staffRoleLabel(member.role) }}</span>
                    <span class="ms-2"><bdi dir="ltr" class="tabular-nums">{{ member.user.phone ? formatPhone(member.user.phone) : member.user.email }}</bdi></span>
                  </p>
                </div>
                <button
                  v-if="member.role !== 'OWNER'"
                  type="button"
                  class="canva-settings-edit-btn"
                  :disabled="staffSaving[member.id]"
                  @click="saveMemberPermissions(member)"
                >
                  {{ staffSaving[member.id] ? t('common.loading') : t('common.save') }}
                </button>
              </div>
              <fieldset
                class="mt-3 min-w-0 border-0 p-0 m-0"
                :disabled="member.role === 'OWNER'"
                :aria-disabled="member.role === 'OWNER' ? 'true' : undefined"
              >
                <legend class="sr-only">{{ t('owner.settingsPage.staffAccess') }}</legend>
                <div class="grid gap-2 sm:grid-cols-2">
                  <label
                    v-for="permission in BASE_OWNER_PERMISSIONS"
                    :key="`${member.id}-${permission}`"
                    class="canva-settings-check text-sm"
                    :class="member.role === 'OWNER' ? 'pointer-events-none cursor-not-allowed opacity-70' : ''"
                  >
                    <input
                      type="checkbox"
                      class="canva-settings-checkbox"
                      :checked="isPermissionChecked(member, permission)"
                      :disabled="member.role === 'OWNER'"
                      :tabindex="member.role === 'OWNER' ? -1 : undefined"
                      @change="toggleMemberPermission(member, permission)"
                    >
                    <span>{{ permissionLabel(permission) }}</span>
                  </label>
                </div>
                <div class="mt-4">
                  <p class="mb-2 text-xs font-bold text-brand-gray-600">{{ t('owner.permissions.financeGroup') }}</p>
                  <div class="grid gap-2 sm:grid-cols-2">
                    <label
                      v-for="permission in FINANCE_SUB_PERMISSIONS"
                      :key="`${member.id}-${permission}`"
                      class="canva-settings-check text-sm"
                      :class="member.role === 'OWNER' ? 'pointer-events-none cursor-not-allowed opacity-70' : ''"
                    >
                      <input
                        type="checkbox"
                        class="canva-settings-checkbox"
                        :checked="isPermissionChecked(member, permission)"
                        :disabled="member.role === 'OWNER'"
                        :tabindex="member.role === 'OWNER' ? -1 : undefined"
                        @change="toggleMemberPermission(member, permission)"
                      >
                      <span>{{ permissionLabel(permission) }}</span>
                    </label>
                  </div>
                </div>
              </fieldset>
              <p v-if="member.role === 'OWNER'" class="mt-2 text-xs text-brand-gray-500">{{ t('owner.settingsPage.ownerPermissionsReadonly') }}</p>
            </li>
            <li v-if="!(staffData?.staff || []).length" class="text-sm text-brand-gray-600">{{ t('common.empty') }}</li>
          </ul>
        </div>

        <div class="canva-settings-span canva-settings-sticky-save">
          <p class="mb-2 text-xs text-brand-gray-600">{{ t('owner.settingsPage.saveChangesHint') }}</p>
          <p v-if="saveError" class="mb-2 text-sm text-red-600">{{ saveError }}</p>
          <p v-if="saveSuccess" class="mb-2 text-sm text-green-700">{{ t('common.saved') }}</p>
          <button type="submit" class="canva-owner-save-cta" :disabled="saving">
            {{ saving ? t('common.loading') : t('owner.settingsPage.saveChanges') }}
          </button>
        </div>
      </form>
    </AppAsyncState>

    <AppModal
      :open="addClubOpen"
      :title="t('owner.addClub.title')"
      sheet
      patterned
      max-width-class="canva-phone-shell max-w-sm"
      @close="addClubOpen = false"
    >
      <div class="canva-auth-body px-5 pb-6 pt-2">
        <OwnerAddClubForm @cancel="addClubOpen = false" @success="addClubOpen = false" />
      </div>
    </AppModal>

    <AppModal
      :open="showCourtForm"
      :title="courtFormTitle"
      sheet
      patterned
      max-width-class="canva-phone-shell max-w-sm"
      @close="closeCourtForm"
    >
      <div class="canva-auth-body px-5 pb-6 pt-2">
        <OwnerCourtForm
          :key="bulkEditCourts ? 'bulk' : (editingCourtId ?? 'new')"
          :court="courtFormCourt"
          :club-open-hour="form.openHour"
          :club-close-hour="form.closeHour"
          :saving="courtSaving"
          :bulk-edit="bulkEditCourts"
          :bulk-count="(courtsData || []).length"
          @save="saveCourt"
          @cancel="closeCourtForm"
          @delete="requestDeleteCourt"
        />
      </div>
    </AppModal>

    <CanvaConfirmSheet
      :open="Boolean(deleteCourtId)"
      :title="t('owner.settingsPage.confirmDeleteCourt')"
      :body="t('owner.settingsPage.confirmDeleteCourt')"
      :confirm-label="t('owner.settingsPage.confirmDeleteCourtAction')"
      :dismiss-label="t('common.cancel')"
      :pending="deletePending"
      danger
      @confirm="confirmDeleteCourt"
      @close="closeDeleteCourt"
    />

    <OwnerLegalFooter />
  </div>
</template>
