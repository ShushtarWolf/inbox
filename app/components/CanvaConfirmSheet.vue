<script setup lang="ts">
withDefaults(defineProps<{
  open: boolean
  title: string
  body?: string
  confirmLabel?: string
  dismissLabel?: string
  pending?: boolean
  /** Single OK button — for post-action notices (replaces alert). */
  notice?: boolean
  danger?: boolean
  /** Stack above nested modals (e.g. AuthFlow at z-[70]). */
  overlayClass?: string
  popupRedesign?: boolean
}>(), {
  body: '',
  confirmLabel: '',
  dismissLabel: '',
  pending: false,
  notice: false,
  danger: false,
  overlayClass: '',
  popupRedesign: false,
})

const emit = defineEmits<{
  confirm: []
  close: []
}>()

const { t } = useI18n()
</script>

<template>
  <AppModal
    :open="open"
    :title="title"
    sheet
    :patterned="!popupRedesign"
    :popup-redesign="popupRedesign"
    max-width-class="canva-phone-shell max-w-sm"
    :overlay-class="overlayClass || undefined"
    @close="emit('close')"
  >
    <div :class="popupRedesign ? 'space-y-4' : 'canva-auth-body space-y-4 px-5 pb-6 pt-2'">
      <div v-if="popupRedesign && body" class="flex items-start gap-3">
        <span class="popup-redesign-confirm-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 7h16" />
            <path d="M9 7V5h6v2" />
            <path d="M7 7l1 13h8l1-13" />
          </svg>
        </span>
        <p class="m-0 text-start text-sm leading-8 text-[#4a4a47]">{{ body }}</p>
      </div>
      <p v-else-if="body" class="text-start text-sm text-brand-gray-600">{{ body }}</p>
      <slot />
      <div v-if="!popupRedesign" class="space-y-2 pt-1">
        <button
          type="button"
          class="canva-gate-btn-primary"
          :class="danger && !notice ? 'bg-brand-primary' : ''"
          :disabled="pending"
          @click="emit('confirm')"
        >
          {{ pending ? t('common.loading') : (confirmLabel || (notice ? t('common.close') : t('booking.confirmYes'))) }}
        </button>
        <button
          v-if="!notice"
          type="button"
          class="canva-gate-btn-secondary"
          :disabled="pending"
          @click="emit('close')"
        >
          {{ dismissLabel || t('booking.confirmNo') }}
        </button>
      </div>
    </div>
    <template v-if="popupRedesign" #footer>
      <div class="popup-redesign-foot-row">
        <button
          type="button"
          class="canva-gate-btn-primary"
          :disabled="pending"
          @click="emit('confirm')"
        >
          {{ pending ? t('common.loading') : (confirmLabel || (notice ? t('common.close') : t('booking.confirmYes'))) }}
        </button>
        <button
          v-if="!notice"
          type="button"
          class="canva-gate-btn-secondary"
          :disabled="pending"
          @click="emit('close')"
        >
          {{ dismissLabel || t('booking.confirmNo') }}
        </button>
      </div>
    </template>
  </AppModal>
</template>
