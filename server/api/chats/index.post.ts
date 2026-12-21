import type { ConversationType } from '@prisma/client'
import { startConversation } from '../../utils/chat'

const KINDS: ConversationType[] = ['CLUB_ATHLETE', 'COACH_ATHLETE', 'CLUB_COACH', 'PACKAGE_GROUP']

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = await readBody<{
    kind?: string
    clubId?: string
    clubSlug?: string
    coachId?: string
    athleteUserId?: string
    packageId?: string
  }>(event)
  if (!body?.kind || !KINDS.includes(body.kind as ConversationType)) {
    throw createError({ statusCode: 400, statusMessage: 'kind required' })
  }
  const conversation = await startConversation({
    user,
    kind: body.kind as ConversationType,
    clubId: body.clubId,
    clubSlug: body.clubSlug,
    coachId: body.coachId,
    athleteUserId: body.athleteUserId,
    packageId: body.packageId,
    event,
  })
  return { id: conversation.id, type: conversation.type }
})
