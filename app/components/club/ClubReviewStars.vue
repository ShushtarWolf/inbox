<script setup lang="ts">
const props = defineProps<{
  modelValue: number
  readonly?: boolean
  label?: string
}>()

const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

const { formatNumber } = useFormatters()

function setRating(value: number) {
  if (props.readonly) return
  emit('update:modelValue', value)
}
</script>

<template>
  <div class="club-review-stars" role="group" :aria-label="label">
    <button
      v-for="star in 5"
      :key="star"
      type="button"
      class="club-review-star"
      :class="{ 'club-review-star-on': star <= modelValue }"
      :disabled="readonly"
      :aria-pressed="star === modelValue"
      :aria-label="formatNumber(star)"
      @click="setRating(star)"
    >
      <span aria-hidden="true">★</span>
    </button>
  </div>
</template>

<style scoped>
.club-review-stars {
  display: flex;
  flex-direction: row-reverse;
  justify-content: flex-end;
  gap: 0.35rem;
}
.club-review-star {
  border: 0;
  background: transparent;
  font-size: 1.5rem;
  line-height: 1;
  color: var(--sz-silver, #8f8f8b);
  padding: 0;
  cursor: pointer;
}
.club-review-star:disabled {
  cursor: default;
}
.club-review-star-on {
  color: var(--sz-mustard, #b68a3b);
}
</style>