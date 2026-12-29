<script setup lang="ts">
const props = defineProps<{
  open: boolean
  title?: string
  maxWidthClass?: string
  patterned?: boolean
  /** Dock to the bottom edge as a Canva-style action sheet on narrow viewports. */
  sheet?: boolean
  /** Overlay stacking — AuthFlow should sit above booking confirm (default z-50). */
  overlayClass?: string
  /** Icon-only header dismiss (X) instead of the «بستن» text button. */
  closeIcon?: boolean
  /** Hide the title/close row entirely (e.g. Canva walk-in reserve — in-sheet title only). Backdrop / Escape / sheet handle still dismiss. */
  hideTitleBar?: boolean
  /** Accessible name when title is empty or title bar is hidden. */
  ariaLabel?: string
  /**
   * Approved keyboard-safe sheet chrome (red top border, grab handle, square close).
   * Opt-in so the date picker and unlisted popups keep the current look.
   */
  popupRedesign?: boolean
  /** Secondary line under the redesign title. */
  subtitle?: string
  /** Show the redesign back chevron (auth / nested owner steps). */
  showBack?: boolean
  /** Wider desktop dialog (owner reserve / package form). */
  redesignWide?: boolean
  /** Beige scroll body (owner more grid). */
  redesignBeige?: boolean
  /** Fill the sheet to the mockup tall height; body scrolls, footer stays pinned. */
  redesignTall?: boolean
}>()

const emit = defineEmits<{
  close: []
  back: []
}>()

const dialogRef = ref<HTMLElement | null>(null)
const previousFocus = ref<HTMLElement | null>(null)
/** True while this instance holds a slot in the shared body-scroll lock. */
const holdsBodyLock = ref(false)
/**
 * Backdrop dismiss is armed only after the opening pointer gesture finishes.
 * Timer-only / double-rAF-on-mount was not enough: the same click that opens
 * (تایید و ادامه / login) can hit the freshly mounted overlay and close it —
 * dead CTA on Chrome, Firefox, and mobile WebKit.
 *
 * Gates (both required):
 * 1. dismissArmed — false until opening gesture settles (or fallback timeout)
 * 2. backdropGestureActive — pointerdown on backdrop *after* arming only
 *    (pre-arm pointerdowns must not count; that was the remaining race)
 */
const dismissArmed = ref(false)
/** True when pointerdown landed on backdrop chrome after dismiss was armed. */
const backdropGestureActive = ref(false)
let dismissArmTimer: ReturnType<typeof setTimeout> | null = null
let removeOpenGestureListeners: (() => void) | null = null
/** Ignore pointerup that belonged to the opening gesture (already in flight). */
let ignorePointerReleaseUntil = 0

function clearDismissArmTimer() {
  if (dismissArmTimer != null) {
    clearTimeout(dismissArmTimer)
    dismissArmTimer = null
  }
}

function clearOpenGestureListeners() {
  removeOpenGestureListeners?.()
  removeOpenGestureListeners = null
}

function armDismiss() {
  if (!props.open) return
  dismissArmed.value = true
  // Drop any pre-arm backdrop press so it cannot pair with a post-arm click.
  backdropGestureActive.value = false
  clearDismissArmTimer()
  clearOpenGestureListeners()
}

/**
 * Arm dismiss after the opening gesture fully ends.
 * Do NOT soft-arm on the next paint — that re-opens the open→instant-close race
 * when a delayed/synthetic click lands on the new overlay.
 */
function scheduleDismissArm() {
  clearDismissArmTimer()
  clearOpenGestureListeners()
  dismissArmed.value = false
  backdropGestureActive.value = false
  // Opening CTA click: pointerup already fired; ignore stray release for a beat.
  ignorePointerReleaseUntil = Date.now() + 50

  let armed = false
  const tryArm = () => {
    if (armed || !props.open) return
    armed = true
    armDismiss()
  }

  const onPointerReleased = () => {
    if (Date.now() < ignorePointerReleaseUntil) return
    // One frame after pointerup so the releasing click cannot dismiss.
    requestAnimationFrame(() => {
      requestAnimationFrame(tryArm)
    })
  }

  window.addEventListener('pointerup', onPointerReleased, true)
  window.addEventListener('pointercancel', onPointerReleased, true)
  window.addEventListener('mouseup', onPointerReleased, true)
  window.addEventListener('touchend', onPointerReleased, true)

  removeOpenGestureListeners = () => {
    window.removeEventListener('pointerup', onPointerReleased, true)
    window.removeEventListener('pointercancel', onPointerReleased, true)
    window.removeEventListener('mouseup', onPointerReleased, true)
    window.removeEventListener('touchend', onPointerReleased, true)
  }

  // Fallback when open was programmatic (deep-link) or opening gesture already ended.
  dismissArmTimer = setTimeout(tryArm, 400)
}

