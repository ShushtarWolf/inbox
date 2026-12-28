<script setup lang="ts">
import { buildClubsItemListJsonLd } from '#shared/clubJsonLd.ts'
import { serializeJsonLd } from '#shared/jsonLd.ts'
import { isBookableClubListing } from '#shared/clubCatalogUi.ts'
import { toAsciiDigits } from '#shared/digits.ts'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const config = useRuntimeConfig()
const localePath = useLocalePath()
const { localizedField } = useLocalizedField()
const { formatNumber, formatWeekday, formatDayNumber, formatMonth } = useFormatters()
const { today } = useLocalDate()
const showDatePicker = ref(false)
const { pilotNoCoach } = usePilotFlags()
const { user, fetch: fetchAuth } = useAuth()
const { activeRole, pathForRole } = usePlatformRoles()
const selectedClubId = useCookie<string | null>('owner_club_id', { sameSite: 'lax' })

if (activeRole.value === 'CLUB_ADMIN' && user.value && !user.value.memberships?.length) {
  await fetchAuth()
}

const sportFilter = ref<string>((route.query.sport as string) || '')
const sort = ref((route.query.sort as string) || 'rank')
const heroSlide = ref(0)

const query = computed(() => ({
  sport: sportFilter.value || undefined,
  sort: sort.value,
  city: route.query.city as string | undefined,
}))

const [{ data: clubs, pending, error }, { data: sports }, { data: catalogClubs }] = await Promise.all([
  useFetch('/api/clubs', { query }),
  useFetch('/api/sports'),
  useFetch('/api/clubs', { key: 'clubs-catalog' }),
])

function normalizeSearch(value: string) {
  return toAsciiDigits(value).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c]+/g, ' ').trim().toLowerCase()
}

const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
watch(() => route.query.q, (value) => {
  const next = typeof value === 'string' ? value : ''
  if (next !== search.value) search.value = next
})

async function setFilter(key: 'q' | 'city' | 'date' | 'tod', value: string) {
  await router.replace({ query: { ...route.query, [key]: value || undefined } })
}

async function onSearch(value: string) {
  search.value = value
  await setFilter('q', value)
}

const selectedCity = computed(() => typeof route.query.city === 'string' ? route.query.city : '')
const cityOptions = computed(() => {
  const set = new Set<string>()
  for (const club of catalogClubs.value || []) {
    if (club.city) set.add(club.city)
  }
  if (selectedCity.value) set.add(selectedCity.value)
  return [...set].sort((a, b) => a.localeCompare(b, 'fa'))
})

const matchingClubs = computed(() => {
  const term = normalizeSearch(search.value)
  const list = clubs.value || []
  if (!term) return list
  return list.filter(club => normalizeSearch(`${club.nameFa || ''} ${club.nameEn || ''}`).includes(term))
})
const bookableOnly = computed(() => route.query.bookable === '1')
const bookableClubs = computed(() => matchingClubs.value.filter(isBookableClubListing))
const visibleClubs = computed(() => bookableOnly.value ? bookableClubs.value : matchingClubs.value)
const noBookableClubs = computed(() =>
  !pending.value && !error.value && Array.isArray(clubs.value) && bookableClubs.value.length === 0,
)
const hasOtherBookableClubs = computed(() => (catalogClubs.value || []).some(isBookableClubListing))

watch(() => route.query.sport, (value) => {
  sportFilter.value = typeof value === 'string' ? value : ''
})

async function setBookableOnly(enabled: boolean) {
  await router.replace({
    query: {
      ...route.query,
      bookable: enabled ? '1' : undefined,
    },
  })
}

async function showAllBookableClubs() {
  sportFilter.value = ''
  search.value = ''
  await router.replace({
    query: {
      ...route.query,
      sport: undefined,
      city: undefined,
      q: undefined,
      bookable: '1',
    },
  })
}

const listedSports = computed(() => {
  const set = new Set<string>()
  for (const club of catalogClubs.value || []) {
    for (const s of club.sports || []) set.add(s)
  }
  return set
})

