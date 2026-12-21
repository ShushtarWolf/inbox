import { chatThreadPath, type ChatPanelRole } from '#shared/chat.ts'

export function useStartChat(panel: ChatPanelRole) {
  const localePath = useLocalePath()
  const starting = ref(false)
  const startError = ref('')

  async function startChat(body: {
    kind: 'CLUB_ATHLETE' | 'COACH_ATHLETE' | 'CLUB_COACH' | 'PACKAGE_GROUP'
    clubId?: string
    clubSlug?: string
    coachId?: string
    athleteUserId?: string
    packageId?: string
  }) {
    starting.value = true
    startError.value = ''
    try {
      const res = await $fetch<{ id: string }>('/api/chats', { method: 'POST', body })
      await navigateTo(localePath(chatThreadPath(panel, res.id)))
    } catch (err: unknown) {
      startError.value = err instanceof Error ? err.message : 'chat'
      throw err
    } finally {
      starting.value = false
    }
  }

  return { startChat, starting, startError }
}
