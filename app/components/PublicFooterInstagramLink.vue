<script setup lang="ts">
import { INBOX_INSTAGRAM_URL } from '#shared/brandSocial.ts'

const { t } = useI18n()
</script>

<template>
  <a
    :href="INBOX_INSTAGRAM_URL"
    target="_blank"
    rel="noopener noreferrer"
    class="public-footer-instagram"
    :aria-label="t('footer.instagramAriaLabel')"
  >
    <svg
      class="public-footer-instagram__icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="public-footer-instagram-gradient" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#f58529" />
          <stop offset="35%" stop-color="#dd2a7b" />
          <stop offset="70%" stop-color="#8134af" />
          <stop offset="100%" stop-color="#515bd4" />
        </linearGradient>
      </defs>
      <path
        class="public-footer-instagram__glyph"
        fill="currentColor"
        d="M7.5 2h9A5.5 5.5 0 0 1 22 7.5v9A5.5 5.5 0 0 1 16.5 22h-9A5.5 5.5 0 0 1 2 16.5v-9A5.5 5.5 0 0 1 7.5 2zm0 2A3.5 3.5 0 0 0 4 7.5v9A3.5 3.5 0 0 0 7.5 20h9a3.5 3.5 0 0 0 3.5-3.5v-9A3.5 3.5 0 0 0 16.5 4h-9z"
      />
      <path
        class="public-footer-instagram__glyph"
        fill="currentColor"
        d="M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"
      />
      <circle
        class="public-footer-instagram__glyph"
        cx="17.5"
        cy="6.5"
        r="1.1"
        fill="currentColor"
      />
    </svg>
  </a>
</template>

<style scoped>
.public-footer-instagram {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  color: #8f8f8b;
  border: 1px solid rgba(44, 44, 42, 0.1);
  background: rgba(244, 239, 233, 0.55);
  transition:
    color 0.22s ease,
    border-color 0.22s ease,
    background-color 0.22s ease,
    transform 0.22s ease,
    box-shadow 0.22s ease;
}

.public-footer-instagram__icon {
  width: 1.15rem;
  height: 1.15rem;
  display: block;
}

.public-footer-instagram__glyph {
  transition: fill 0.22s ease;
}

@media (hover: hover) {
  .public-footer-instagram:hover {
    color: #c41e1e;
    border-color: rgba(196, 30, 30, 0.28);
    background: #fff;
    transform: translateY(-1px);
    box-shadow: 0 4px 14px rgba(44, 44, 42, 0.08);
  }

  .public-footer-instagram:hover .public-footer-instagram__glyph {
    fill: url(#public-footer-instagram-gradient);
  }
}

.public-footer-instagram:focus-visible {
  outline: 2px solid #c41e1e;
  outline-offset: 3px;
}

@media (min-width: 431px) {
  .public-footer-instagram {
    width: 2rem;
    height: 2rem;
  }

  .public-footer-instagram__icon {
    width: 1.05rem;
    height: 1.05rem;
  }
}
</style>