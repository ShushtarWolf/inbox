#!/usr/bin/env node
/**
 * Ensures IUST (iust-tennis) has an active 50% student verification discount program.
 * Safe to run multiple times (upsert by club + verificationKind + title).
 *
 * Usage: node scripts/ensure-iust-student-discount-program.mjs
 */
import { PrismaClient } from '@prisma/client'
import { defaultPilotClubWhere } from '../shared/pilotClub.ts'
import { IUST_STUDENT_DISCOUNT_PERCENT } from '../shared/studentVerification.ts'

const db = new PrismaClient()

const TITLE_CLUB_FA = 'کارت دانشجویی دانشگاه علم و صنعت'
const INSTRUCTIONS_CLUB_FA =
  'برای تخفیف دانشجویی دانشگاه علم و صنعت، کارت دانشجویی معتبر این دانشگاه را ارسال کنید.'
const TITLE_OTHER_FA = 'کارت دانشجویی سایر دانشگاه‌ها'
const INSTRUCTIONS_OTHER_FA =
  'برای تخفیف دانشجویی سایر دانشگاه‌ها، کارت دانشجویی معتبر (غیر از علم و صنعت) ارسال کنید.'
const OTHER_UNIVERSITIES_PERCENT = 30

async function main() {
  const club = await db.club.findFirst({
    where: defaultPilotClubWhere(),
    select: { id: true, slug: true, nameFa: true },
  })
  if (!club) {
    console.error('[ensure-iust-student] Pilot club not found')
    process.exit(1)
  }

  async function upsertTier(tier, data) {
    const existing = await db.discountProgram.findFirst({
      where: { clubId: club.id, studentCardTier: tier },
    })
    if (existing) {
      const updated = await db.discountProgram.update({
        where: { id: existing.id },
        data: { ...data, verificationKind: 'STUDENT', studentCardTier: tier, active: true },
      })
      console.log('[ensure-iust-student] Updated', tier, updated.id, club.slug)
      return updated
    }
    const created = await db.discountProgram.create({
      data: {
        clubId: club.id,
        verificationKind: 'STUDENT',
        studentCardTier: tier,
        validityMonths: null,
        active: true,
        ...data,
      },
    })
    console.log('[ensure-iust-student] Created', tier, created.id, club.slug)
    return created
  }

  await upsertTier('CLUB_UNIVERSITY', {
    titleFa: TITLE_CLUB_FA,
    titleEn: 'IUST student card',
    percent: IUST_STUDENT_DISCOUNT_PERCENT,
    instructionsFa: INSTRUCTIONS_CLUB_FA,
    instructionsEn: INSTRUCTIONS_CLUB_FA,
  })
  await upsertTier('OTHER_UNIVERSITIES', {
    titleFa: TITLE_OTHER_FA,
    titleEn: 'Other universities student card',
    percent: OTHER_UNIVERSITIES_PERCENT,
    instructionsFa: INSTRUCTIONS_OTHER_FA,
    instructionsEn: INSTRUCTIONS_OTHER_FA,
  })
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
