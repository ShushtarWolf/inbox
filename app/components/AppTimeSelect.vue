<script setup lang="ts">
const model = defineModel<string>({ required: true })

const props = withDefaults(defineProps<{
  options: string[]
  /** Extra classes on the native select (must match surrounding form controls). */
  selectClass?: string
  fieldId?: string
  ariaLabel?: string
}>(), {
  selectClass: 'neo-select tabular-nums w-full',
})

const { formatTimeLabel } = useFormatters()

const optionList = computed(() => {
  const base = props.options || []
  const current = (model.value || '').trim().slice(0, 5)
  if (!current || base.includes(current)) return base
  return [...base, current].sort((a, b) => a.localeCompare(b))
})

function onChange(event: Event) {
  model.value = (event.target as HTMLSelectElement).value
}
</script>

<template>
  <select
    :id="fieldId"
    :value="model"
    :class="selectClass"
    dir="ltr"
    data-app-time-select
    :aria-label="ariaLabel"
    @change="onChange"
  >
    <option
      v-for="time in optionList"
      :key="time"
      :value="time"
    >
      {{ formatTimeLabel(time) }}
    </option>
  </select>
</template>