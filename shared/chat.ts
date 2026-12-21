export const CHAT_BODY_MIN = 1
export const CHAT_BODY_MAX = 4000

export type ConversationType = 'CLUB_ATHLETE' | 'COACH_ATHLETE' | 'CLUB_COACH' | 'PACKAGE_GROUP'
export type ChatPanelRole = 'ATHLETE' | 'COACH' | 'CLUB_ADMIN'

export function normalizeChatBody(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const body = raw.trim()
  if (body.length < CHAT_BODY_MIN || body.length > CHAT_BODY_MAX) return null
  return body
}

export function chatInboxPath(role: ChatPanelRole): string {
  if (role === 'COACH') return '/coach/chats'
  if (role === 'CLUB_ADMIN') return '/owner/chats'
  return '/athlete/chats'
}

export function chatThreadPath(role: ChatPanelRole, conversationId: string): string {
  return `${chatInboxPath(role)}/${conversationId}`
}

export function chatRoleFromUser(user: {
  role: string
  secondaryRole?: string | null
  tertiaryRole?: string | null
}): ChatPanelRole {
  const roles = [user.role, user.secondaryRole, user.tertiaryRole]
  if (roles.includes('CLUB_ADMIN')) return 'CLUB_ADMIN'
  if (roles.includes('COACH')) return 'COACH'
  return 'ATHLETE'
}