const sportChips = computed(() => {
  const chips = [{ value: '', label: t('clubs.sportAll') }]
  if (listedSports.value.has('tennis')) chips.push({ value: 'tennis', label: t('clubs.sportTennis') })
  if (listedSports.value.has('padel')) chips.push({ value: 'padel', label: t('clubs.sportPadel') })
  return chips
})

const listTitle = computed(() => {
  if (sportFilter.value === 'tennis') return t('clubs.tennisCourtsTitle')
  if (sportFilter.value === 'padel') return t('clubs.padelCourtsTitle')
  return t('clubs.title')
})

/* Directory page owns its own H1 (not the home booking slogan). */
const heroSlides = computed(() => {
  const slides = [
    {
      title: t('clubs.directoryHeroTitle'),
      body: t('clubs.directoryHeroBody'),
      image: '/hero/tennis-court.jpg',
    },
    {
      title: t('home.bookCourt'),
      body: t('home.bookCourtHint'),
      image: '/hero/tennis-court.jpg',
    },
  ]
  if (listedSports.value.has('padel')) {
    slides.push({
      title: t('home.padelTitle'),
      body: t('home.clubSectionBody'),
      image: '/hero/padel-court.jpg',
    })
  }
  return slides
})

const activeHero = computed(() => heroSlides.value[heroSlide.value] || heroSlides.value[0])

async function setSport(value: string) {
  sportFilter.value = value
  await router.replace({
    query: {
      ...route.query,
      sport: value || undefined,
      sort: sort.value || undefined,
    },
  })
}

async function setSort(value: string) {
  sort.value = value
  await router.replace({
    query: {
      ...route.query,
      sport: sportFilter.value || undefined,
      sort: value || undefined,
    },
  })
}

const handoffDate = computed(() =>
  typeof route.query.date === 'string' && route.query.date ? route.query.date : '',
)
const handoffTod = computed(() => {
  const tod = typeof route.query.tod === 'string' ? route.query.tod : ''
  return tod === 'afternoon' || tod === 'evening' ? tod : ''
})
const availabilityDate = computed(() => handoffDate.value || today())
const datePickerValue = computed({
  get: () => availabilityDate.value,
  set: (value: string) => { void setFilter('date', value) },
})
const { data: availability } = await useFetch('/api/clubs/availability', {
  query: computed(() => ({
    date: availabilityDate.value,
    sport: sportFilter.value || undefined,
    tod: handoffTod.value || undefined,
  })),
  lazy: true,
})

function availabilityLabel(club: { id: string }) {
  const data = availability.value
  if (!data || data.date !== availabilityDate.value) return ''
  const count = (data.counts as Record<string, number>)[club.id]
  if (count == null) return ''
  return count > 0
    ? `${formatNumber(count)} سانس آزاد`
    : 'در این روز سانس آزادی نیست'
}

function clubHref(slug: string) {
  if (activeRole.value === 'CLUB_ADMIN') {
    const membership = user.value?.memberships?.find((m) => m.club.slug === slug)
    if (membership) {
      selectedClubId.value = membership.club.id
      return localePath(pathForRole('CLUB_ADMIN'))
    }
  }
  const query: Record<string, string> = {}
  if (handoffDate.value) query.date = handoffDate.value
  if (handoffTod.value) query.tod = handoffTod.value
  return localePath({ path: `/clubs/${slug}`, query })
}

function sportCourtLabel(club: { sports?: string[] }) {
  const labels = (club.sports || []).map((slug) => {
    if (slug === 'tennis') return t('clubs.sportCourtTennis')
    if (slug === 'padel') return t('clubs.sportCourtPadel')
    const sportName = sports.value?.find((item) => item.slug === slug)
    return sportName ? localizedField(sportName, 'nameFa', 'nameEn') : ''
  }).filter(Boolean)
  return [...new Set(labels)].join(' و ') || t('clubs.sportCourtGeneric')
}

function clubMeta(club: { city?: string; listProvince?: string | null; sports?: string[]; listOnly?: boolean }) {
  const place = club.listProvince
    ? [...new Set([club.listProvince, club.city].map(value => value?.trim()).filter(Boolean))].join('، ')
    : (club.city || 'تهران')
  return `${place} | ${sportCourtLabel(club)}`
}