function onOverlayPointerDown(event: PointerEvent) {
  // Only gestures that start *after* arming can dismiss. Pre-arm presses are the
  // open-click race (CTA / login under the newly mounted full-screen overlay).
  if (!dismissArmed.value) {
    backdropGestureActive.value = false
    return
  }
  // Dialog uses @pointerdown.stop so presses inside the sheet never reach here.
  const dialog = dialogRef.value
  if (dialog && event.target instanceof Node && dialog.contains(event.target)) {
    backdropGestureActive.value = false
    return
  }
  backdropGestureActive.value = true
}

function onOverlayClick() {
  if (!dismissArmed.value || !backdropGestureActive.value) {
    backdropGestureActive.value = false
    return
  }
  backdropGestureActive.value = false
  close()
}

/**
 * Visual viewport → CSS vars only (keyboard-aware max-height for sheet bodies).
 * Never reposition the fixed overlay with offsetTop/height — on iOS Safari that
 * leaves an invisible full-screen hit target while Chrome iOS often still works.
 */
function syncVisualViewport() {
  if (!import.meta.client) return
  const vv = window.visualViewport
  const fallback = Math.max(1, Math.round(window.innerHeight || 0))
  if (!vv) {
    document.documentElement.style.setProperty('--app-vv-height', `${fallback}px`)
    document.documentElement.style.setProperty('--app-keyboard-inset', '0px')
    setKeyboardOpenFlag(false)
    return
  }
  // Never publish 0 — sheet max-height uses this var; 0 collapses the dialog and
  // leaves a full-screen inert wrapper that blocks club slot taps.
  const height = Math.max(1, Math.round(vv.height) || fallback)
  const offsetTop = Math.max(0, Math.round(vv.offsetTop))
  const keyboardInset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
  document.documentElement.style.setProperty('--app-vv-height', `${height}px`)
  document.documentElement.style.setProperty('--app-vv-offset-top', `${offsetTop}px`)
  document.documentElement.style.setProperty('--app-keyboard-inset', `${keyboardInset}px`)
  const active = document.activeElement
  const fieldInThisDialog = Boolean(
    active instanceof HTMLElement
    && dialogRef.value?.contains(active)
    && isSheetTextField(active),
  )
  const touchPrimary = window.matchMedia('(pointer: coarse)').matches
  // iOS Safari keeps the layout viewport (and max-height media queries) at full
  // height while the keyboard is up — expose a flag so sheets can switch to a
  // single-scroll compact layout instead of pinning header + footer.
  let keyboardLikely = keyboardInset > KEYBOARD_OPEN_MIN_INSET
  // visualViewport inset lags focus on real iPhones — treat a focused sheet field as
  // keyboard-imminent so CSS does not stay bottom-anchored until the jump (IB-127b).
  if (touchPrimary && props.open && (props.sheet || props.popupRedesign) && fieldInThisDialog) {
    keyboardLikely = true
  }
  setKeyboardOpenFlag(keyboardLikely)

  if (props.open && touchPrimary) {
    document.querySelectorAll<HTMLElement>('[data-app-modal-overlay]').forEach((el) => {
      el.scrollTop = 0
    })
  }
}

function isSheetTextField(el: HTMLElement) {
  if (!/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return false
  return (el as HTMLInputElement).type !== 'hidden'
}

/** Re-align the focused field when iOS pans the visual viewport during keyboard animation. */
function onVisualViewportChange() {
  syncVisualViewport()
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || !dialogRef.value?.contains(active) || !isSheetTextField(active)) {
    return
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const scrollParent = findSheetScrollParent(active)
      if (scrollParent) scrollFieldWithinSheet(active, scrollParent)
    })
  })
}

/** Insets below this are browser chrome (URL bar) jitter, not a software keyboard. */
const KEYBOARD_OPEN_MIN_INSET = 120

const keyboardOpenOnDoc = ref(false)

/**
 * When the software keyboard opens, sheet CSS moves scrolling from inner bodies
 * (.venus-modal-panel-body) to the panel / checkout root. Copy scrollTop so
 * focusing a field mid-form does not flash unrelated regions (IB-81).
 */
