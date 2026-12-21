import type { ConversationType, Role } from '@prisma/client'
import {
  chatRoleFromUser,
  chatThreadPath,
  type ChatPanelRole,
} from '#shared/chat.ts'
import { hasRole } from '#shared/roles.ts'
import { createInAppNotification } from './notify'
import { coachProductEnabled } from './pilot'
import { packagesEnabledForEvent } from './packagesGate'
import { prisma } from './prisma'
import type { H3Event } from 'h3'

const CLUB_CHAT_STAFF = ['OWNER', 'MANAGER', 'FRONT_DESK'] as const

type ChatUser = {
  id: string
  name: string
  role: Role | string
  secondaryRole?: Role | string | null
  tertiaryRole?: Role | string | null
}

function panelRoleFor(user: ChatUser, event?: H3Event): ChatPanelRole {
  const role = chatRoleFromUser({
    role: String(user.role),
    secondaryRole: user.secondaryRole ? String(user.secondaryRole) : null,
    tertiaryRole: user.tertiaryRole ? String(user.tertiaryRole) : null,
  })
  if (role === 'COACH' && !coachProductEnabled(event) && !packagesEnabledForEvent(event)) {
    return 'ATHLETE'
  }
  if (role === 'COACH' && !coachProductEnabled(event)) {
    return 'COACH'
  }
  return role
}

async function upsertParticipant(conversationId: string, userId: string, canPost = true) {
  await prisma.conversationParticipant.upsert({
    where: { conversationId_userId: { conversationId, userId } },
    create: { conversationId, userId, canPost },
    update: { canPost },
  })
}

async function clubStaffUserIds(clubId: string) {
  const rows = await prisma.staffMembership.findMany({
    where: {
      clubId,
      active: true,
      role: { in: [...CLUB_CHAT_STAFF] },
    },
    select: { userId: true },
  })
  const club = await prisma.club.findUnique({
    where: { id: clubId },
    select: { ownerId: true },
  })
  const ids = new Set(rows.map((row) => row.userId))
  if (club?.ownerId) ids.add(club.ownerId)
  return [...ids]
}

async function athleteLinkedToClub(athleteId: string, clubId: string) {
  const [booking, pack, wait, session] = await Promise.all([
    prisma.booking.findFirst({
      where: { userId: athleteId, slot: { court: { clubId } } },
      select: { id: true },
    }),
    prisma.packageBooking.findFirst({
      where: { athleteId, package: { clubId } },
      select: { id: true },
    }),
    prisma.waitlistEntry.findFirst({
      where: { userId: athleteId, clubId },
      select: { id: true },
    }),
    prisma.coachSession.findFirst({
      where: { athleteId, coach: { clubId } },
      select: { id: true },
    }),
  ])
  return Boolean(booking || pack || wait || session)
}

async function coachLinkedToAthlete(coachId: string, athleteId: string) {
  const session = await prisma.coachSession.findFirst({
    where: { coachId, athleteId },
    select: { id: true },
  })
  return Boolean(session)
}

async function coachLinkedToClub(coachId: string, clubId: string) {
  const coach = await prisma.coach.findFirst({
    where: {
      id: coachId,
      OR: [
        { clubId },
        { membershipLinks: { some: { clubId, active: true } } },
      ],
    },
    select: { id: true, userId: true },
  })
  return coach
}

export async function requireConversationAccess(userId: string, conversationId: string) {
  const participant = await prisma.conversationParticipant.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
    include: {
      conversation: {
        include: {
          club: { select: { id: true, nameFa: true, nameEn: true } },
          coach: { select: { id: true, nameFa: true, nameEn: true, userId: true } },
          package: { select: { id: true, title: true, status: true } },
        },
      },
    },
  })
  if (!participant) {
    throw createError({ statusCode: 404, statusMessage: 'Conversation not found' })
  }
  return participant
}

async function syncClubStaff(conversationId: string, clubId: string | null) {
  if (!clubId) return
  const staffIds = await clubStaffUserIds(clubId)
  for (const userId of staffIds) {
    await upsertParticipant(conversationId, userId, true)
  }
}

