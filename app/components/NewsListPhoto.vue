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

const failed = ref(false)
watch(() => props.src, () => {
  failed.value = false
})

const showPhoto = computed(() => Boolean(props.src) && !failed.value)
const fallbackSport = computed(() => (props.sport === 'padel' ? 'padel' : 'tennis'))
</script>

<template>
  <div
    class="news-list-photo"
    :class="[
      showPhoto ? 'news-list-photo--image' : 'news-list-photo--fallback',
      `news-list-photo--${fallbackSport}`,
    ]"
  >
    <img
      v-if="showPhoto"
      :src="src || ''"
      :alt="alt"
      class="news-list-photo__img pointer-events-none"
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      referrerpolicy="no-referrer"
      @error="failed = true"
    >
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
</style>
