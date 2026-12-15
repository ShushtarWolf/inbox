import type { DiscountProgramVerificationKind, StudentCardTier } from '@prisma/client'
import { isStudentCardTier } from '#shared/studentCardTier.ts'

export type DiscountProgramKindInput = {
  verificationKind?: string | null
  studentCardTier?: string | null
}

export type ParsedDiscountProgramKind = {
  verificationKind: DiscountProgramVerificationKind
  studentCardTier: StudentCardTier | null
}

export function parseDiscountProgramKind(body: DiscountProgramKindInput): ParsedDiscountProgramKind {
  const kindRaw = String(body.verificationKind || 'GENERIC').toUpperCase()
  const verificationKind: DiscountProgramVerificationKind =
    kindRaw === 'STUDENT' ? 'STUDENT' : 'GENERIC'

  if (verificationKind === 'GENERIC') {
    if (body.studentCardTier != null && String(body.studentCardTier).trim() !== '') {
      throw createError({ statusCode: 400, statusMessage: 'studentCardTier not allowed for generic programs' })
    }
    return { verificationKind, studentCardTier: null }
  }

  const tierRaw = body.studentCardTier
  if (!isStudentCardTier(tierRaw)) {
    throw createError({ statusCode: 400, statusMessage: 'studentCardTier required for student programs' })
  }
  return { verificationKind, studentCardTier: tierRaw }
}

export async function assertStudentCardTierAvailable(opts: {
  clubId: string
  studentCardTier: StudentCardTier
  excludeProgramId?: string
}) {
  const conflict = await prisma.discountProgram.findFirst({
    where: {
      clubId: opts.clubId,
      studentCardTier: opts.studentCardTier,
      ...(opts.excludeProgramId ? { id: { not: opts.excludeProgramId } } : {}),
    },
    select: { id: true },
  })
  if (conflict) {
    throw createError({ statusCode: 409, statusMessage: 'STUDENT_CARD_TIER_ALREADY_EXISTS' })
  }
}