async function syncStaffClubThreads(userId: string) {
  const memberships = await prisma.staffMembership.findMany({
    where: { userId, active: true, role: { in: [...CLUB_CHAT_STAFF] } },
    select: { clubId: true },
  })
  const owned = await prisma.club.findMany({
    where: { ownerId: userId },
    select: { id: true },
  })
  const clubIds = [...new Set([...memberships.map((row) => row.clubId), ...owned.map((row) => row.id)])]
  if (!clubIds.length) return
  const conversations = await prisma.conversation.findMany({
    where: {
      clubId: { in: clubIds },
      type: { in: ['CLUB_ATHLETE', 'CLUB_COACH'] },
    },
    select: { id: true },
  })
  for (const row of conversations) {
    await upsertParticipant(row.id, userId, true)
  }
}

export async function resolveClubId(clubId?: string, clubSlug?: string) {
  if (clubId) return clubId
  if (!clubSlug) return undefined
  const club = await prisma.club.findUnique({ where: { slug: clubSlug }, select: { id: true } })
  return club?.id
}

function conversationMatchesPanel(
  type: ConversationType,
  panel: ChatPanelRole | undefined,
) {
  if (!panel) return true
  if (panel === 'ATHLETE') return type === 'CLUB_ATHLETE' || type === 'COACH_ATHLETE' || type === 'PACKAGE_GROUP'
  if (panel === 'COACH') return type === 'COACH_ATHLETE' || type === 'CLUB_COACH' || type === 'PACKAGE_GROUP'
  return type === 'CLUB_ATHLETE' || type === 'CLUB_COACH' || type === 'PACKAGE_GROUP'
}

export async function syncPackageGroup(packageId: string, event?: H3Event) {
  if (!packagesEnabledForEvent(event)) {
    throw createError({ statusCode: 403, statusMessage: 'PACKAGES_DISABLED' })
  }
  const pkg = await prisma.packageDraft.findUnique({
    where: { id: packageId },
    include: {
      coach: { select: { userId: true } },
      bookings: { select: { athleteId: true, status: true } },
      players: { select: { athleteId: true } },
    },
  })
  if (!pkg) throw createError({ statusCode: 404, statusMessage: 'Package not found' })
  if (pkg.status === 'DRAFT') {
    throw createError({ statusCode: 409, statusMessage: 'PACKAGE_NOT_OPEN' })
  }

  const conversation = await prisma.conversation.upsert({
    where: { packageId: pkg.id },
    create: {
      type: 'PACKAGE_GROUP',
      packageId: pkg.id,
      clubId: pkg.clubId,
      coachId: pkg.coachId,
      closedAt: pkg.status === 'CANCELLED' ? new Date() : null,
    },
    update: {
      clubId: pkg.clubId,
      coachId: pkg.coachId,
      closedAt: pkg.status === 'CANCELLED' ? new Date() : null,
    },
  })

  const memberIds = new Set<string>()
  for (const staffId of await clubStaffUserIds(pkg.clubId)) memberIds.add(staffId)
  if (pkg.coach?.userId) memberIds.add(pkg.coach.userId)
  for (const booking of pkg.bookings) {
    if (booking.status === 'CONFIRMED') memberIds.add(booking.athleteId)
  }
  for (const player of pkg.players) {
    if (player.athleteId) memberIds.add(player.athleteId)
  }

  const canPost = pkg.status !== 'CANCELLED'
  for (const userId of memberIds) {
    await upsertParticipant(conversation.id, userId, canPost)
  }

  const existing = await prisma.conversationParticipant.findMany({
    where: { conversationId: conversation.id },
    select: { userId: true },
  })
  for (const row of existing) {
    if (!memberIds.has(row.userId)) {
      await prisma.conversationParticipant.update({
        where: { conversationId_userId: { conversationId: conversation.id, userId: row.userId } },
        data: { canPost: false },
      })
    }
  }

  return conversation
}

