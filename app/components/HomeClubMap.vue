<script setup lang="ts">
import { isBookableClubListing } from '#shared/clubCatalogUi.ts'
import {
  clubsForHomeMap,
  projectHomeMapPin,
  type HomeMapClub,
  type HomeMapViewId,
} from '#shared/clubMapCoords.ts'

const props = defineProps<{
  clubs: HomeMapClub[]
  city?: string
  sport?: string
}>()

const { t } = useI18n()
const localePath = useLocalePath()
const { localizedField } = useLocalizedField()

const selectedId = ref<string | null>(null)
const zoom = ref(1)
const isDesktop = ref(false)

const pins = computed(() => clubsForHomeMap(props.clubs, {
  city: props.city,
  sport: props.sport,
}))

const selected = computed(() => pins.value.find((club) => club.id === selectedId.value) || pins.value[0] || null)

const iranView = computed<HomeMapViewId>(() => (isDesktop.value ? 'iran-d' : 'iran-m'))
const tehranView = computed<HomeMapViewId>(() => (isDesktop.value ? 'tehran-d' : 'tehran-m'))
const iranSrc = computed(() => (isDesktop.value ? '/home-map/map-iran-d.png' : '/home-map/map-iran-m.png'))
const tehranSrc = computed(() => (isDesktop.value ? '/home-map/map-tehran-d.png' : '/home-map/map-tehran-m.png'))

function clubHref(slug: string) {
  return localePath(`/clubs/${slug}`)
}

function sportLabel(club: HomeMapClub) {
  if (club.sports?.includes('padel') && !club.sports?.includes('tennis')) return t('clubs.sportPadel')
  if (club.sports?.includes('tennis')) return t('clubs.sportTennis')
  return t('clubs.sportCourtGeneric')
}

function selectClub(id: string) {
  selectedId.value = id
}

function pinStyle(lat: number, lng: number, viewId: HomeMapViewId, bookable: boolean, inset = false) {
  const point = projectHomeMapPin(lat, lng, viewId)
  const size = inset
    ? (bookable ? (isDesktop.value ? 26 : 20) : (isDesktop.value ? 21 : 16))
    : (bookable ? (isDesktop.value ? 30 : 24) : (isDesktop.value ? 24 : 19))
  return {
    left: `${point.xPct}%`,
    top: `${point.yPct}%`,
    width: `${size}px`,
    height: `${Math.round(size * 1.3)}px`,
    display: point.visible ? undefined : 'none',
  }
}

function tehranPins() {
  return pins.value.filter((club) => projectHomeMapPin(club.lat, club.lng, tehranView.value).visible)
}

function bumpZoom(delta: number) {
  zoom.value = Math.min(2.2, Math.max(1, Number((zoom.value + delta).toFixed(2))))
}

function syncViewport() {
  if (!import.meta.client) return
  isDesktop.value = window.matchMedia('(min-width: 431px)').matches
}

watch(pins, (next) => {
  if (!next.some((club) => club.id === selectedId.value)) {
    selectedId.value = next.find((club) => isBookableClubListing(club))?.id || next[0]?.id || null
  }
}, { immediate: true })

onMounted(() => {
  syncViewport()
  window.addEventListener('resize', syncViewport)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', syncViewport)
})
</script>

