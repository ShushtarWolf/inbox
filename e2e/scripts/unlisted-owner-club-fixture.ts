/**
 * Temporarily gives coach@inbox.local staff access only on an admin-unlisted club (IB-114 e2e).
 * apply / restore — must run against local demo DB (SEED_DEMO_DATA).
 */
import { mkdirSync, readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const COACH_EMAIL = 'coach@inbox.local'
const FIXTURE_CLUB_SLUG = 'ib114-unlisted-e2e'
const SNAPSHOT_PATH = join(process.cwd(), 'e2e/.cache/unlisted-owner-club-fixture.json')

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

const mode = process.argv[2]
const run = mode === 'apply' ? apply : mode === 'restore' ? restore : null
if (!run) {
  console.error('Usage: tsx unlisted-owner-club-fixture.ts apply|restore')
  process.exit(1)
}
run()
  .then(() => prisma.$disconnect())
  .catch(async (err) => {
    console.error(err)
    await prisma.$disconnect()
    process.exit(1)
  })