function mobileSheetScrollRoot(dialog: HTMLElement): HTMLElement {
  if (window.matchMedia('(max-width: 639px)').matches) {
    const keyboardOpen = document.documentElement.getAttribute('data-app-keyboard') === 'open'
    const ownerPanel = dialog.querySelector<HTMLElement>('.popup-redesign .venus-modal-panel, .venus-modal-panel')
    if (keyboardOpen && ownerPanel && dialog.contains(ownerPanel)) return ownerPanel
    const hasCheckout = Boolean(dialog.querySelector('.canva-confirm-book'))
    if (hasCheckout && keyboardOpen) return dialog
    const checkoutBody = dialog.querySelector<HTMLElement>('.canva-confirm-book .canva-auth-body')
    if (checkoutBody) return checkoutBody
    return dialog
  }
  const panel = dialog.querySelector<HTMLElement>('.venus-modal-panel, .canva-confirm-book')
  return panel ?? dialog
}

function migrateSheetScrollForKeyboardOpen() {
  if (!import.meta.client) return
  document.querySelectorAll<HTMLElement>('[data-app-modal-overlay] .canva-sheet-dialog').forEach((dialog) => {
    const root = mobileSheetScrollRoot(dialog)
    const innerScrollers = [
      dialog.querySelector<HTMLElement>('.app-modal-body-sheet'),
      ...dialog.querySelectorAll<HTMLElement>('.venus-modal-panel-body, .canva-auth-body'),
    ].filter(Boolean) as HTMLElement[]
    const body = innerScrollers.find((el) => el.scrollTop > 0)
    if (!body || body.scrollTop <= 0) return
    const preserved = body.scrollTop
    body.scrollTop = 0
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.scrollTop = preserved
      })
    })
  })
}

function setKeyboardOpenFlag(open: boolean) {
  if (!import.meta.client) return
  // Compact owner-sheet layout is for iOS software keyboard — not desktop/laptop viewports
  // where visualViewport jitter can falsely set data-app-keyboard=open and break flex inputs.
  const touchPrimary = window.matchMedia('(pointer: coarse)').matches
  const effective = open && touchPrimary
  const wasOpen = keyboardOpenOnDoc.value
  keyboardOpenOnDoc.value = effective
  if (!effective) {
    document.documentElement.removeAttribute('data-app-keyboard')
    // iOS Safari can leave the modal overlay scrolled after keyboard dismiss — reset so
    // the sheet does not stay visually shifted.
    if (wasOpen) {
      document.querySelectorAll<HTMLElement>('[data-app-modal-overlay]').forEach((el) => {
        el.scrollTop = 0
      })
    }
  } else {
    document.documentElement.setAttribute('data-app-keyboard', 'open')
    if (!wasOpen) migrateSheetScrollForKeyboardOpen()
  }
}