function clubDescription(club: {
  listOnly?: boolean
  descriptionFa?: string | null
  descriptionEn?: string | null
}) {
  const description = localizedField(club as Record<string, unknown>, 'descriptionFa', 'descriptionEn') || ''
  // Imported directory descriptions often only repeat the sport and province.
  if (club.listOnly && /^(تنیس|پدل|tennis|padel)\s*·\s*[^·]+$/i.test(description.trim())) return ''
  return description
}

function clubRating(club: { rating?: number | null; reviewCount?: number }) {
  if (!club.reviewCount) return ''
  return formatNumber(Number((club.rating ?? 0).toFixed(1)))
}

/** Canva: «هزینه هر سانس: ۳۰۰ الی ۴۵۰ هزار تومان» */
function toThousand(value: number) {
  return formatNumber(Math.round(value / 1000))
}

function priceLine(club: { priceFrom?: number | null; priceTo?: number | null }) {
  if (club.priceFrom == null && club.priceTo == null) return ''
  if (club.priceFrom != null && club.priceTo != null && club.priceFrom !== club.priceTo) {
    return t('clubs.sessionPriceRange', {
      from: toThousand(club.priceFrom),
      to: toThousand(club.priceTo),
    })
  }
  return t('clubs.sessionPriceFrom', { price: toThousand(club.priceFrom ?? club.priceTo ?? 0) })
}

function clubImage(club: { image?: string | null; sports?: string[] }) {
  if (club.image) return club.image
  if (club.sports?.includes('padel')) return '/hero/padel-court.jpg'
  if (club.sports?.includes('tennis')) return '/hero/tennis-court.jpg'
  return '/hero/fitness-venue.jpg'
}

function clubImageAlt(club: { nameFa?: string; nameEn?: string }) {
  return t('home.clubImageAlt', { name: localizedField(club, 'nameFa', 'nameEn') })
}

const siteBase = computed(() => String(config.public.siteUrl || '').replace(/\/$/, '') || 'https://inboxs.ir')

useSeoMeta({
  title: () => t('clubs.seoTitle'),
  description: () => t('clubs.indexSeoDescription'),
  ogTitle: () => t('clubs.seoTitle'),
  ogDescription: () => t('clubs.indexSeoDescription'),
  ogUrl: () => `${siteBase.value}/clubs`,
  ogImage: () => `${siteBase.value}/hero/tennis-court.jpg`,
  ogType: 'website',
  twitterCard: 'summary_large_image',
  twitterImage: () => `${siteBase.value}/hero/tennis-court.jpg`,
})

useHead(() => {
  const head: { link: Array<{ rel: string; href: string }>; script?: Array<{ type: string; innerHTML: string }> } = {
    link: [{ rel: 'canonical', href: `${siteBase.value}/clubs` }],
  }
  const listUrl = `${siteBase.value}${localePath('/clubs')}`
  const jsonLd = buildClubsItemListJsonLd(
    (clubs.value || []).map((club: { slug: string; nameFa?: string; nameEn?: string }) => ({
      name: localizedField(club, 'nameFa', 'nameEn'),
      url: `${siteBase.value}${clubHref(club.slug)}`,
    })),
    { name: listTitle.value, url: listUrl },
  )
  if (jsonLd) {
    head.script = [{ type: 'application/ld+json', innerHTML: serializeJsonLd(jsonLd) }]
  }
  return head
})

function nextHero() {
  heroSlide.value = (heroSlide.value + 1) % heroSlides.value.length
}

function prevHero() {
  heroSlide.value = (heroSlide.value - 1 + heroSlides.value.length) % heroSlides.value.length
}

const { onPointerDown: onHeroPointerDown, onPointerUp: onHeroPointerUp } = useSwipePager(
  heroSlide,
  () => heroSlides.value.length,
)
</script>

