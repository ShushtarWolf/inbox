<script setup lang="ts">
const config = useRuntimeConfig()

const enamadId = computed(() => String(config.public.enamadId || '').trim())
const enamadCode = computed(() => String(config.public.enamadCode || '').trim())
const ready = computed(() => Boolean(enamadId.value && enamadCode.value))

const href = computed(
  () => `https://trustseal.enamad.ir/?id=${encodeURIComponent(enamadId.value)}&Code=${encodeURIComponent(enamadCode.value)}`,
)

/** Served from our domain — official image still fetched server-side from trustseal.enamad.ir. */
const imgSrc = computed(() => (ready.value ? '/enamad/logo' : ''))

const imgBroken = ref(false)
const bustCache = ref(false)

const displaySrc = computed(() => {
  if (!imgSrc.value) return ''
  return bustCache.value ? `${imgSrc.value}?retry=1` : imgSrc.value
})

function onImgError() {
  if (!bustCache.value) {
    bustCache.value = true
    return
  }
  imgBroken.value = true
}

watch(imgSrc, () => {
  imgBroken.value = false
  bustCache.value = false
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
      v-if="!imgBroken"
      :src="displaySrc"
      alt=""
      class="h-16 w-16 object-contain"
      decoding="async"
      referrerpolicy="origin"
      v-bind="{ code: enamadCode }"
      @error="onImgError"
    >
    <span v-else class="max-w-20 px-1">{{ $t('legal.enamad') }}</span>
  </a>
</template>