function findSheetScrollParent(field: HTMLElement): HTMLElement | null {
  const sheetDialog = field.closest('.canva-sheet-dialog') as HTMLElement | null
  const redesignBody = field.closest('.popup-redesign-body') as HTMLElement | null
  const panelBody = field.closest('.venus-modal-panel-body') as HTMLElement | null
  const authBody = field.closest('.canva-auth-body') as HTMLElement | null
  const panel = field.closest('.venus-modal-panel') as HTMLElement | null
  const confirmBook = field.closest('.canva-confirm-book') as HTMLElement | null
  const appBody = field.closest('.app-modal-body-sheet') as HTMLElement | null

  if (redesignBody) {
    const phoneSheet = window.matchMedia('(max-width: 639px)').matches
    const sheetDialogEl = field.closest('.canva-sheet-dialog') as HTMLElement | null
    const keyboardOpen = document.documentElement.getAttribute('data-app-keyboard') === 'open'
      || (phoneSheet && Boolean(sheetDialogEl?.matches(':focus-within')))
    if (phoneSheet && keyboardOpen) {
      const ownerSlot = field.closest('.canva-owner-slot-modal') as HTMLElement | null
      const ownerBody = field.closest('.venus-modal-panel-body') as HTMLElement | null
      if (ownerSlot && ownerBody && redesignBody.contains(ownerBody)) return ownerBody
      const ownerPanel = field.closest('.venus-modal-panel') as HTMLElement | null
      if (ownerPanel && redesignBody.contains(ownerPanel)) return ownerPanel
      const { overflowY } = getComputedStyle(redesignBody)
      if (overflowY === 'auto' || overflowY === 'scroll') return redesignBody
    }
    // Reserve / checkout sheets pin the footer and scroll an inner body.
    // The redesign wrapper is overflow:hidden there, so focusing a field must
    // scroll the inner surface or the field stays under the keyboard.
    const innerScrollers = [
      field.closest('.venus-modal-panel-body'),
      field.closest('.canva-confirm-book .canva-auth-body'),
    ].filter((el): el is HTMLElement => el instanceof HTMLElement && redesignBody.contains(el))
    for (const inner of innerScrollers) {
      const { overflowY } = getComputedStyle(inner)
      if (overflowY === 'auto' || overflowY === 'scroll') return inner
    }
    return redesignBody
  }

  const keyboardOpen = document.documentElement.getAttribute('data-app-keyboard') === 'open'
  const phoneSheet = Boolean(sheetDialog && window.matchMedia('(max-width: 639px)').matches)

  if (phoneSheet && sheetDialog && authBody?.closest('.canva-confirm-book')) {
    if (keyboardOpen) return sheetDialog
    const { overflowY } = getComputedStyle(authBody)
    if (overflowY === 'auto' || overflowY === 'scroll' || authBody.scrollHeight > authBody.clientHeight + 2) {
      return authBody
    }
  }

  const athleteCheckoutSheet = Boolean(sheetDialog?.querySelector('.canva-confirm-book'))
  if (sheetDialog && !athleteCheckoutSheet) {
    const root = phoneSheet ? mobileSheetScrollRoot(sheetDialog) : sheetDialog
    const { overflowY } = getComputedStyle(root)
    if (overflowY === 'auto' || overflowY === 'scroll' || (phoneSheet && keyboardOpen)) {
      return root
    }
  }

  const candidates = [authBody, panelBody, panel, confirmBook, appBody].filter(Boolean) as HTMLElement[]
  for (const el of candidates) {
    const { overflowY } = getComputedStyle(el)
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 2) {
      return el
    }
  }
  if (keyboardOpen) {
    return panel ?? confirmBook ?? sheetDialog ?? panelBody ?? authBody ?? appBody
  }
  return panelBody ?? authBody ?? appBody ?? null
}

/** Scroll only inside the sheet body — never scroll the fixed overlay (iOS layout jump). */
function scrollFieldWithinSheet(field: HTMLElement, scrollParent: HTMLElement) {
  const margin = 20
  const fieldRect = field.getBoundingClientRect()
  const parentRect = scrollParent.getBoundingClientRect()
  const vv = window.visualViewport
  const visibleTop = vv ? vv.offsetTop + margin : margin
  const visibleBottom = vv ? vv.offsetTop + vv.height - margin : window.innerHeight - margin
  const ownerFooter = scrollParent.closest('.venus-modal-panel')?.querySelector('.venus-modal-footer') as HTMLElement | null
  const footerRect = ownerFooter?.getBoundingClientRect()
  let parentTop = Math.max(parentRect.top + margin, visibleTop)
  let parentBottom = Math.min(parentRect.bottom - margin, visibleBottom)
  if (footerRect && footerRect.height > 0) {
    parentBottom = Math.min(parentBottom, footerRect.top - margin)
  }

  if (fieldRect.bottom > parentBottom) {
    scrollParent.scrollTop += fieldRect.bottom - parentBottom
  } else if (fieldRect.top < parentTop) {
    scrollParent.scrollTop -= parentTop - fieldRect.top
  }
}

function getFocusableElements(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
  )].filter((el) => !el.hasAttribute('disabled'))
}

function onDialogKeydown(event: KeyboardEvent) {
  if (!props.open || event.key !== 'Tab' || !dialogRef.value) return
  const focusable = getFocusableElements(dialogRef.value)
  if (!focusable.length) return
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (!first || !last) return
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function close() {
  emit('close')
}

function onKeydown(event: KeyboardEvent) {
  if (props.open && event.key === 'Escape') {
    if (!dismissArmed.value) return
    event.preventDefault()
    close()
  }
}

let scrollFieldIntoViewGeneration = 0

function alignFocusedFieldInSheet(target: HTMLElement) {
  syncVisualViewport()
  const touchPrimary = window.matchMedia('(pointer: coarse)').matches
  const scrollField = () => {
    const scrollParent = findSheetScrollParent(target)
    if (scrollParent) {
      scrollFieldWithinSheet(target, scrollParent)
      return
    }
    // Desktop centered modal — safe to use nearest (not center) on the dialog subtree only.
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: touchPrimary ? 'auto' : 'smooth' })
  }
  // Let keyboard-open sheet CSS apply before measuring scroll parents (IB-81).
  requestAnimationFrame(() => requestAnimationFrame(scrollField))
}

