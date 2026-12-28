<script setup lang="ts">
import { extractAsciiDigits } from '#shared/digits.ts'
import { toPersianDigits } from '#shared/jalali.ts'

const model = defineModel<number | null>({ default: null })

const props = withDefaults(defineProps<{
  min?: number
  max?: number
  id?: string
  placeholder?: string
  disabled?: boolean
  /** Popup fields show Persian digits; stored value stays Latin. */
  persian?: boolean
  grouped?: boolean
}>(), {
  disabled: false,
  persian: false,
  grouped: false,
})

function formatShown(raw: string) {
  if (!raw) return ''
  if (props.grouped) {
    const n = Number(raw)
    if (!Number.isFinite(n)) return props.persian ? toPersianDigits(raw) : raw
    return new Intl.NumberFormat(props.persian ? 'fa-IR' : 'en-US').format(n)
  }
  return props.persian ? toPersianDigits(raw) : raw
}

const display = ref('')

watch(() => model.value, (value) => {
  const raw = value == null || Number.isNaN(value) ? '' : String(value)
  const next = formatShown(raw)
  if (next !== display.value) display.value = next
}, { immediate: true })

function clamp(value: number): number {
  let n = value
  if (props.min != null && n < props.min) n = props.min
  if (props.max != null && n > props.max) n = props.max
  return n
}

function onInput(event: Event) {
  const el = event.target as HTMLInputElement
  const digits = extractAsciiDigits(el.value)
  const shown = formatShown(digits)
  el.value = shown
  display.value = shown

  if (!digits) {
    model.value = null
    return
  }
  model.value = clamp(Number(digits))
}

function onBlur() {
  if (model.value != null && !Number.isNaN(model.value)) {
    model.value = clamp(model.value)
    display.value = formatShown(String(model.value))
  }
}
</script>

<template>
  <input
    :id="id"
    :value="display"
    type="text"
    inputmode="numeric"
    dir="ltr"
    :placeholder="placeholder"
    :disabled="disabled"
    class="neo-input tabular-nums"
    @input="onInput"
    @blur="onBlur"
  >
</template>
