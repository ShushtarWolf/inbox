<script setup lang="ts">
import type { Map as LeafletMap, Marker as LeafletMarker } from 'leaflet'
import { clubsForHomeMap, type HomeMapClub } from '#shared/clubMapCoords.ts'
import { isBookableClubListing } from '#shared/clubCatalogUi.ts'

const props = defineProps<{
  clubs: HomeMapClub[]
  city?: string
  sport?: string
}>()

const { t } = useI18n()
const localePath = useLocalePath()
const { localizedField } = useLocalizedField()

const mapEl = ref<HTMLElement | null>(null)
const selectedId = ref<string | null>(null)

const pins = computed(() => clubsForHomeMap(props.clubs, {
  city: props.city,
  sport: props.sport,
}))

const selected = computed(() => pins.value.find((club) => club.id === selectedId.value) || pins.value[0] || null)

let map: LeafletMap | null = null
let markers: LeafletMarker[] = []
let leaflet: typeof import('leaflet') | null = null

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

async function renderMap() {
  if (!import.meta.client || !mapEl.value) return
  if (!leaflet) {
    leaflet = await import('leaflet')
    await import('leaflet/dist/leaflet.css')
  }
  const L = leaflet
  if (!map) {
    map = L.map(mapEl.value, {
      scrollWheelZoom: false,
      attributionControl: true,
    })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map)
  }

  for (const marker of markers) marker.remove()
  markers = []

  const ordered = [...pins.value].sort((left, right) => Number(isBookableClubListing(left)) - Number(isBookableClubListing(right)))
  const bounds: Array<[number, number]> = []
  for (const club of ordered) {
    const bookable = isBookableClubListing(club)
    const icon = L.divIcon({
      className: 'home-club-map-marker-wrap',
      html: `<span class="home-club-map-marker ${bookable ? 'is-bookable' : 'is-list'}"></span>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    })
    const marker = L.marker([club.lat, club.lng], {
      icon,
      zIndexOffset: bookable ? 600 : 0,
      title: localizedField(club, 'nameFa', 'nameEn'),
      keyboard: true,
    }).addTo(map)
    marker.on('click', () => selectClub(club.id))
    markers.push(marker)
    bounds.push([club.lat, club.lng])
  }

  if (!pins.value.some((club) => club.id === selectedId.value)) {
    selectedId.value = pins.value.find((club) => isBookableClubListing(club))?.id || pins.value[0]?.id || null
  }

  if (bounds.length === 1) {
    map.setView(bounds[0], 12)
  } else if (bounds.length > 1) {
    map.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 })
  } else {
    map.setView([32.4, 53.7], 5)
  }
  map.invalidateSize()
}

watch(pins, () => {
  void renderMap()
}, { deep: true })

onMounted(() => {
  void renderMap()
})

onBeforeUnmount(() => {
  map?.remove()
  map = null
  markers = []
})
</script>

<template>
  <section v-if="pins.length" class="home-club-map" data-home-club-map>
    <div class="home-club-map-head">
      <h2>{{ t('home.mapSectionTitle') }}</h2>
      <p>{{ t('home.mapSectionBody') }}</p>
    </div>
    <div class="home-club-map-legend">
      <span>
        <i class="home-club-map-swatch is-bookable" aria-hidden="true" />
        {{ t('home.mapLegendBookable') }}
      </span>
      <span>
        <i class="home-club-map-swatch is-list" aria-hidden="true" />
        {{ t('clubs.listOnlyBadge') }}
      </span>
    </div>
    <div
      ref="mapEl"
      class="home-club-map-frame"
      role="application"
      :aria-label="t('home.mapSectionTitle')"
    />
    <div v-if="selected" class="home-club-map-card">
      <div class="min-w-0">
        <p class="home-club-map-card-kicker">{{ t('home.mapSelectedLabel') }}</p>
        <strong>{{ localizedField(selected, 'nameFa', 'nameEn') }}</strong>
        <small>
          {{ selected.city }} | {{ sportLabel(selected) }}
          ·
          {{ isBookableClubListing(selected) ? t('home.mapLegendBookable') : t('clubs.listOnlyBadge') }}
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
