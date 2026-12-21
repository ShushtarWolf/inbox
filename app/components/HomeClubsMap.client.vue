<script setup lang="ts">
import maplibregl, { type Map as MapLibreMap, type Marker } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'

export type HomeMapClub = {
  id: string
  slug: string
  nameFa: string
  nameEn?: string | null
  city?: string | null
  district?: string | null
  lat?: number | null
  lng?: number | null
  priceFrom?: number | null
  rating?: number | null
  reviewCount?: number
  sports?: string[]
}

const props = withDefaults(defineProps<{
  clubs: HomeMapClub[]
  city?: string
  sport?: string
  hrefForClub: (slug: string) => string
  bookHrefForClub?: (slug: string) => string
}>(), {
  city: '',
  sport: '',
})

const { t } = useI18n()
const { localizedField } = useLocalizedField()
const { formatCurrency, formatNumber } = useFormatters()

const rootEl = ref<HTMLElement | null>(null)
const mapEl = ref<HTMLElement | null>(null)
const selectedSlug = ref<string | null>(null)

const mappableClubs = computed(() => {
  const city = props.city.trim()
  const sport = props.sport.trim()
  return (props.clubs || []).filter((club) => {
    if (typeof club.lat !== 'number' || typeof club.lng !== 'number') return false
    if (!Number.isFinite(club.lat) || !Number.isFinite(club.lng)) return false
    if (city && club.city !== city) return false
    if (sport && !(club.sports || []).includes(sport)) return false
    return true
  })
})

const selectedClub = computed(() => {
  const list = mappableClubs.value
  if (!list.length) return null
  return list.find((club) => club.slug === selectedSlug.value) || list[0] || null
})

const visible = computed(() => mappableClubs.value.length >= 1)

let map: MapLibreMap | null = null
const markers = new Map<string, Marker>()
let resizeObserver: ResizeObserver | null = null

function syncSelectedSlug() {
  const list = mappableClubs.value
  if (!list.length) {
    selectedSlug.value = null
    return
  }
  if (!selectedSlug.value || !list.some((club) => club.slug === selectedSlug.value)) {
    selectedSlug.value = list[0]?.slug || null
  }
}

function clearMarkers() {
  for (const marker of markers.values()) marker.remove()
  markers.clear()
}

function buildMarkerElement(club: HomeMapClub) {
  const label = localizedField(club, 'nameFa', 'nameEn')
  const button = document.createElement('button')
  button.type = 'button'
  button.classList.add('home-clubs-map-marker')
  if (selectedSlug.value === club.slug) button.classList.add('home-clubs-map-marker-active')
  button.setAttribute('aria-label', label)
  button.title = label
  button.innerHTML = '<span class="home-clubs-map-marker-dot" aria-hidden="true"></span>'
  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    selectedSlug.value = club.slug
  })
  return button
}

function refreshMarkerStyles() {
  for (const [slug, marker] of markers.entries()) {
    const el = marker.getElement()
    el.classList.add('home-clubs-map-marker')
    el.classList.toggle('home-clubs-map-marker-active', selectedSlug.value === slug)
  }
}

function fitToClubs(clubs: HomeMapClub[], animate = false) {
  if (!map || !clubs.length) return
  if (clubs.length === 1) {
    const only = clubs[0]!
    map.easeTo({
      center: [only.lng as number, only.lat as number],
      zoom: 12,
      duration: animate ? 450 : 0,
    })
    return
  }
  const bounds = new maplibregl.LngLatBounds()
  for (const club of clubs) {
    bounds.extend([club.lng as number, club.lat as number])
  }
  map.fitBounds(bounds, {
    padding: { top: 48, bottom: 40, left: 40, right: 40 },
    maxZoom: 12,
    duration: animate ? 450 : 0,
  })
}

function renderMarkers() {
  if (!map) return
  clearMarkers()
  const clubs = mappableClubs.value
  for (const club of clubs) {
    const marker = new maplibregl.Marker({ element: buildMarkerElement(club), anchor: 'bottom' })
      .setLngLat([club.lng as number, club.lat as number])
      .addTo(map)
    markers.set(club.slug, marker)
  }
  fitToClubs(clubs, false)
  refreshMarkerStyles()
}

function ensureMap() {
  if (!import.meta.client || !mapEl.value || map || !visible.value) return

  map = new maplibregl.Map({
    container: mapEl.value,
    style: {
      version: 8,
      sources: {
        osm: {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          attribution: '© OpenStreetMap contributors',
          maxzoom: 19,
        },
      },
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
    },
    center: [51.389, 35.689],
    zoom: 5,
    attributionControl: { compact: true },
    // Dedicated section map — allow one-finger pan on mobile (no ctrl/two-finger gate).
    cooperativeGestures: false,
  })

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left')
  map.on('load', () => {
    renderMarkers()
    map?.resize()
  })

  if (typeof ResizeObserver !== 'undefined' && rootEl.value) {
    resizeObserver = new ResizeObserver(() => map?.resize())
    resizeObserver.observe(rootEl.value)
  }
}