export async function startConversation(opts: {
  user: ChatUser
  kind: ConversationType
  clubId?: string
  clubSlug?: string
  coachId?: string
  athleteUserId?: string
  packageId?: string
  event?: H3Event
}) {
  opts.clubId = await resolveClubId(opts.clubId, opts.clubSlug)
  const { user, kind } = opts

  if (kind === 'PACKAGE_GROUP') {
    if (!opts.packageId) throw createError({ statusCode: 400, statusMessage: 'packageId required' })
    const conversation = await syncPackageGroup(opts.packageId, opts.event)
    await requireConversationAccess(user.id, conversation.id)
    return conversation
  }

  if (kind === 'CLUB_ATHLETE') {
    if (!opts.clubId) throw createError({ statusCode: 400, statusMessage: 'clubId required' })
    const staffIds = await clubStaffUserIds(opts.clubId)
    const isStaff = staffIds.includes(user.id)
    const athleteUserId = isStaff ? opts.athleteUserId : user.id
    if (!athleteUserId) throw createError({ statusCode: 400, statusMessage: 'athleteUserId required' })
    if (!isStaff && athleteUserId !== user.id) {
      throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
    }
    if (!(await athleteLinkedToClub(athleteUserId, opts.clubId))) {
      throw createError({ statusCode: 403, statusMessage: 'CHAT_NOT_ELIGIBLE' })
    }
    const conversation = await prisma.conversation.upsert({
      where: {
        type_clubId_athleteUserId: {
          type: 'CLUB_ATHLETE',
          clubId: opts.clubId,
          athleteUserId,
        },
      },
      create: {
        type: 'CLUB_ATHLETE',
        clubId: opts.clubId,
        athleteUserId,
      },
      update: {},
    })
    await upsertParticipant(conversation.id, athleteUserId, true)
    await syncClubStaff(conversation.id, opts.clubId)
    return conversation
  }

  if (kind === 'COACH_ATHLETE') {
    if (!coachProductEnabled(opts.event)) {
      throw createError({ statusCode: 404, statusMessage: 'Coach product is disabled in pilot mode' })
    }
    if (!opts.coachId) {
      const own = await prisma.coach.findUnique({ where: { userId: user.id }, select: { id: true } })
      opts.coachId = own?.id
    }
    if (!opts.coachId) throw createError({ statusCode: 400, statusMessage: 'coachId required' })
    const coach = await prisma.coach.findUnique({
      where: { id: opts.coachId },
      select: { id: true, userId: true },
    })
    if (!coach?.userId) throw createError({ statusCode: 404, statusMessage: 'Coach not found' })
    const athleteUserId = coach.userId === user.id ? opts.athleteUserId : user.id
    if (!athleteUserId) throw createError({ statusCode: 400, statusMessage: 'athleteUserId required' })
    if (coach.userId !== user.id && athleteUserId !== user.id) {
      throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
    }
    if (!(await coachLinkedToAthlete(coach.id, athleteUserId))) {
      throw createError({ statusCode: 403, statusMessage: 'CHAT_NOT_ELIGIBLE' })
    }
    const conversation = await prisma.conversation.upsert({
      where: {
        type_coachId_athleteUserId: {
          type: 'COACH_ATHLETE',
          coachId: coach.id,
          athleteUserId,
        },
      },
      create: {
        type: 'COACH_ATHLETE',
        coachId: coach.id,
        athleteUserId,
        clubId: null,
      },
      update: {},
    })
    await upsertParticipant(conversation.id, athleteUserId, true)
    await upsertParticipant(conversation.id, coach.userId, true)
    return conversation
  }

  if (kind === 'CLUB_COACH') {
    if (!coachProductEnabled(opts.event)) {
      throw createError({ statusCode: 404, statusMessage: 'Coach product is disabled in pilot mode' })
    }
    if (!opts.clubId || !opts.coachId) {
      throw createError({ statusCode: 400, statusMessage: 'clubId and coachId required' })
    }
    const coach = await coachLinkedToClub(opts.coachId, opts.clubId)
    if (!coach?.userId) throw createError({ statusCode: 403, statusMessage: 'CHAT_NOT_ELIGIBLE' })
    const staffIds = await clubStaffUserIds(opts.clubId)
    if (!staffIds.includes(user.id) && coach.userId !== user.id) {
      throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
    }
    const conversation = await prisma.conversation.upsert({
      where: {
        type_clubId_coachId: {
          type: 'CLUB_COACH',
          clubId: opts.clubId,
          coachId: coach.id,
        },
      },
      create: {
        type: 'CLUB_COACH',
        clubId: opts.clubId,
        coachId: coach.id,
      },
      update: {},
    })
    await syncClubStaff(conversation.id, opts.clubId)
    await upsertParticipant(conversation.id, coach.userId, true)
    return conversation
  }

  throw createError({ statusCode: 400, statusMessage: 'Invalid conversation type' })
}

