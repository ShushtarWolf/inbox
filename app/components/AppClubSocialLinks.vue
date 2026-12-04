<script setup lang="ts">
import { buildClubSocialLinks, type ClubSocialInput } from '#shared/clubSocialLinks.ts'

const props = defineProps<{
  club: ClubSocialInput
}>()

const { t } = useI18n()

const links = computed(() => buildClubSocialLinks(props.club))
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
        <AppIcon :name="link.id === 'website' ? 'language' : 'link'" size="sm" />
        <span>{{ t(link.labelKey) }}</span>
      </a>
    </div>
  </div>
</template>