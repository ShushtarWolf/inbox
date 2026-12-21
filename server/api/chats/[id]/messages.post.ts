import { normalizeChatBody } from '#shared/chat.ts'
import { sendChatMessage } from '../../../utils/chat'
import { enforceRateLimit } from '../../../utils/rateLimit'

export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, 'chat:send')
  const user = await requireUser(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'id required' })
  const body = await readBody<{ body?: string }>(event)
  const text = normalizeChatBody(body?.body)
  if (!text) throw createError({ statusCode: 400, statusMessage: 'Invalid chat body' })
  const message = await sendChatMessage({ user, conversationId: id, body: text, event })
  return { id: message.id, createdAt: message.createdAt }
})