function scrollFocusedFieldIntoView(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return
  if (!isSheetTextField(target)) return
  if (!dialogRef.value?.contains(target)) return
  const touchPrimary = window.matchMedia('(pointer: coarse)').matches
  const generation = ++scrollFieldIntoViewGeneration
  alignFocusedFieldInSheet(target)
  const delays = touchPrimary ? [120, 320] : [80]
  for (const ms of delays) {
    window.setTimeout(() => {
      if (generation !== scrollFieldIntoViewGeneration) return
      alignFocusedFieldInSheet(target)
    }, ms)
  }
}

function onDialogFocusIn(event: FocusEvent) {
  scrollFocusedFieldIntoView(event.target)
}

function acquireLock() {
  if (holdsBodyLock.value) return
  acquireModalBodyLock()
  holdsBodyLock.value = true
}

function releaseLock() {
  if (!holdsBodyLock.value) return
  releaseModalBodyLock()
  holdsBodyLock.value = false
}

watch(() => props.open, (isOpen) => {
  if (!import.meta.client) return
  clearDismissArmTimer()
  clearOpenGestureListeners()
  dismissArmed.value = false
  backdropGestureActive.value = false
  if (isOpen) {
    acquireLock()
    previousFocus.value = document.activeElement as HTMLElement | null
    syncVisualViewport()
    window.visualViewport?.addEventListener('resize', onVisualViewportChange)
    window.visualViewport?.addEventListener('scroll', onVisualViewportChange)
    window.addEventListener('resize', onVisualViewportChange)
    // post: dialogRef exists; schedule arm after mount so open-click cannot pair.
    scheduleDismissArm()
    nextTick(() => {
      dialogRef.value?.focus()
      document.addEventListener('keydown', onDialogKeydown)
    })
  } else {
    window.visualViewport?.removeEventListener('resize', onVisualViewportChange)
    window.visualViewport?.removeEventListener('scroll', onVisualViewportChange)
    window.removeEventListener('resize', onVisualViewportChange)
    document.removeEventListener('keydown', onDialogKeydown)
    setKeyboardOpenFlag(false)
    releaseLock()
    // Avoid focusing a hidden file input (Safari tap dead-zone after photo pick).
    const restore = previousFocus.value
    previousFocus.value = null
    if (restore && restore.isConnected && restore.getAttribute('type') !== 'file') {
      restore.focus()
    }
  }
}, { flush: 'post' })

onMounted(() => {
  if (import.meta.client) {
    document.addEventListener('keydown', onKeydown)
  }
})

