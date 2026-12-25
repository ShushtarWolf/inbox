/**
 * Temporarily gives coach@inbox.local staff access only on an admin-unlisted club (IB-114 e2e).
 * apply / restore — must run against local demo DB (SEED_DEMO_DATA).
 */
import { mkdirSync, readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()
const COACH_EMAIL = 'coach@inbox.local'
const OWNER_EMAIL = 'owner@inbox.local'
const LISTED_FIXTURE_SLUG = 'padel-zone-tehran'
const FIXTURE_CLUB_SLUG = 'ib114-unlisted-e2e'
const SNAPSHOT_PATH = join(process.cwd(), 'e2e/.cache/unlisted-owner-club-fixture.json')
const DUAL_SNAPSHOT_PATH = join(process.cwd(), 'e2e/.cache/unlisted-owner-dual-fixture.json')

type Snapshot = {
  userRoles: { role: string; secondaryRole: string | null; tertiaryRole: string | null }
  staffRows: Array<{
    clubId: string
    role: string
    permissionsJson: string | null
    active: boolean
    isPrimary: boolean
  }>
  fixtureClubId: string | null
}

function readSnapshot(): Snapshot | null {
  if (!existsSync(SNAPSHOT_PATH)) return null
  return JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8')) as Snapshot
}

function writeSnapshot(data: Snapshot) {
  mkdirSync(dirname(SNAPSHOT_PATH), { recursive: true })
  writeFileSync(SNAPSHOT_PATH, JSON.stringify(data), 'utf8')
}

async function ensureUnlistedFixtureClub() {
  const existing = await prisma.club.findUnique({ where: { slug: FIXTURE_CLUB_SLUG } })
  if (existing) {
    return prisma.club.update({
      where: { id: existing.id },
      data: { isUnlisted: true, status: 'ACTIVE' },
    })
  }
  const tennis = await prisma.sport.findFirst({ where: { slug: 'tennis' } })
  if (!tennis) throw new Error('tennis sport missing — run seed')
  return prisma.club.create({
    data: {
      slug: FIXTURE_CLUB_SLUG,
      nameFa: 'باشگاه مخفی E2E',
      nameEn: 'IB114 Hidden E2E',
      city: 'تهران',
      addressFa: 'تهران',
      addressEn: 'Tehran',
      isUnlisted: true,
      status: 'ACTIVE',
      openHour: 8,
      closeHour: 22,
      lat: 35.7,
      lng: 51.4,
      priceFrom: 500000,
      courts: {
        create: {
          nameFa: 'زمین ۱',
          nameEn: 'Court 1',
          price: 500000,
          sportId: tennis.id,
        },
      },
    },
  })
}

async function apply() {
  const user = await prisma.user.findUnique({ where: { email: COACH_EMAIL } })
  if (!user) {
    throw new Error(`Missing ${COACH_EMAIL} — run seed with SEED_DEMO_DATA=true`)
  }
  const club = await ensureUnlistedFixtureClub()

  const existingStaff = await prisma.staffMembership.findMany({
    where: { userId: user.id },
    select: {
      clubId: true,
      role: true,
      permissionsJson: true,
      active: true,
      isPrimary: true,
    },
  })

  writeSnapshot({
    userRoles: {
      role: user.role,
      secondaryRole: user.secondaryRole,
      tertiaryRole: user.tertiaryRole,
    },
    staffRows: existingStaff,
    fixtureClubId: club.id,
  })

  await prisma.staffMembership.deleteMany({ where: { userId: user.id } })
  await prisma.staffMembership.create({
    data: {
      userId: user.id,
      clubId: club.id,
      role: 'COACH',
      permissionsJson: JSON.stringify(['calendar']),
      active: true,
      isPrimary: true,
    },
  })
  await prisma.user.update({
    where: { id: user.id },
    data: {
      role: 'COACH',
      secondaryRole: 'ATHLETE',
      tertiaryRole: 'CLUB_ADMIN',
    },
  })
}

async function restore() {
  const snapshot = readSnapshot()
  if (!snapshot) return
  const user = await prisma.user.findUnique({ where: { email: COACH_EMAIL } })
  if (!user) return

  await prisma.staffMembership.deleteMany({ where: { userId: user.id } })
  if (snapshot.staffRows.length) {
    await prisma.staffMembership.createMany({
      data: snapshot.staffRows.map((row) => ({ userId: user.id, ...row })),
    })
  }
  await prisma.user.update({
    where: { id: user.id },
    data: snapshot.userRoles,
  })
  try {
    unlinkSync(SNAPSHOT_PATH)
  } catch {
    // ignore
  }
}

type DualSnapshot = {
  iustIsUnlisted: boolean
  primaryFlags: Array<{ clubId: string; isPrimary: boolean }>
}

function readDualSnapshot(): DualSnapshot | null {
  if (!existsSync(DUAL_SNAPSHOT_PATH)) return null
  return JSON.parse(readFileSync(DUAL_SNAPSHOT_PATH, 'utf8')) as DualSnapshot
}

/** Owner keeps listed + hidden memberships; hidden club is primary (Behnaz / IB-114 case 2). */
async function applyDualOwner() {
  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } })
  const hidden = await ensureUnlistedFixtureClub()
  const listed = await prisma.club.findUnique({ where: { slug: LISTED_FIXTURE_SLUG } })
  if (!owner || !listed) {
    throw new Error('Need owner@ and padel-zone-tehran — run SEED_DEMO_DATA')
  }

  const staff = await prisma.staffMembership.findMany({
    where: { userId: owner.id, clubId: { in: [hidden.id, listed.id] } },
    select: { clubId: true, isPrimary: true },
  })
  if (!staff.some((row) => row.clubId === hidden.id)) {
    await prisma.staffMembership.create({
      data: {
        userId: owner.id,
        clubId: hidden.id,
        role: 'OWNER',
        permissionsJson: JSON.stringify(['calendar', 'finance', 'crm', 'team', 'settings']),
        active: true,
        isPrimary: true,
      },
    })
  }
  if (!staff.some((row) => row.clubId === listed.id)) {
    await prisma.staffMembership.create({
      data: {
        userId: owner.id,
        clubId: listed.id,
        role: 'OWNER',
        permissionsJson: JSON.stringify(['calendar', 'finance', 'crm', 'team', 'settings']),
        active: true,
        isPrimary: false,
      },
    })
  }
  const staffAfter = await prisma.staffMembership.findMany({
    where: { userId: owner.id, clubId: { in: [hidden.id, listed.id] } },
    select: { clubId: true, isPrimary: true },
  })
  mkdirSync(dirname(DUAL_SNAPSHOT_PATH), { recursive: true })
  writeFileSync(DUAL_SNAPSHOT_PATH, JSON.stringify({
    iustIsUnlisted: hidden.isUnlisted,
    primaryFlags: staffAfter.map((row) => ({ clubId: row.clubId, isPrimary: row.isPrimary })),
    hiddenClubId: hidden.id,
  } satisfies DualSnapshot & { hiddenClubId: string }), 'utf8')

  await prisma.club.update({ where: { id: hidden.id }, data: { isUnlisted: true } })
  await prisma.staffMembership.updateMany({
    where: { userId: owner.id, clubId: hidden.id },
    data: { isPrimary: true, active: true },
  })
  await prisma.staffMembership.updateMany({
    where: { userId: owner.id, clubId: listed.id },
    data: { isPrimary: true, active: true },
  })
  await prisma.staffMembership.updateMany({
    where: { userId: owner.id, clubId: { notIn: [hidden.id, listed.id] } },
    data: { isPrimary: false },
  })
}