<template>
  <section v-if="pins.length" class="home-club-map" data-home-club-map>
    <svg class="home-club-map-pindef" width="0" height="0" aria-hidden="true">
      <defs>
        <symbol id="home-club-pinshape" viewBox="0 0 20 26">
          <path d="M10 25.2C10 25.2 18.6 15.6 18.6 9.6A8.6 8.6 0 1 0 1.4 9.6C1.4 15.6 10 25.2 10 25.2Z" fill="currentColor" stroke="#fff" stroke-width="1.6" />
          <circle cx="10" cy="9.5" r="3.1" fill="#fff" />
        </symbol>
      </defs>
    </svg>

    <div class="home-club-map-top">
      <div class="home-m3-sh">
        <div>
          <h2>{{ t('home.mapSectionTitle') }}</h2>
          <p class="home-m3-sub">{{ t('home.mapSectionBody') }}</p>
        </div>
      </div>
      <div class="home-club-map-legend">
        <span>
          <svg viewBox="0 0 20 26" class="is-bookable" aria-hidden="true"><use href="#home-club-pinshape" /></svg>
          {{ t('home.mapLegendBookable') }}
        </span>
        <span>
          <svg viewBox="0 0 20 26" class="is-list" aria-hidden="true"><use href="#home-club-pinshape" /></svg>
          {{ t('home.mapLegendListOnly') }}
        </span>
      </div>
    </div>

    <div class="home-club-map-frame">
      <div class="home-club-map-stage" :style="{ transform: `scale(${zoom})` }">
        <img
          class="home-club-map-tiles pointer-events-none"
          :src="iranSrc"
          :alt="t('home.mapSectionTitle')"
        >
        <button
          v-for="club in pins"
          :key="`iran-${club.id}`"
          type="button"
          class="home-club-map-pin"
          :class="{
            'is-bookable': isBookableClubListing(club),
            'is-list': !isBookableClubListing(club),
            'is-selected': selected?.id === club.id,
          }"
          :style="pinStyle(club.lat, club.lng, iranView, isBookableClubListing(club))"
          :title="localizedField(club, 'nameFa', 'nameEn')"
          :aria-label="localizedField(club, 'nameFa', 'nameEn')"
          :aria-pressed="selected?.id === club.id"
          @click="selectClub(club.id)"
        >
          <svg viewBox="0 0 20 26" aria-hidden="true"><use href="#home-club-pinshape" /></svg>
        </button>
      </div>

      <div class="home-club-map-zoom" dir="ltr">
        <button type="button" :aria-label="t('home.mapZoomIn')" @click="bumpZoom(0.25)">+</button>
        <button type="button" :aria-label="t('home.mapZoomOut')" @click="bumpZoom(-0.25)">−</button>
      </div>

      <div v-if="tehranPins().length" class="home-club-map-inset">
        <span class="home-club-map-inset-label">{{ t('home.mapTehranInset') }}</span>
        <img
          class="pointer-events-none"
          :src="tehranSrc"
          :alt="t('home.mapTehranInset')"
        >
        <button
          v-for="club in tehranPins()"
          :key="`tehran-${club.id}`"
          type="button"
          class="home-club-map-pin is-inset"
          :class="{
            'is-bookable': isBookableClubListing(club),
            'is-list': !isBookableClubListing(club),
            'is-selected': selected?.id === club.id,
          }"
          :style="pinStyle(club.lat, club.lng, tehranView, isBookableClubListing(club), true)"
          :title="localizedField(club, 'nameFa', 'nameEn')"
          :aria-label="localizedField(club, 'nameFa', 'nameEn')"
          @click="selectClub(club.id)"
        >
          <svg viewBox="0 0 20 26" aria-hidden="true"><use href="#home-club-pinshape" /></svg>
        </button>
      </div>
      <span class="home-club-map-attr">© OpenStreetMap</span>
    </div>

    <div v-if="selected" class="home-club-map-card">
      <div class="min-w-0">
        <p class="home-club-map-card-kicker">{{ t('home.mapSelectedLabel') }}</p>
        <strong>{{ localizedField(selected, 'nameFa', 'nameEn') }}</strong>
        <small>
          <svg viewBox="0 0 20 26" aria-hidden="true"><use href="#home-club-pinshape" /></svg>
          {{ selected.city }} | {{ sportLabel(selected) }}
          ·
          {{ isBookableClubListing(selected) ? t('home.mapLegendBookable') : t('home.mapLegendListOnly') }}
        </small>
      </div>
      <NuxtLink
        :to="clubHref(selected.slug)"
        class="home-club-map-card-cta"
        :class="{ 'is-list': !isBookableClubListing(selected) }"
      >
        {{ isBookableClubListing(selected) ? t('home.clubCta') : t('clubs.listOnlyCta') }}
      </NuxtLink>
    </div>
  </section>
</template>
