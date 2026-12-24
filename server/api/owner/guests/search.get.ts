import { normalizeGuestNamePair } from '#shared/guestName.ts'
import { buildGuestSearchHit, type GuestSearchHit } from '#shared/guestSearch.ts'
import { dedupeGuestSearchHits } from '#shared/guestSearchDedupe.ts'
import {
  guestSearchDbContainsNeedles,
  guestSearchPhoneContainsNeedles,
  guestSearchPhoneExactHint,
  guestSearchTextIncludes,
  normalizeGuestSearchPhoneQuery,
} from '#shared/guestSearchNormalize.ts'
import { parseOwnerGuestSearchField, type OwnerGuestSearchField } from '#shared/ownerGuestSearchQuery.ts'
import { normalizeIranPhone } from '#shared/phone.ts'
import { splitStoredFullName, userToGuestNamePair } from '#shared/userName.ts'

type GuestHit = GuestSearchHit

function guestKey(mobile: string, name: string) {
  const phone = normalizeIranPhone(mobile) || mobile.trim()
  return phone || `name:${name.trim().toLowerCase()}`
}

function pushUnique(map: Map<string, GuestHit>, hit: GuestHit) {
  const name = hit.name.trim()
  const mobile = hit.mobile.trim()
  if (!name && !mobile) return
  const key = guestKey(mobile, name)
  const existing = map.get(key)
  if (!existing) {
    map.set(key, hit)
    return
  }
  // Prefer registered users, then contacts, then past bookings.
  const rank = { user: 3, contact: 2, booking: 1 } as const
  if (rank[hit.source] > rank[existing.source]) {
    map.set(key, {
      ...hit,
      name: name || existing.name,
      guestName: hit.guestName || existing.guestName,
      guestFamily: hit.guestFamily || existing.guestFamily,
      mobile: mobile || existing.mobile,
    })
    return
  }
  if (!existing.name && name) existing.name = name
  if (!existing.guestName && hit.guestName) existing.guestName = hit.guestName
  if (!existing.guestFamily && hit.guestFamily) existing.guestFamily = hit.guestFamily
  if (!existing.mobile && mobile) existing.mobile = mobile
}

function bookingGuestParts(booking: {
  guestName: string | null
  guestFamily: string | null
  user: { name: string | null; nameFamily: string | null; phone: string | null } | null
}) {
  if (booking.user?.name?.trim()) {
    return userToGuestNamePair(booking.user)
  }
  const family = String(booking.guestFamily || '').trim()
  if (family) {
    const pair = normalizeGuestNamePair(booking.guestName, booking.guestFamily)
    return { guestName: pair.guestName, guestFamily: pair.guestFamily }
  }
  const split = splitStoredFullName(booking.guestName || '')
  return { guestName: split.name, guestFamily: split.nameFamily }
}

function prismaContainsNeedles(needles: string[], field: string) {
  return needles.flatMap((needle) => ({ [field]: { contains: needle, mode: 'insensitive' as const } }))
}

function bookingWhereForField(clubId: string, field: OwnerGuestSearchField, needles: string[]) {
  const base = { slot: { court: { clubId } } }
  if (field === 'mobile') {
    return {
      ...base,
      OR: needles.flatMap((needle) => [
        { guestMobile: { contains: needle } },
        { user: { phone: { contains: needle } } },
      ]),
    }
  }
  if (field === 'family') {
    return {
      ...base,
      OR: [
        ...prismaContainsNeedles(needles, 'guestFamily'),
        ...needles.flatMap((needle) => ({ user: { nameFamily: { contains: needle, mode: 'insensitive' as const } } })),
      ],
    }
  }
  return {
    ...base,
    OR: [
      ...prismaContainsNeedles(needles, 'guestName'),
      ...needles.flatMap((needle) => ({ user: { name: { contains: needle, mode: 'insensitive' as const } } })),
    ],
  }
}

function contactWhereForField(clubId: string, field: OwnerGuestSearchField, needles: string[]) {
  if (field === 'mobile') {
    return {
      clubId,
      OR: needles.map((needle) => ({ mobile: { contains: needle } })),
    }
  }
  return {
    clubId,
    OR: prismaContainsNeedles(needles, 'name'),
  }
}

