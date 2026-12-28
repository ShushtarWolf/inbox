<script setup lang="ts">
import { filterCoachClubOptions, type CoachClubSearchRow } from '#shared/coachClubSearch.ts'

const props = withDefaults(
  defineProps<{
    modelValue: string
    clubs: CoachClubSearchRow[]
    inputId: string
    noResultsLabel: string
    inputClass?: string
    maxResults?: number
  }>(),
  {
    inputClass: 'neo-select',
    maxResults: 80,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const { formatFaDigits } = useFormatters()

const rootEl = ref<HTMLElement | null>(null)
const inputEl = ref<HTMLInputElement | null>(null)
const open = ref(false)
const query = ref('')
const activeIndex = ref(-1)

const listId = computed(() => `${props.inputId}-listbox`)

function clubLabel(club: CoachClubSearchRow): string {
  return `${formatFaDigits(club.nameFa)} — ${formatFaDigits(club.city)}`
}

const selectedClub = computed(() => props.clubs.find((club) => club.id === props.modelValue) ?? null)

const suggestions = computed(() => {
  const base = filterCoachClubOptions(props.clubs, query.value, props.maxResults)
  const selected = selectedClub.value
  if (selected && !base.some((club) => club.id === selected.id) && filterCoachClubOptions([selected], query.value, 1).length) {
    return [selected, ...base]
  }
  return base
})

const displayOptions = computed(() =>
  suggestions.value.map((club) => ({ id: club.id, label: clubLabel(club) })),
)

const showNoResults = computed(
  () => open.value && query.value.trim().length > 0 && displayOptions.value.length === 0,
)

const inputDisplay = computed({
  get() {
    if (open.value) return query.value
    return selectedClub.value ? clubLabel(selectedClub.value) : ''
  },
  set(v: string) {
    query.value = v
  },
})

function openList() {
  const opening = !open.value
  open.value = true
  if (opening) {
    // Empty query shows the full club list; prefilling the combined label does not match name/city search.
    query.value = ''
  }
  activeIndex.value = displayOptions.value.length ? 0 : -1
}

function closeList() {
  open.value = false
  query.value = ''
  activeIndex.value = -1
}

function selectId(id: string) {
  emit('update:modelValue', id)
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
    query.value = ''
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
  if (!open.value || showNoResults.value) return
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
    selectId(choice.id)
  }
}
</script>

<template>
  <div ref="rootEl" class="coach-club-combobox relative w-full">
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
        class="coach-club-combobox-input min-w-0 flex-1 text-start"
        :class="inputClass"
        :aria-expanded="open"
        :aria-controls="listId"
        aria-autocomplete="list"
        @focus="onFocus"
        @blur="onBlur"
        @input="onInput"
        @keydown="onKeydown"
      />
    </div>
    <div
      v-if="open && showNoResults"
      :id="listId"
      class="coach-club-combobox-dropdown absolute start-0 top-full z-30 mt-1 w-full border border-brand-gray-200 bg-white px-3 py-2.5 text-start text-sm text-brand-gray-500 shadow-md"
      role="status"
    >
      {{ noResultsLabel }}
    </div>
    <div
      v-else-if="open && displayOptions.length"
      :id="listId"
      class="coach-club-combobox-dropdown absolute start-0 top-full z-30 mt-1 max-h-56 w-full overflow-y-auto overscroll-contain border border-brand-gray-200 bg-white shadow-md"
      role="listbox"
    >
      <button
        v-for="(opt, idx) in displayOptions"
        :key="opt.id"
        type="button"
        :data-club-id="opt.id"
        class="coach-club-combobox-option w-full border-b border-brand-gray-100 px-3 py-2.5 text-start text-sm last:border-b-0"
        :class="idx === activeIndex ? 'bg-brand-primary-soft' : 'hover:bg-brand-primary-soft'"
        role="option"
        :aria-selected="opt.id === modelValue || idx === activeIndex"
        @mousedown.prevent="selectId(opt.id)"
      >
        {{ opt.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.coach-club-combobox-input {
  font-size: 16px;
}
@media (min-width: 640px) {
  .coach-club-combobox-input {
    font-size: 13px;
  }
}
.coach-club-combobox-dropdown,
.coach-club-combobox-option {
  border-radius: 0;
}
</style>