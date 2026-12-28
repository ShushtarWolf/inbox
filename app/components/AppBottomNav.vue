<script setup lang="ts">
import { isNavItemActive, type NavItem } from '#shared/nav.ts'
import { primaryNavAriaCurrent } from '#shared/primaryNavA11y.ts'

const NuxtLink = resolveComponent('NuxtLink')

const props = withDefaults(defineProps<{
  items: NavItem[]
  /** Ignored on phone (≤430): bottom bar always spans the viewport width. */
  maxWidthClass?: string
  dark?: boolean
  landmarkLabel?: string
  /** Admin ops: pan when more than five tabs. Seven-plus always scrolls (coach shell). */
  overflowScroll?: boolean
}>(), {
  maxWidthClass: 'max-w-lg',
  dark: false,
  overflowScroll: false,
})

const { t } = useI18n()
const route = useRoute()

const navAriaLabel = computed(() => props.landmarkLabel ?? t('nav.landmarkBottom'))

const linkItems = computed(() => props.items.filter((item) => !item.action))

/** Product grid through six tabs; seven-plus (coach) or admin overflow use horizontal pan. */
const scrollLayout = computed(() => {
  if (props.items.length > 6) return true
  return props.overflowScroll && props.items.length > 5
})

/** Five–six FA labels on ~360–390px: smaller type, two lines, full-width grid (no horizontal scroll). */
const compactGrid = computed(() => !scrollLayout.value && props.items.length >= 5)

const columnsClass = computed(() => {
  const n = props.items.length
  if (n <= 3) return 'grid-cols-3'
  if (n === 4) return 'grid-cols-4'
  if (n === 5) return 'grid-cols-5'
  if (n === 6) return 'grid-cols-6'
  return ''
})

const iconSize = computed(() => (compactGrid.value ? 'sm' : 'md'))

const navEl = ref<HTMLElement | null>(null)

function isActive(to: string) {
  return isNavItemActive(route.path, to, linkItems.value)
}

function scrollActiveTabIntoView() {
  if (!scrollLayout.value || !import.meta.client) return
  const root = navEl.value
  if (!root) return
  const active = root.querySelector<HTMLElement>('[aria-current="page"]')
  active?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

onMounted(() => {
  nextTick(scrollActiveTabIntoView)
})

watch(
  () => route.path,
  () => nextTick(scrollActiveTabIntoView),
)

watch(
  () => props.items.length,
  () => nextTick(scrollActiveTabIntoView),
)
</script>

<template>
  <nav
    ref="navEl"
    :aria-label="navAriaLabel"
    class="fixed inset-x-0 bottom-0 z-50 border-t pb-[var(--sz-safe-bottom)] shadow-venus-sm min-h-[calc(var(--sz-tab-bar-height)+var(--sz-safe-bottom))]"
    :class="[
      'min-[431px]:hidden',
      dark ? 'border-white/10 bg-brand-primary-dark' : 'border-brand-gray-200 bg-white',
      scrollLayout
        ? 'overflow-x-auto overscroll-x-contain touch-pan-x [scrollbar-width:none] [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden'
        : '',
    ]"
  >
    <div
      :class="
        scrollLayout
          ? 'inline-flex w-max h-[var(--sz-tab-bar-height)] min-w-full flex-nowrap px-3'
          : ['grid h-[var(--sz-tab-bar-height)] w-full max-w-none', columnsClass]
      "
    >
      <component
        :is="item.action ? 'button' : NuxtLink"
        v-for="item in items"
        :key="item.to + item.label"
        v-bind="item.action ? { type: 'button' } : { to: item.to }"
        :aria-current="item.action ? undefined : primaryNavAriaCurrent(isActive(item.to), false)"
        class="relative flex h-full min-h-0 cursor-pointer flex-col items-center justify-center gap-0.5 py-1.5 text-center font-medium leading-tight transition-colors"
        :class="[
          scrollLayout
            ? 'min-w-[5.25rem] w-max max-w-none shrink-0 flex-none whitespace-nowrap px-3 text-xs'
            : compactGrid
              ? 'min-w-0 px-0.5 text-[9px] leading-snug'
              : 'px-2 text-xs',
          !item.action && isActive(item.to)
            ? (dark ? 'text-brand-gold' : 'text-brand-primary')
            : (dark ? 'text-white/70' : 'text-brand-gray-500'),
        ]"
        @click="item.action?.()"
      >
        <span
          v-if="!item.action && isActive(item.to) && !dark"
          class="absolute top-0 h-0.5 bg-brand-primary"
          :class="compactGrid ? 'inset-x-0.5' : 'inset-x-4'"
          aria-hidden="true"
        />
        <AppIcon :name="item.icon || 'circle'" :size="iconSize" :filled="!item.action && isActive(item.to)" />
        <span class="w-full min-w-0 hyphens-none" :class="compactGrid ? 'line-clamp-2' : ''">{{ item.label }}</span>
        <span v-if="item.badge" class="absolute end-2 top-2 bg-brand-primary px-1 text-[9px] font-medium text-white" style="border-radius: var(--sz-canva-radius);">{{ item.badge }}</span>
      </component>
    </div>
  </nav>
</template>