function fieldMatches(
  field: OwnerGuestSearchField,
  parts: { guestName: string; guestFamily: string },
  mobile: string,
  qCompare: string,
  phoneNeedles: string[],
) {
  if (field === 'mobile') {
    const phoneDigits = normalizeGuestSearchPhoneQuery(mobile).replace(/\D/g, '')
    if (!phoneDigits) return false
    return phoneNeedles.some((needle) => phoneDigits.includes(needle))
  }
  if (field === 'family') return guestSearchTextIncludes(parts.guestFamily, qCompare)
  return guestSearchTextIncludes(parts.guestName, qCompare)
}

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'calendar')
  const query = getQuery(event)
  const rawQ = String(query.q || '').trim()
  if (rawQ.length < 2) return { guests: [] as GuestHit[] }

  const field: OwnerGuestSearchField = parseOwnerGuestSearchField(String(query.field || ''))
  const qCompare = field === 'mobile' ? normalizeGuestSearchPhoneQuery(rawQ) : rawQ
  const textNeedles = field === 'mobile' ? [] : guestSearchDbContainsNeedles(rawQ)
  const phoneNeedles = field === 'mobile' ? guestSearchPhoneContainsNeedles(rawQ) : []
  const needles = field === 'mobile' ? phoneNeedles : textNeedles
  if (!needles.length) return { guests: [] as GuestHit[] }

  const phoneExact = field === 'mobile' ? guestSearchPhoneExactHint(rawQ) : ''
  const limit = 12

  const contactWhere = contactWhereForField(club.id, field, needles)
  const bookingWhere = bookingWhereForField(club.id, field, needles)

  const [contacts, bookings] = await Promise.all([
    prisma.contact.findMany({
      where: contactWhere,
      select: { name: true, mobile: true },
      take: field === 'mobile' ? limit : Math.min(limit * 4, 80),
      orderBy: [{ totalVisits: 'desc' }, { createdAt: 'desc' }],
    }),
    prisma.booking.findMany({
      where: bookingWhere,
      select: {
        guestName: true,
        guestFamily: true,
        guestMobile: true,
        user: { select: { name: true, nameFamily: true, phone: true } },
      },
      take: 40,
      orderBy: { createdAt: 'desc' },
    }),
  ])

  const map = new Map<string, GuestHit>()

  for (const contact of contacts) {
    const split = splitStoredFullName(contact.name || '')
    const parts = { guestName: split.name, guestFamily: split.nameFamily }
    if (!fieldMatches(field, parts, contact.mobile || '', qCompare, phoneNeedles)) continue
    pushUnique(map, buildGuestSearchHit({
      guestName: parts.guestName,
      guestFamily: parts.guestFamily,
      mobile: contact.mobile || '',
      source: 'contact',
    }))
  }

  for (const booking of bookings) {
    const parts = bookingGuestParts(booking)
    const mobile = booking.guestMobile || booking.user?.phone || ''
    if (!fieldMatches(field, parts, mobile, qCompare, phoneNeedles)) continue
    pushUnique(map, buildGuestSearchHit({
      guestName: parts.guestName,
      guestFamily: parts.guestFamily,
      mobile,
      source: booking.user ? 'user' : 'booking',
    }))
  }

  if (field === 'mobile' && phoneExact.length >= 10) {
    const registered = await prisma.user.findUnique({
      where: { phone: phoneExact },
      select: { name: true, nameFamily: true, phone: true },
    })
    if (registered) {
      const userParts = userToGuestNamePair(registered)
      pushUnique(map, buildGuestSearchHit({
        guestName: userParts.guestName,
        guestFamily: userParts.guestFamily,
        mobile: registered.phone || phoneExact,
        source: 'user',
      }))
    }
  }

  const guests = dedupeGuestSearchHits([...map.values()])
    .filter((item) => item.name || item.mobile)
    .slice(0, limit)

  return { guests }
})