import type { ChatPanelRole } from '#shared/chat.ts'
import { listConversationsForUser } from '../../utils/chat'

const PANELS: ChatPanelRole[] = ['ATHLETE', 'COACH', 'CLUB_ADMIN']

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const query = getQuery(event)
  const panel = typeof query.panel === 'string' && PANELS.includes(query.panel as ChatPanelRole)
    ? (query.panel as ChatPanelRole)
    : undefined
  const conversations = await listConversationsForUser(user, event, panel)
  return { conversations }
})
