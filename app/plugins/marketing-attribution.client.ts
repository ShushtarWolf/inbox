import { MARKETING_REF_STORAGE_KEY } from '#shared/clubMarketingLink.ts'

export default defineNuxtPlugin(() => {
  if (!import.meta.client) return

  const route = useRoute()
  const router = useRouter()

  const fromQuery = () => {
    const q = route.query.inbox_mref
    const raw = Array.isArray(q) ? q[0] : q
    const id = String(raw || '').trim()
    if (!id) return
    try {
      localStorage.setItem(MARKETING_REF_STORAGE_KEY, id)
    }
    catch {
      /* ignore */
    }
    const nextQuery = { ...route.query }
    delete nextQuery.inbox_mref
    router.replace({ query: nextQuery })
  }

  fromQuery()
  watch(() => route.query.inbox_mref, fromQuery)
})