async function restoreDualOwner() {
  const snapshot = readDualSnapshot()
  if (!snapshot) return
  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } })
  const hidden = await prisma.club.findUnique({ where: { slug: FIXTURE_CLUB_SLUG } })
  if (!owner || !hidden) return
  await prisma.club.update({ where: { id: hidden.id }, data: { isUnlisted: snapshot.iustIsUnlisted } })
  for (const row of snapshot.primaryFlags) {
    await prisma.staffMembership.updateMany({
      where: { userId: owner.id, clubId: row.clubId },
      data: { isPrimary: row.isPrimary },
    })
  }
  try {
    unlinkSync(DUAL_SNAPSHOT_PATH)
  } catch {
    // ignore
  }
}

const mode = process.argv[2]
const run = mode === 'apply' ? apply
  : mode === 'restore' ? restore
    : mode === 'apply-dual-owner' ? applyDualOwner
      : mode === 'restore-dual-owner' ? restoreDualOwner
        : null
if (!run) {
  console.error('Usage: tsx unlisted-owner-club-fixture.ts apply|restore|apply-dual-owner|restore-dual-owner')
  process.exit(1)
}
run()
  .then(() => prisma.$disconnect())
  .catch(async (err) => {
    console.error(err)
    await prisma.$disconnect()
    process.exit(1)
  })