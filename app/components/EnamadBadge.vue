<script setup lang="ts">
import { ENAMAD_BUNDLED_FALLBACK_URL } from '#shared/enamadLogoConstants'

const config = useRuntimeConfig()

const enamadId = computed(() => String(config.public.enamadId || '').trim())
const enamadCode = computed(() => String(config.public.enamadCode || '').trim())
const ready = computed(() => Boolean(enamadId.value && enamadCode.value))

const href = computed(
  () => `https://trustseal.enamad.ir/?id=${encodeURIComponent(enamadId.value)}&Code=${encodeURIComponent(enamadCode.value)}`,
)

const proxySrc = computed(() => (ready.value ? '/enamad/logo' : ''))

/** Primary proxy URL, one cache-bust retry, then shipped static PNG; text only if all images fail. */
const imgPhase = ref<'proxy' | 'proxy-retry' | 'bundled' | 'failed'>('proxy')

const displaySrc = computed(() => {
  if (!ready.value) return ''
  if (imgPhase.value === 'bundled' || imgPhase.value === 'failed') return ENAMAD_BUNDLED_FALLBACK_URL
  if (imgPhase.value === 'proxy-retry') return `${proxySrc.value}?retry=1`
  return proxySrc.value
})

const showTextFallback = computed(() => imgPhase.value === 'failed')

function onImgError() {
  if (imgPhase.value === 'proxy') {
    imgPhase.value = 'proxy-retry'
    return
  }
  if (imgPhase.value === 'proxy-retry') {
    imgPhase.value = 'bundled'
    return
  }
  if (imgPhase.value === 'bundled') {
    imgPhase.value = 'failed'
  }
}

watch(proxySrc, () => {
  imgPhase.value = 'proxy'
})
</script>

<template>
  <a
    v-if="ready"
    :href="href"
    target="_blank"
    rel="noopener noreferrer"
    referrerpolicy="origin"
    class="enamad-badge inline-flex min-h-16 min-w-16 items-center justify-center text-center text-[10px] font-bold leading-snug text-brand-navy"
    :aria-label="$t('legal.enamad')"
  >
    <img
      v-if="!showTextFallback"
      :key="displaySrc"
      :src="displaySrc"
      alt=""
      width="64"
      height="64"
      class="h-16 w-16 object-contain"
      decoding="async"
      loading="eager"
      referrerpolicy="origin"
      :code="enamadCode"
      @error="onImgError"
    >
    <span
      v-else
      class="max-w-20 px-1"
    >{{ $t('legal.enamad') }}</span>
  </a>
</template>