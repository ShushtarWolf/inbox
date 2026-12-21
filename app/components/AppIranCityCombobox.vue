<script setup lang="ts">
import { filterIranCityValues, iranCitySearchIncludes } from '#shared/iranCityOptions.ts'

const props = withDefaults(
  defineProps<{
    modelValue: string
    inputId: string
    emptyLabel: string
    inputClass?: string
    allowEmpty?: boolean
    maxResults?: number
  }>(),
  {
    inputClass: 'neo-select',
    allowEmpty: true,
    maxResults: 80,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const rootEl = ref<HTMLElement | null>(null)
const inputEl = ref<HTMLInputElement | null>(null)
const open = ref(false)
const query = ref('')
const activeIndex = ref(-1)

const listId = computed(() => `${props.inputId}-listbox`)

const suggestions = computed(() => {
  const base = filterIranCityValues(query.value, props.maxResults)
  const selected = props.modelValue?.trim()
  if (selected && !base.includes(selected) && iranCitySearchIncludes(selected, query.value)) {
    return [selected, ...base]
  }
  return base
})

const showEmptyOption = computed(
  () => props.allowEmpty && (!query.value.trim() || iranCitySearchIncludes(props.emptyLabel, query.value)),
)

const displayOptions = computed(() => {
  const opts: Array<{ value: string; label: string }> = []
  if (showEmptyOption.value) opts.push({ value: '', label: props.emptyLabel })
  for (const city of suggestions.value) {
    opts.push({ value: city, label: city })
  }
  return opts
})

const inputDisplay = computed({
  get() {
    if (open.value) return query.value
    return props.modelValue
  },
  set(v: string) {
    query.value = v
  },
})

function openList() {
  const opening = !open.value
  open.value = true
  if (opening) query.value = props.modelValue || ''
  activeIndex.value = displayOptions.value.length ? 0 : -1
}

function closeList() {
  open.value = false
  query.value = ''
  activeIndex.value = -1
}

function selectValue(value: string) {
  emit('update:modelValue', value)
  closeList()
  inputEl.value?.blur()
}

function onInput() {
  open.value = true
  activeIndex.value = displayOptions.value.length ? 0 : -1
}

function onFocus() {
  if (!open.value) {
    open.value = true
    query.value = props.modelValue || ''
  }
  activeIndex.value = displayOptions.value.length ? 0 : -1
}

function onBlur() {
  window.setTimeout(() => {
    if (!rootEl.value?.contains(document.activeElement)) {
      closeList()
    }
  }, 120)
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    closeList()
    return
  }
  if (!open.value && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    openList()
    e.preventDefault()
    return
  }
  if (!open.value) return
  const opts = displayOptions.value
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    activeIndex.value = Math.min(activeIndex.value + 1, opts.length - 1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    activeIndex.value = Math.max(activeIndex.value - 1, 0)
  } else if (e.key === 'Enter' && activeIndex.value >= 0) {
    const choice = opts[activeIndex.value]
    if (!choice) return
    e.preventDefault()
    selectValue(choice.value)
  }
}

function clearSelection() {
  emit('update:modelValue', '')
  query.value = ''
  open.value = true
  activeIndex.value = displayOptions.value.length ? 0 : -1
  inputEl.value?.focus()
}
</script>

<template>
  <div ref="rootEl" class="iran-city-combobox relative w-full">
    <div class="relative flex items-stretch">
      <input
        :id="inputId"
        ref="inputEl"
        v-model="inputDisplay"
        type="text"
        role="combobox"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        class="iran-city-combobox-input min-w-0 flex-1 text-start"
        :class="inputClass"
        :aria-expanded="open"
        :aria-controls="listId"
        aria-autocomplete="list"
        :placeholder="allowEmpty ? emptyLabel : undefined"
        @focus="onFocus"
        @blur="onBlur"
        @input="onInput"
        @keydown="onKeydown"
      />
      <button
        v-if="modelValue && allowEmpty"
        type="button"
        class="iran-city-combobox-clear absolute end-2 top-1/2 -translate-y-1/2 px-1 text-brand-gray-600"
        :aria-label="$t('common.remove')"
        tabindex="-1"
        @mousedown.prevent
        @click="clearSelection"
      >
        ×
      </button>
    </div>
    <div
      v-if="open && displayOptions.length"
      :id="listId"
      class="iran-city-combobox-dropdown absolute start-0 top-full z-30 mt-1 max-h-56 w-full overflow-y-auto overscroll-contain border border-brand-gray-200 bg-white shadow-md"
      role="listbox"
    >
      <button
        v-for="(opt, idx) in displayOptions"
        :key="opt.value || '__empty__'"
        type="button"
        class="iran-city-combobox-option w-full border-b border-brand-gray-100 px-3 py-2.5 text-start text-sm last:border-b-0"
        :class="idx === activeIndex ? 'bg-brand-primary-soft' : 'hover:bg-brand-primary-soft'"
        role="option"
        :aria-selected="idx === activeIndex"
        @mousedown.prevent="selectValue(opt.value)"
      >
        {{ opt.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.iran-city-combobox-input {
  /* 16px on phone prevents iOS Safari focus zoom */
  font-size: 16px;
  padding-inline-end: 2rem;
}
@media (min-width: 640px) {
  .iran-city-combobox-input {
    font-size: 13px;
  }
}
.iran-city-combobox-dropdown,
.iran-city-combobox-option {
  border-radius: 0;
}
.iran-city-combobox-clear {
  font-size: 1.25rem;
  line-height: 1;
}
</style>