export async function listConversationsForUser(
  user: ChatUser,
  event?: H3Event,
  panel?: ChatPanelRole,
) {
  await syncStaffClubThreads(user.id)
  if (packagesEnabledForEvent(event)) {
    const packageIds = new Set<string>()
    const [bookings, players, coached, staff, owned] = await Promise.all([
      prisma.packageBooking.findMany({
        where: { athleteId: user.id, status: 'CONFIRMED' },
        select: { packageId: true },
      }),
      prisma.packagePlayer.findMany({
        where: { athleteId: user.id },
        select: { packageId: true },
      }),
      prisma.packageDraft.findMany({
        where: { coach: { userId: user.id }, status: { in: ['OPEN', 'CANCELLED'] } },
        select: { id: true },
      }),
      prisma.staffMembership.findMany({
        where: { userId: user.id, active: true, role: { in: [...CLUB_CHAT_STAFF] } },
        select: { clubId: true },
      }),
      prisma.club.findMany({
        where: { ownerId: user.id },
        select: { id: true },
      }),
    ])
    for (const row of bookings) packageIds.add(row.packageId)
    for (const row of players) packageIds.add(row.packageId)
    for (const row of coached) packageIds.add(row.id)
    const clubIds = [...new Set([...staff.map((row) => row.clubId), ...owned.map((row) => row.id)])]
    if (clubIds.length) {
      const clubPackages = await prisma.packageDraft.findMany({
        where: {
          clubId: { in: clubIds },
          status: { in: ['OPEN', 'CANCELLED'] },
        },
        select: { id: true },
      })
      for (const row of clubPackages) packageIds.add(row.id)
    }
    for (const packageId of packageIds) {
      try {
        await syncPackageGroup(packageId, event)
      } catch {
        // Skip packages the user cannot open.
      }
    }
  }

  const rows = await prisma.conversationParticipant.findMany({
    where: { userId: user.id },
    include: {
      conversation: {
        include: {
          club: { select: { nameFa: true, nameEn: true } },
          coach: { select: { nameFa: true, nameEn: true, userId: true } },
          package: { select: { title: true, status: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { sender: { select: { name: true } } },
          },
        },
      },
    },
    orderBy: { conversation: { lastMessageAt: 'desc' } },
  })

  const athleteIds = [...new Set(rows.map((row) => row.conversation.athleteUserId).filter(Boolean))] as string[]
  const athletes = athleteIds.length
    ? await prisma.user.findMany({
        where: { id: { in: athleteIds } },
        select: { id: true, name: true },
      })
    : []
  const athleteName = new Map(athletes.map((row) => [row.id, row.name]))

  const packagesOn = packagesEnabledForEvent(event)
  return rows.filter((row) => {
    if (row.conversation.type === 'PACKAGE_GROUP' && !packagesOn) return false
    return conversationMatchesPanel(row.conversation.type, panel)
  }).map((row) => {
    const conv = row.conversation
    const last = conv.messages[0]
    const unread = !row.lastReadAt || (last && last.createdAt > row.lastReadAt)
    let title = conv.package?.title || conv.club?.nameFa || conv.coach?.nameFa || 'گفتگو'
    if (conv.type === 'CLUB_ATHLETE' && conv.athleteUserId && conv.athleteUserId !== user.id) {
      title = athleteName.get(conv.athleteUserId) || title
    }
    if (conv.type === 'COACH_ATHLETE' && conv.coach?.userId === user.id && conv.athleteUserId) {
      title = athleteName.get(conv.athleteUserId) || title
    }
    if (conv.type === 'CLUB_COACH' && conv.coach?.userId !== user.id) {
      title = conv.coach?.nameFa || title
    }
    return {
      id: conv.id,
      type: conv.type,
      title,
      subtitle: conv.type === 'PACKAGE_GROUP'
        ? (conv.club?.nameFa || '')
        : conv.type === 'COACH_ATHLETE'
          ? (conv.coach?.nameFa || '')
          : (conv.club?.nameFa || ''),
      lastBody: last?.body || '',
      lastAt: conv.lastMessageAt,
      unread: Boolean(unread && last && last.senderUserId !== user.id),
      closed: Boolean(conv.closedAt),
      packageId: conv.packageId,
    }
  })
}

async function conversationTitleForViewer(
  userId: string,
  conversation: {
    type: ConversationType
    athleteUserId: string | null
    club: { nameFa: string } | null
    coach: { nameFa: string; userId: string | null } | null
    package: { title: string } | null
  },
) {
  if (conversation.type === 'PACKAGE_GROUP') return conversation.package?.title || 'گفتگو'
  if (conversation.type === 'CLUB_ATHLETE') {
    if (conversation.athleteUserId && conversation.athleteUserId !== userId) {
      const athlete = await prisma.user.findUnique({
        where: { id: conversation.athleteUserId },
        select: { name: true },
      })
      return athlete?.name || conversation.club?.nameFa || 'گفتگو'
    }
    return conversation.club?.nameFa || 'گفتگو'
  }
  if (conversation.type === 'COACH_ATHLETE') {
    if (conversation.coach?.userId === userId && conversation.athleteUserId) {
      const athlete = await prisma.user.findUnique({
        where: { id: conversation.athleteUserId },
        select: { name: true },
      })
      return athlete?.name || conversation.coach.nameFa || 'گفتگو'
    }
    return conversation.coach?.nameFa || 'گفتگو'
  }
  if (conversation.type === 'CLUB_COACH') {
    if (conversation.coach?.userId === userId) return conversation.club?.nameFa || 'گفتگو'
    return conversation.coach?.nameFa || conversation.club?.nameFa || 'گفتگو'
  }
  return conversation.package?.title || conversation.club?.nameFa || conversation.coach?.nameFa || 'گفتگو'
}

export async function listMessages(userId: string, conversationId: string) {
  const participant = await requireConversationAccess(userId, conversationId)
  const messages = await prisma.chatMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: 'asc' },
    take: 200,
    include: { sender: { select: { id: true, name: true } } },
  })
  await prisma.conversationParticipant.update({
    where: { id: participant.id },
    data: { lastReadAt: new Date() },
  })
  return {
    conversation: {
      id: participant.conversation.id,
      type: participant.conversation.type,
      title: await conversationTitleForViewer(userId, participant.conversation),
      closed: Boolean(participant.conversation.closedAt),
      canPost: participant.canPost && !participant.conversation.closedAt,
    },
    messages: messages.map((row) => ({
      id: row.id,
      body: row.body,
      createdAt: row.createdAt,
      mine: row.senderUserId === userId,
      senderName: row.sender.name,
    })),
  }
}

