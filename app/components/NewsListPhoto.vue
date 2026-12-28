<script setup lang="ts">
const props = withDefaults(defineProps<{
  src?: string | null
  sport: string
  sourceName: string
  alt?: string
  eager?: boolean
}>(), {
  src: null,
  alt: '',
  eager: false,
})

const attrs = useAttrs()
const route = useRoute()
const { t } = useI18n()

const failed = ref(false)
const photoEl = ref<HTMLImageElement | null>(null)
watch(() => props.src, () => {
  failed.value = false
})

const showPhoto = computed(() => Boolean(props.src) && !failed.value)
const fallbackSport = computed(() => (props.sport === 'padel' ? 'padel' : 'tennis'))
/** News list only — home keeps the existing icon fallback. */
const wordmarkFallback = computed(() => route.path === '/news')
const compactWordmark = computed(() => classText(attrs.class).includes('news-list-latest__thumb'))
const sportWord = computed(() => (
  fallbackSport.value === 'padel' ? t('news.sportPadel') : t('news.sportTennis')
))

function markBrokenPhoto() {
  if (!wordmarkFallback.value) return
  const img = photoEl.value
  if (!img || !showPhoto.value) return
  if (img.complete && img.naturalWidth === 0) failed.value = true
}

onMounted(() => {
  markBrokenPhoto()
})
watch(showPhoto, async (show) => {
  if (!show) return
  await nextTick()
  markBrokenPhoto()
})

function classText(value: unknown): string {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(classText).join(' ')
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .filter(([, on]) => Boolean(on))
      .map(([name]) => name)
      .join(' ')
  }
  return String(value)
}
</script>

<template>
  <div
    class="news-list-photo"
    :class="[
      showPhoto ? 'news-list-photo--image' : 'news-list-photo--fallback',
      `news-list-photo--${fallbackSport}`,
      !showPhoto && wordmarkFallback ? 'news-list-photo--wordmark' : '',
    ]"
  >
    <img
      v-if="showPhoto"
      ref="photoEl"
      :src="src || ''"
      :alt="alt"
      class="news-list-photo__img pointer-events-none"
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      referrerpolicy="no-referrer"
      @error="failed = true"
      @load="markBrokenPhoto"
    >
    <div
      v-else-if="wordmarkFallback"
      class="news-list-photo__wordmark"
      :class="{ 'news-list-photo__wordmark--compact': compactWordmark }"
    >
      <span class="news-list-photo__word">{{ sportWord }}</span>
      <span class="news-list-photo__rule" aria-hidden="true" />
      <span v-if="!compactWordmark" class="news-list-photo__wordmark-source">{{ sourceName }}</span>
    </div>
    <div v-else class="news-list-photo__fallback">
      <img
        :src="fallbackSport === 'padel' ? '/icons/sports/padel.svg' : '/icons/sports/tennis.svg'"
        alt=""
        class="news-list-photo__icon pointer-events-none"
      >
      <p class="news-list-photo__source">{{ sourceName }}</p>
    </div>
  </div>
</template>

<style scoped>
.news-list-photo {
  position: relative;
  overflow: hidden;
  background: #d4d2ce;
}
.news-list-photo__img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.news-list-photo--fallback {
  color: #fff;
}
.news-list-photo--tennis.news-list-photo--fallback {
  background: #c41e1e;
}
.news-list-photo--padel.news-list-photo--fallback {
  background: #1b6ca8;
}
.news-list-photo__fallback {
  display: flex;
  height: 100%;
  min-height: inherit;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px;
  text-align: center;
}
.news-list-photo__icon {
  width: 42px;
  height: 42px;
  filter: brightness(0) invert(1);
}
.news-list-photo__source {
  margin: 0;
  max-width: 100%;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.4;
}

.news-list-photo--wordmark.news-list-photo--fallback,
.news-list-photo--tennis.news-list-photo--wordmark.news-list-photo--fallback,
.news-list-photo--padel.news-list-photo--wordmark.news-list-photo--fallback {
  background: #f6f1ea;
  color: #2c2c2a;
}
.news-list-photo__wordmark {
  display: flex;
  height: 100%;
  min-height: inherit;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding-top: 6px;
  text-align: center;
}
.news-list-photo__word {
  color: #2c2c2a;
  font-size: 40px;
  font-weight: 900;
  line-height: 1.25;
  letter-spacing: 0;
}
.news-list-photo__rule {
  display: block;
  width: 28px;
  height: 3px;
  margin: 1px 0 3px;
  background: #c41e1e;
}
.news-list-photo--padel .news-list-photo__rule {
  background: #1b6ca8;
}
.news-list-photo__wordmark-source {
  color: #7a736a;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: 0;
}
.news-list-photo__wordmark--compact {
  padding-top: 2px;
}
.news-list-photo__wordmark--compact .news-list-photo__word {
  font-size: 26px;
}
.news-list-photo__wordmark--compact .news-list-photo__rule {
  width: 18px;
  height: 2px;
}
</style>
