<script setup lang="ts">
import { buildClubSocialLinks, clubSocialLinkCaption, type ClubSocialInput } from '#shared/clubSocialLinks.ts'

const props = defineProps<{
  club: ClubSocialInput
}>()

const { t } = useI18n()

const links = computed(() =>
  buildClubSocialLinks(props.club).map((link) => ({
    ...link,
    caption: clubSocialLinkCaption(link.id, link.href),
  })),
)
</script>

<template>
  <div v-if="links.length" class="canva-club-social">
    <p class="canva-club-more-label">{{ t('clubs.socialLabel') }}</p>
    <div class="canva-club-social-row">
      <a
        v-for="link in links"
        :key="link.id"
        class="canva-club-social-link"
        :href="link.href"
        target="_blank"
        rel="noopener noreferrer"
      >
        <ClubSocialLinkIcon :kind="link.id" />
        <span class="canva-club-social-link-text">
          <span class="canva-club-social-link-platform">{{ t(link.labelKey) }}</span>
          <span v-if="link.caption" class="canva-club-social-link-caption" dir="ltr">{{ link.caption }}</span>
        </span>
      </a>
    </div>
  </div>
</template>