export async function sendChatMessage(opts: {
  user: ChatUser
  conversationId: string
  body: string
  event?: H3Event
}) {
  const participant = await requireConversationAccess(opts.user.id, opts.conversationId)
  if (!participant.canPost || participant.conversation.closedAt) {
    throw createError({ statusCode: 403, statusMessage: 'CHAT_CLOSED' })
  }
  const message = await prisma.chatMessage.create({
    data: {
      conversationId: opts.conversationId,
      senderUserId: opts.user.id,
      body: opts.body,
    },
  })
  await prisma.conversation.update({
    where: { id: opts.conversationId },
    data: { lastMessageAt: message.createdAt },
  })
  await prisma.conversationParticipant.update({
    where: { id: participant.id },
    data: { lastReadAt: message.createdAt },
  })

  const others = await prisma.conversationParticipant.findMany({
    where: {
      conversationId: opts.conversationId,
      userId: { not: opts.user.id },
      mutedAt: null,
    },
    include: {
      user: { select: { id: true, role: true, secondaryRole: true, tertiaryRole: true } },
    },
  })

  const preview = opts.body.length > 80 ? `${opts.body.slice(0, 80)}…` : opts.body
  for (const other of others) {
    const role = panelRoleFor({
      id: other.user.id,
      name: '',
      role: other.user.role,
      secondaryRole: other.user.secondaryRole,
      tertiaryRole: other.user.tertiaryRole,
    }, opts.event)
    try {
      await createInAppNotification({
        userId: other.user.id,
        type: 'CHAT_MESSAGE',
        title: `پیام جدید از ${opts.user.name}`,
        body: preview,
        metadata: {
          conversationId: opts.conversationId,
          panelRole: role,
          href: chatThreadPath(role, opts.conversationId),
        },
      })
    } catch (err) {
      console.error('[chat:notify]', err)
    }
  }

  return message
}

export function userHasCoachRole(user: ChatUser) {
  return hasRole({
    role: user.role as Role,
    secondaryRole: (user.secondaryRole as Role | null) || null,
    tertiaryRole: (user.tertiaryRole as Role | null) || null,
  }, 'COACH')
}