<template>
  <div class="tail-page-stack canva-clubs-page animate-fade-in">
    <CanvaPublicChrome />

    <section class="canva-hero canva-hero-home" @pointerdown="onHeroPointerDown" @pointerup="onHeroPointerUp">
      <CanvaHeroImg
        :key="activeHero?.image"
        :src="activeHero?.image || '/hero/tennis-court.jpg'"
        :alt="activeHero?.title ? t('home.heroImageAlt', { title: activeHero.title }) : t('home.bookCourt')"
        img-class="canva-hero-media canva-hero-media-bw"
        fetchpriority="high"
      />
      <div class="canva-hero-scrim" aria-hidden="true" />
      <div class="canva-hero-content canva-hero-home-content">
        <div class="space-y-2" :key="heroSlide">
          <h1 class="canva-hero-title">{{ activeHero?.title }}</h1>
          <p class="max-w-sm text-sm text-white/90">{{ activeHero?.body }}</p>
        </div>
      </div>
        <div class="canva-hero-controls">
          <button
            type="button"
            class="canva-hero-arrow"
            :aria-label="t('common.carouselPrev')"
            @click.stop.prevent="prevHero"
          >
            <AppIcon name="chevron_right" size="md" />
          </button>
          <div class="canva-hero-dots">
            <button
              v-for="(_, index) in heroSlides"
              :key="index"
              type="button"
              class="canva-hero-dot"
              :class="index === heroSlide ? 'canva-hero-dot-active' : 'canva-hero-dot-idle'"
              :aria-label="t('common.carouselSlide', { current: formatNumber(index + 1), total: formatNumber(heroSlides.length) })"
              :aria-current="index === heroSlide ? 'true' : undefined"
              @click.stop.prevent="heroSlide = index"
            />
          </div>
          <button
            type="button"
            class="canva-hero-arrow"
            :aria-label="t('common.carouselNext')"
            @click.stop.prevent="nextHero"
          >
            <AppIcon name="chevron_left" size="md" />
          </button>
        </div>
    </section>

    <!-- Rectangular short chips, right-grouped (justify-start in RTL) -->
    <div class="canva-clubs-chip-row">
      <button
        v-for="chip in sportChips"
        :key="chip.value || 'all'"
        type="button"
        class="canva-clubs-chip"
        :class="sportFilter === chip.value ? 'canva-clubs-chip-active' : 'canva-clubs-chip-idle'"
        @click="setSport(chip.value)"
      >
        {{ chip.label }}
      </button>
    </div>
    <div class="grid grid-cols-2 gap-2 min-[700px]:grid-cols-3" data-testid="clubs-search-filters">
      <label for="clubs-name-search" class="col-span-2 flex min-w-0 flex-col gap-1 text-start text-xs font-bold text-[#2c2c2a] min-[700px]:col-span-1">
        نام باشگاه
        <input
          id="clubs-name-search"
          :value="search"
          type="search"
          class="min-h-11 w-full min-w-0 border border-[#2c2c2a]/20 bg-white px-3 py-2 text-start text-sm font-normal"
          placeholder="جست‌وجوی نام باشگاه"
          data-testid="clubs-name-search"
          @input="onSearch(($event.target as HTMLInputElement).value)"
        >
      </label>
      <label for="clubs-city-filter" class="flex min-w-0 flex-col gap-1 text-start text-xs font-bold text-[#2c2c2a]">
        {{ t('home.heroSearchWhere') }}
        <select
          id="clubs-city-filter"
          :value="selectedCity"
          class="min-h-11 w-full min-w-0 border border-[#2c2c2a]/20 bg-white px-3 py-2 text-start text-sm font-normal"
          data-testid="clubs-city-filter"
          @change="setFilter('city', ($event.target as HTMLSelectElement).value)"
        >
          <option value="">{{ t('clubs.allCities') }}</option>
          <option v-for="city in cityOptions" :key="city" :value="city">{{ city }}</option>
        </select>
      </label>
      <div class="flex min-w-0 flex-col gap-1 text-start text-xs font-bold text-[#2c2c2a]">
        <span id="clubs-date-filter-label">{{ t('home.heroSearchDate') }}</span>
        <button
          id="clubs-date-filter"
          aria-labelledby="clubs-date-filter-label clubs-date-filter"
          type="button"
          class="flex min-h-11 w-full min-w-0 items-center justify-between gap-1 border border-[#2c2c2a]/20 bg-white px-3 py-2 text-start text-sm font-normal tabular-nums"
          data-testid="clubs-date-filter"
          @click="showDatePicker = true"
        >
          <span class="truncate">{{ formatWeekday(availabilityDate) }} {{ formatDayNumber(availabilityDate) }} {{ formatMonth(availabilityDate) }}</span>
          <AppIcon name="calendar_month" size="sm" />
        </button>
      </div>
    </div>

    <div v-if="selectedCity || handoffDate || search || handoffTod" class="flex flex-wrap items-center gap-2" aria-label="فیلترهای انتخاب‌شده">
      <button v-if="selectedCity" type="button" class="inline-flex min-h-9 items-center gap-2 border border-[#2c2c2a]/20 bg-[#f4efe9] px-3 text-xs text-[#2c2c2a]" :aria-label="`حذف فیلتر شهر ${selectedCity}`" @click="setFilter('city', '')">
        شهر: {{ selectedCity }} <span aria-hidden="true">×</span>
      </button>
      <button v-if="handoffDate" type="button" class="inline-flex min-h-9 items-center gap-2 border border-[#2c2c2a]/20 bg-[#f4efe9] px-3 text-xs text-[#2c2c2a] tabular-nums" aria-label="حذف فیلتر تاریخ" @click="setFilter('date', '')">
        تاریخ: {{ formatDayNumber(handoffDate) }} {{ formatMonth(handoffDate) }} <span aria-hidden="true">×</span>
      </button>
      <button v-if="search" type="button" class="inline-flex min-h-9 max-w-full items-center gap-2 border border-[#2c2c2a]/20 bg-[#f4efe9] px-3 text-xs text-[#2c2c2a]" aria-label="حذف جست‌وجوی نام" @click="onSearch('')">
        <span class="truncate">نام: {{ search }}</span> <span aria-hidden="true">×</span>
      </button>
      <button v-if="handoffTod" type="button" class="inline-flex min-h-9 items-center gap-2 border border-[#2c2c2a]/20 bg-[#f4efe9] px-3 text-xs text-[#2c2c2a]" aria-label="حذف فیلتر زمان" @click="setFilter('tod', '')">
        {{ handoffTod === 'afternoon' ? 'عصر' : 'شب' }} <span aria-hidden="true">×</span>
      </button>
    </div>

    <AppModal
      :open="showDatePicker"
      sheet
      patterned
      :title="t('home.heroSearchDateHint')"
      max-width-class="canva-phone-shell max-w-sm"
      @close="showDatePicker = false"
    >
      <div class="px-4 pb-5 pt-2">
        <AppJalaliCalendar v-model="datePickerValue" :min-date="today()" selected-tone="charcoal" @select="showDatePicker = false" />
      </div>
    </AppModal>

    <NuxtLink
      v-if="!pilotNoCoach"
      :to="localePath('/coaches')"
      class="canva-clubs-coach-link"
    >
      <span class="canva-clubs-coach-ico">
        <AppIcon name="sports" size="sm" />
      </span>
      <span class="min-w-0 flex-1 text-start">
        <b>{{ t('home.findCoach') }}</b>
        <small>{{ t('home.findCoachHint') }}</small>
      </span>
      <AppIcon name="chevron_left" size="sm" />
    </NuxtLink>

    <section class="space-y-3">
      <!-- Title+subtitle RIGHT, «مرتب سازی» LEFT — not in chip row -->
      <div class="canva-clubs-section-head">
        <div class="canva-clubs-section-copy">
          <h2 class="canva-clubs-section-title">{{ listTitle }}</h2>
          <p class="canva-clubs-section-subtitle">{{ t('home.suggestionsBody') }}</p>
        </div>
        <label class="canva-clubs-sort">
          <span>{{ t('clubs.sortLabel') }}</span>
          <AppIcon name="sort" size="sm" />
          <select
            :value="sort"
            class="canva-clubs-sort-select"
            @change="setSort(($event.target as HTMLSelectElement).value)"
          >
            <option value="rank">{{ t('clubs.sort.rank') }}</option>
            <option value="rating">{{ t('clubs.sort.rating') }}</option>
            <option value="price">{{ t('clubs.sort.price') }}</option>
          </select>
        </label>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <label for="clubs-bookable-filter" class="inline-flex min-h-11 cursor-pointer items-center gap-2 text-start text-sm font-semibold text-[#2c2c2a]">
          <input
            type="checkbox"
            class="h-4 w-4 shrink-0 accent-[#C41E1E]"
            :checked="bookableOnly"
            id="clubs-bookable-filter"
            data-testid="clubs-bookable-filter"
            @change="setBookableOnly(($event.target as HTMLInputElement).checked)"
          >
          {{ t('clubs.bookableOnly') }}
        </label>
        <p v-if="!pending && !error && matchingClubs.length" class="text-start text-xs text-brand-gray-600 tabular-nums" aria-live="polite">
          {{ t('clubs.bookableCount', { bookable: formatNumber(bookableClubs.length), total: formatNumber(matchingClubs.length) }) }}
        </p>
      </div>

      <div
        v-if="noBookableClubs"
        role="status"
        class="border border-[#b68a3b] bg-[#f3e9d3] p-4 text-start text-sm leading-7 text-[#2c2c2a]"
        data-testid="clubs-no-bookable"
      >
        <p class="font-bold">{{ t('clubs.noBookableTitle') }}</p>
        <p v-if="matchingClubs.length && !bookableOnly">{{ t('clubs.noBookableBody') }}</p>
        <button
          v-if="hasOtherBookableClubs"
          type="button"
          class="mt-2 min-h-11 border border-[#2c2c2a] bg-white px-4 py-2 text-sm font-semibold text-[#2c2c2a]"
          @click="showAllBookableClubs"
        >
          {{ t('clubs.showAllBookable') }}
        </button>
      </div>

      <AppAsyncState v-if="!(noBookableClubs && !visibleClubs.length)" :pending="pending" :error="error" :empty="!visibleClubs.length" skeleton-variant="table">
        <div class="canva-court-card-grid">
          <NuxtLink
            v-for="club in visibleClubs"
            :key="club.id"
            :to="clubHref(club.slug)"
            class="canva-court-card"
          >
            <CanvaHeroImg :src="clubImage(club)" :alt="clubImageAlt(club)" loading="lazy" />
            <div class="canva-court-card-body">
              <!-- RTL: text first → right; CTA second → left -->
              <div class="canva-court-card-copy">
                <p class="canva-court-card-title">{{ localizedField(club, 'nameFa', 'nameEn') }}</p>
                <p class="canva-court-card-meta">
                  {{ clubMeta(club) }}
                  <template v-if="clubRating(club)">
                    <span class="text-white/50">|</span>
                    <span class="canva-court-card-rating !mt-0 inline-flex">
                      {{ clubRating(club) }}
                      <span class="canva-court-card-star" aria-hidden="true">★</span>
                    </span>
                  </template>
                </p>
                <p
                  v-if="clubDescription(club)"
                  class="canva-court-card-desc"
                >
                  {{ clubDescription(club) }}
                </p>
                <p v-if="club.listOnly" class="canva-court-card-price">{{ t('clubs.listOnlyBadge') }}</p>
                <p v-else-if="priceLine(club)" class="canva-court-card-price tabular-nums">{{ priceLine(club) }}</p>
                <p v-if="!club.listOnly && availabilityLabel(club)" class="canva-court-card-price tabular-nums" data-testid="club-card-availability">
                  {{ availabilityLabel(club) }}
                </p>
              </div>
              <span class="canva-court-card-cta">{{ club.listOnly ? t('clubs.listOnlyCta') : t('home.bookNow') }}</span>
            </div>
          </NuxtLink>
        </div>
      </AppAsyncState>
    </section>

    <LegalFaq class="max-w-none px-0" faq-key="legal.sitewideFaq" page-url-path="/clubs" with-hub-discovery />
  </div>
</template>
