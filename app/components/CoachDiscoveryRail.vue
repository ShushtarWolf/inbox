<script setup lang="ts">
import { formatCoachCardMeta } from '#shared/coachDisplay.ts'
import { translateCoachSpecialty } from '#shared/coachSpecialty.ts'

type CoachRailItem = {
  id: string
  slug?: string
  nameFa: string
  nameEn?: string
  city?: string
  photo?: string | null
  sessionPrice: number
  rating?: number | null
  reviewCount?: number
  specialties?: string[]
  hasAvailability?: boolean
  sport?: { nameFa: string; nameEn?: string } | null
}

const { t } = useI18n()
const localePath = useLocalePath()
const { localizedField } = useLocalizedField()
const { pilotNoCoach } = usePilotFlags()
const { formatCurrency } = useFormatters()

const { data: coaches } = await useFetch<CoachRailItem[]>('/api/coaches', {
  query: { sort: 'rank' },
  immediate: !pilotNoCoach.value,
  default: () => [],
})

const items = computed(() => (coaches.value || []).slice(0, 3))
const visible = computed(() => !pilotNoCoach.value)

function coachHref(coach: CoachRailItem) {
  return localePath(`/coaches/${coach.slug || coach.id}`)
}

function coachMeta(coach: CoachRailItem) {
  return formatCoachCardMeta({
    city: coach.city,
    rating: coach.rating,
    reviewCount: coach.reviewCount,
    noReviewsLabel: t('coaches.noReviewsYet'),
  })
}

function specialtyLine(coach: CoachRailItem) {
  const first = coach.specialties?.[0]
  if (!first) return coach.sport ? localizedField(coach.sport, 'nameFa', 'nameEn') : ''
  return translateCoachSpecialty(t, first)
}
</script>

<template>
  <section v-if="visible" class="space-y-3">
    <div class="flex items-end justify-between gap-3">
      <div class="text-start">
        <h2 class="text-lg font-bold text-brand-primary">{{ t('home.coachSectionTitle') }}</h2>
        <p class="text-xs text-brand-gray-600">{{ t('home.coachSectionBody') }}</p>
      </div>
      <NuxtLink
        :to="localePath('/coaches')"
        class="inline-flex items-center gap-0.5 text-xs font-medium text-brand-gray-600"
      >
        {{ t('home.seeAll') }}
        <AppIcon name="chevron_left" size="sm" />
      </NuxtLink>
    </div>

    <div v-if="items.length" class="canva-coach-grid">
      <NuxtLink
        v-for="coach in items"
        :key="coach.id"
        :to="coachHref(coach)"
        class="canva-coach-card"
      >
        <img
          :src="coach.photo || '/placeholders/coach.svg'"
          :style="!coach.photo || coach.photo === '/placeholders/coach.svg' ? { objectFit: 'contain', background: '#f4efe9' } : undefined"
          :alt="localizedField(coach, 'nameFa', 'nameEn')"
          loading="lazy"
          decoding="async"
        />
        <div class="canva-coach-card-body">
          <div class="canva-coach-card-copy">
            <p class="canva-coach-card-title">{{ localizedField(coach, 'nameFa', 'nameEn') }}</p>
            <p class="canva-coach-card-meta">{{ coachMeta(coach) }}</p>
            <p v-if="specialtyLine(coach)" class="canva-coach-card-meta">{{ specialtyLine(coach) }}</p>
            <p class="canva-coach-card-meta tabular-nums">{{ formatCurrency(coach.sessionPrice) }} برای هر جلسه</p>
            <p v-if="!coach.hasAvailability" class="canva-coach-card-meta">فعلاً زمان آزادی ثبت نشده است</p>
          </div>
          <span class="canva-coach-card-cta">{{ coach.hasAvailability ? t('home.bookNow') : 'مشاهده پروفایل' }}</span>
        </div>
      </NuxtLink>
    </div>

    <CanvaEmptyState
      v-else
      :title="t('competitions.comingSoon')"
      icon="sports"
    />
  </section>
</template>

<style scoped>
.canva-coach-card {
  display: flex;
  flex-direction: column;
  aspect-ratio: auto;
  padding-top: 110px;
  background: #fff;
  border: 1px solid rgba(44, 44, 42, 0.12);
  color: #2c2c2a !important;
}

.canva-coach-card img {
  inset: 0 0 auto;
  height: 110px;
  opacity: 1;
  filter: none;
}

.canva-coach-card::after {
  display: none;
}

.canva-coach-card-body {
  flex: 1;
  height: auto;
  justify-content: flex-start;
  background: #fff;
}

.canva-coach-card-cta {
  margin-top: auto;
}


.canva-coach-card-title,
.canva-coach-card-meta {
  display: block;
  color: #2c2c2a;
  white-space: normal;
  overflow-wrap: break-word;
}

.canva-coach-card-meta {
  font-size: 11px;
  line-height: 1.6;
}

@media (min-width: 701px) {
  .canva-coach-card {
    padding-top: 200px;
  }
  .canva-coach-card img {
    height: 200px;
  }
  .canva-coach-card-meta {
    font-size: 12px;
  }
}
</style>