onUnmounted(() => {
  if (import.meta.client) {
    clearDismissArmTimer()
    clearOpenGestureListeners()
    document.removeEventListener('keydown', onKeydown)
    document.removeEventListener('keydown', onDialogKeydown)
    window.visualViewport?.removeEventListener('resize', onVisualViewportChange)
    window.visualViewport?.removeEventListener('scroll', onVisualViewportChange)
    window.removeEventListener('resize', onVisualViewportChange)
    if (props.open) setKeyboardOpenFlag(false)
    releaseLock()
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="venus-modal">
      <!--
        Click-to-dismiss MUST live on this root (or the flex shell). The centered
        flex-1 shell paints above the backdrop and used to swallow clicks without
        closing — after تایید و ادامه the page looked open but slots/CTA were dead.
      -->
      <div
        v-if="open"
        class="fixed inset-0 flex flex-col"
        :class="[
          popupRedesign
            ? 'popup-redesign-overlay overflow-hidden overscroll-none p-0 sm:p-6'
            : 'p-4 pb-[max(1rem,var(--sz-safe-bottom))] sm:p-6',
          !popupRedesign && sheet ? 'overflow-hidden overscroll-none' : '',
          !popupRedesign && !sheet ? 'overflow-y-auto overscroll-contain' : '',
          overlayClass || 'z-[55]',
        ]"
        role="presentation"
        data-app-modal-overlay
        @pointerdown="onOverlayPointerDown"
        @click="onOverlayClick"
      >
        <!-- Dedicated backdrop: always inset-0. Do not size via visualViewport (Safari hit-test bug). -->
        <div
          class="absolute inset-0 z-0"
          :class="popupRedesign ? 'bg-[rgba(44,44,42,0.55)]' : 'bg-[#2c2c2a]/60 backdrop-blur-[2px]'"
          aria-hidden="true"
        />
        <div
          class="relative z-[1] flex min-h-0 w-full flex-1 justify-center"
          :class="(sheet || popupRedesign) ? 'min-h-0 items-end sm:items-center' : 'items-center'"
          :data-app-modal-sheet-shell="sheet ? '' : undefined"
        >
          <div
            ref="dialogRef"
            role="dialog"
            aria-modal="true"
            :aria-label="ariaLabel || title"
            tabindex="-1"
            class="flex min-h-0 w-full flex-col outline-none animate-venus-fade-up"
            :class="popupRedesign
              ? [
                  'popup-redesign canva-sheet-dialog overflow-x-hidden',
                  redesignWide ? 'popup-redesign-wide' : '',
                  redesignTall ? 'popup-redesign-tall' : '',
                  maxWidthClass || '',
                ]
              : [
                  'border border-brand-gray-200 shadow-tail-md',
                  maxWidthClass || 'max-w-md',
                  patterned ? 'canva-auth-sheet' : 'bg-brand-cream',
                  /* LOCKED: Canva phone frames ≤2px — never rounded-xl soft card */
                  sheet
                    ? 'canva-sheet-dialog overflow-x-hidden'
                    : (patterned ? 'canva-modal-frame overflow-hidden rounded-xl' : 'overflow-hidden rounded-xl'),
                ]"
            @pointerdown.stop
            @click.stop
            @focusin="onDialogFocusIn"
          >
            <template v-if="popupRedesign">
              <div class="popup-redesign-grab" aria-hidden="true"><span /></div>
              <slot name="photo" />
              <div v-if="!hideTitleBar" class="popup-redesign-head">
                <button
                  v-if="showBack"
                  type="button"
                  class="popup-redesign-back"
                  :aria-label="$t('common.back')"
                  @click.stop.prevent="emit('back')"
                >
                  <AppIcon name="chevron_right" size="sm" />
                </button>
                <div class="popup-redesign-head-text">
                  <h2 v-if="title">{{ title }}</h2>
                  <small v-if="subtitle">{{ subtitle }}</small>
                </div>
                <button
                  type="button"
                  class="popup-redesign-close"
                  :aria-label="$t('common.close')"
                  @click.stop.prevent="close"
                >
                  <AppIcon name="close" size="sm" />
                </button>
              </div>
              <div
                class="popup-redesign-body app-modal-body app-modal-body-sheet overflow-visible"
                :class="redesignBeige ? 'popup-redesign-body-beige' : ''"
              >
                <slot />
              </div>
              <div v-if="$slots.footer" class="popup-redesign-foot">
                <slot name="footer" />
              </div>
            </template>
            <div v-else class="relative z-[1] flex min-h-0 flex-1 flex-col overflow-hidden">
              <div v-if="sheet" class="flex shrink-0 justify-center pt-3" aria-hidden="true">
                <span class="canva-sheet-handle" />
              </div>
              <div
                v-if="!hideTitleBar && (title || closeIcon)"
                class="venus-modal-title-bar shrink-0"
                :class="sheet ? 'border-transparent bg-transparent pt-1' : ''"
              >
                <h2 v-if="title" class="min-w-0 flex-1 truncate text-base font-bold text-brand-navy">{{ title }}</h2>
                <span v-else class="min-w-0 flex-1" aria-hidden="true" />
                <button
                  type="button"
                  :class="closeIcon
                    ? 'inline-flex h-8 w-8 shrink-0 items-center justify-center text-brand-navy hover:bg-brand-gray-100'
                    : 'btn-ghost px-3 py-1.5 text-xs'"
                  :style="closeIcon ? { borderRadius: 'var(--sz-canva-radius)' } : undefined"
                  :aria-label="$t('common.close')"
                  @click.stop.prevent="close"
                >
                  <AppIcon v-if="closeIcon" name="close" size="sm" />
                  <template v-else>{{ $t('common.close') }}</template>
                </button>
              </div>
              <div
                class="app-modal-body flex min-h-0 flex-1 flex-col overscroll-contain"
                :class="sheet ? 'app-modal-body-sheet overflow-visible' : 'overflow-y-auto'"
              >
                <slot />
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