function selectClub(slug: string) {
  selectedSlug.value = slug
}

function clubMeta(club: HomeMapClub) {
  const parts = [club.city || ''].filter(Boolean)
  if (club.district) parts.push(club.district)
  if (club.reviewCount && club.rating != null) {
    parts.push(`${formatNumber(Number(club.rating.toFixed(1)))} ★`)
  }
  return parts.join(' · ')
}

watch(mappableClubs, () => {
  syncSelectedSlug()
  if (!map) {
    ensureMap()
    return
  }
  renderMarkers()
}, { immediate: true })

watch(selectedSlug, (slug) => {
  refreshMarkerStyles()
  if (!map || !slug) return
  const club = mappableClubs.value.find((item) => item.slug === slug)
  if (!club) return
  map.easeTo({
    center: [club.lng as number, club.lat as number],
    zoom: Math.max(map.getZoom(), 11),
    duration: 400,
  })
})

watch(visible, (isVisible) => {
  if (isVisible) {
    nextTick(() => ensureMap())
    return
  }
  clearMarkers()
  map?.remove()
  map = null
})

onMounted(() => {
  syncSelectedSlug()
  nextTick(() => ensureMap())
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  clearMarkers()
  map?.remove()
  map = null
})
</script>

<template>
  <section
    v-if="visible"
    ref="rootEl"
    class="home-clubs-map canva-rail-section space-y-3"
    data-testid="home-clubs-map"
  >
    <div class="text-start">
      <h2 class="text-lg font-bold text-brand-primary">{{ t('home.mapSectionTitle') }}</h2>
      <p class="text-xs text-brand-gray-600">{{ t('home.mapSectionBody') }}</p>
    </div>

    <div class="home-clubs-map-shell border border-brand-gray-200 bg-white">
      <div ref="mapEl" class="home-clubs-map-canvas" role="presentation" />

      <div
        v-if="mappableClubs.length"
        class="home-clubs-map-chips flex gap-2 overflow-x-auto border-t border-brand-gray-200 bg-[#faf7f2] p-3"
      >
        <button
          v-for="club in mappableClubs"
          :key="club.id"
          type="button"
          class="home-clubs-map-chip shrink-0 border px-3 py-2 text-start"
          :class="selectedSlug === club.slug
            ? 'border-brand-primary bg-brand-primary text-white'
            : 'border-brand-gray-200 bg-white text-brand-navy'"
          @click="selectClub(club.slug)"
        >
          <p class="text-xs font-bold">{{ localizedField(club, 'nameFa', 'nameEn') }}</p>
          <p
            class="mt-0.5 text-[11px] font-bold tabular-nums"
            :class="selectedSlug === club.slug ? 'text-white/85' : 'text-brand-primary'"
          >
            <template v-if="club.priceFrom != null">{{ formatCurrency(club.priceFrom) }}</template>
            <template v-else>{{ club.city }}</template>
          </p>
        </button>
      </div>
    </div>

    <div
      v-if="selectedClub"
      class="home-clubs-map-card border border-brand-gray-200 bg-brand-cream/60 p-4 text-start"
    >
      <p class="text-xs font-bold text-brand-primary">{{ t('home.mapSelectedLabel') }}</p>
      <h3 class="mt-1 text-lg font-bold text-brand-navy">
        {{ localizedField(selectedClub, 'nameFa', 'nameEn') }}
      </h3>
      <p v-if="clubMeta(selectedClub)" class="mt-1 text-xs text-brand-gray-600">
        {{ clubMeta(selectedClub) }}
      </p>
      <p
        v-if="selectedClub.priceFrom != null"
        class="mt-2 text-sm font-bold tabular-nums text-brand-primary"
      >
        {{ formatCurrency(selectedClub.priceFrom) }}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <NuxtLink
          :to="hrefForClub(selectedClub.slug)"
          class="inline-flex min-h-11 flex-1 items-center justify-center border border-brand-primary px-4 py-2.5 text-sm font-bold text-brand-primary"
        >
          {{ t('common.detail') }}
        </NuxtLink>
        <NuxtLink
          :to="(bookHrefForClub || hrefForClub)(selectedClub.slug)"
          class="inline-flex min-h-11 flex-1 items-center justify-center bg-brand-primary px-4 py-2.5 text-sm font-bold text-white"
        >
          {{ t('home.clubCta') }}
        </NuxtLink>
      </div>
    </div>
  </section>
</template>
