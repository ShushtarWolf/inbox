<script setup lang="ts">
definePageMeta({ layout: 'dashboard-admin', ssr: false })

const { t } = useI18n()
const { secret, adminFetch } = useAdminSecret()

type NewsAiStatus = {
  configured: boolean
  keyHint: string
  provider: string
  keyUrl: string
}

const status = ref<NewsAiStatus | null>(null)
const apiKey = ref('')
const pending = ref(false)
const saving = ref(false)
const loadError = ref('')
const saveError = ref('')
const saved = ref(false)

async function load() {
  if (!secret.value) return
  pending.value = true
  loadError.value = ''
  try {
    status.value = await adminFetch<NewsAiStatus>('/api/admin/news/settings')
  } catch {
    loadError.value = t('common.error')
  } finally {
    pending.value = false
  }
}

async function save() {
  saving.value = true
  saveError.value = ''
  saved.value = false
  try {
    const result = await adminFetch<{ configured: boolean; keyHint: string }>('/api/admin/news/settings', {
      method: 'PUT',
      body: { apiKey: apiKey.value },
    })
    apiKey.value = ''
    status.value = {
      configured: result.configured,
      keyHint: result.keyHint,
      provider: 'groq',
      keyUrl: 'https://console.groq.com/keys',
    }
    saved.value = true
  } catch {
    saveError.value = t('admin.newsPage.saveError')
  } finally {
    saving.value = false
  }
}

watch(secret, (value) => {
  if (value) load()
}, { immediate: true })
</script>

<template>
  <div class="tail-page-stack">
    <header class="space-y-2 text-start">
      <h1 class="text-xl font-bold text-brand-navy">{{ t('admin.newsPage.title') }}</h1>
      <p class="text-sm leading-relaxed text-brand-gray-600">{{ t('admin.newsPage.intro') }}</p>
    </header>

    <section class="tail-card space-y-3 text-start">
      <p class="text-sm text-brand-gray-700">{{ t('admin.newsPage.keyHelp') }}</p>
      <a
        href="https://console.groq.com/keys"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex text-sm font-bold text-brand-primary"
        dir="ltr"
      >
        https://console.groq.com/keys
      </a>
      <p class="text-sm text-brand-gray-700">{{ t('admin.newsPage.myMemoryHelp') }}</p>
      <a
        href="https://mymemory.translated.net/doc/spec.php"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex text-sm font-bold text-brand-primary"
        dir="ltr"
      >
        https://mymemory.translated.net/doc/spec.php
      </a>
    </section>

    <p v-if="loadError" class="text-sm text-brand-primary">{{ loadError }}</p>
    <p v-else-if="pending" class="text-sm text-brand-gray-600">{{ t('common.loading') }}</p>

    <form v-else class="tail-card space-y-3 text-start" @submit.prevent="save">
      <p class="text-sm text-brand-navy">
        {{ status?.configured ? t('admin.newsPage.configured', { hint: status.keyHint }) : t('admin.newsPage.missing') }}
      </p>
      <label class="block space-y-1">
        <span class="text-sm font-bold text-brand-navy">{{ t('admin.newsPage.keyLabel') }}</span>
        <input
          v-model="apiKey"
          type="password"
          autocomplete="off"
          dir="ltr"
          class="w-full border border-brand-gray-200 bg-white px-3 py-2 text-sm"
          :placeholder="t('admin.newsPage.keyPlaceholder')"
        >
      </label>
      <button
        type="submit"
        class="bg-brand-primary px-4 py-2 text-sm font-bold text-white"
        :disabled="saving || apiKey.trim().length < 20"
      >
        {{ t('admin.newsPage.save') }}
      </button>
      <p v-if="saved" class="text-sm text-brand-gray-700">{{ t('admin.newsPage.saved') }}</p>
      <p v-if="saveError" class="text-sm text-brand-primary">{{ saveError }}</p>
    </form>
  </div>
</template>
