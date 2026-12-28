/**
 * Desk reserve payments stay per-hour (main semantics). Notify grouping is SMS-only.
 *
 *   MONEY_IT_DATABASE_URL="postgresql://…" npm run test:money -- server/api/owner/reserve.deskNotify.it.ts
 */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { addDaysToIsoDate, todayDateString } from '#shared/localDate.ts'
import { resolveMoneyItDatabaseUrl } from '../../utils/moneyItEnv'
import { cancelCourtBooking } from '../../utils/cancellations'
import {
  assertDeskNotifyBatchAllowed,
  deskNotifyGroupTotals,
  deskPayLinkBatchMetaActive,
  hasDeskGroupSeriesMeta,
  linkDeskUnpaidOnlinePayBatch,
  unsplitDeskPayLinkBatchPayments,
} from '../../utils/deskNotifyGroup'

const url = resolveMoneyItDatabaseUrl()
const suite = url ? describe : describe.skip

process.env.DATABASE_URL = url || process.env.DATABASE_URL
const db = new PrismaClient({ datasourceUrl: url })
vi.stubGlobal('prisma', db)

const today = todayDateString()
const future = addDaysToIsoDate(today, 6)

async function deskFixtures() {
  const tag = randomUUID().slice(0, 8)
  const sport = await db.sport.create({
    data: { slug: `padel-${tag}`, nameFa: 'پدل', nameEn: 'Padel', icon: 'sports' },
  })
  const owner = await db.user.create({ data: { email: `own-${tag}@it.local`, name: 'Owner', role: 'CLUB_ADMIN' } })
  const club = await db.club.create({
    data: {
      slug: `club-${tag}`,
      nameFa: 'باشگاه',
      nameEn: 'Club',
      addressFa: 'تهران',
      addressEn: 'Tehran',
      city: 'Tehran',
      ownerId: owner.id,
      sheba: 'IR820540102680020817909002',
    },
  })
  const court = await db.court.create({
    data: { nameFa: 'زمین', nameEn: 'Court', clubId: club.id, sportId: sport.id },
  })
  return { club, court }
}

async function deskHourBooking(
  courtId: string,
  opts: { date: string; startTime: string; endTime: string; price: number },
) {
  const slot = await db.slot.create({
    data: {
      courtId,
      date: opts.date,
      startTime: opts.startTime,
      endTime: opts.endTime,
      price: opts.price,
      displayStatus: 'FREE',
    },
  })
  await db.slot.update({ where: { id: slot.id }, data: { displayStatus: 'RESERVED' } })
  const booking = await db.booking.create({
    data: {
      slotId: slot.id,
      guestName: 'میهمان',
      guestMobile: '09121234567',
      source: 'CLUB',
      status: 'CONFIRMED',
      paymentMethod: 'CASH',
      paymentStatus: 'PAY_AT_CLUB',
    },
  })
  const payment = await db.payment.create({
    data: {
      bookingId: booking.id,
      amount: opts.price,
      method: 'CASH',
      status: 'PAY_AT_CLUB',
      provider: 'pay_at_club',
    },
  })
  return { slot, booking, payment }
}

suite('owner desk reserve — per-hour payments (IB-119)', () => {
  beforeAll(async () => {
    if (!url) return
    await db.$connect()
  })
  afterAll(async () => {
    if (!url) return
    await db.$disconnect()
  })

  it('unpaid online batch links primary total and covered siblings', async () => {
    const f = await deskFixtures()
    const price = 300_000
    const a = await deskHourBooking(f.court.id, { date: future, startTime: '08:00', endTime: '09:00', price })
    const b = await deskHourBooking(f.court.id, { date: future, startTime: '09:00', endTime: '10:00', price })

    await db.$transaction(async (tx) => {
      await linkDeskUnpaidOnlinePayBatch(tx, [a.booking.id, b.booking.id])
    })

    const afterPrimary = await db.payment.findUniqueOrThrow({ where: { id: a.payment.id } })
    const afterSibling = await db.payment.findUniqueOrThrow({ where: { id: b.payment.id } })
    expect(afterPrimary.amount).toBe(price * 2)
    expect(afterSibling.amount).toBe(0)
    expect(hasDeskGroupSeriesMeta(afterPrimary.metadataJson)).toBe(true)
    expect(JSON.parse(afterSibling.metadataJson || '{}').coveredByBookingId).toBe(a.booking.id)

    const totals = await deskNotifyGroupTotals([a.booking.id, b.booking.id])
    expect(totals.amount).toBe(price * 2)
  })

  it('linked pay-link batch allows notify assert then unsplit for cash mark-paid', async () => {
    const f = await deskFixtures()
    const price = 290_000
    const a = await deskHourBooking(f.court.id, { date: future, startTime: '06:00', endTime: '07:00', price })
    const b = await deskHourBooking(f.court.id, { date: future, startTime: '07:00', endTime: '08:00', price })

    await db.$transaction(async (tx) => {
      await linkDeskUnpaidOnlinePayBatch(tx, [a.booking.id, b.booking.id])
    })

    await expect(
      assertDeskNotifyBatchAllowed(f.club.id, [a.booking.id, b.booking.id], { guestMobile: '09121234567' }),
    ).resolves.toBeDefined()

    await db.$transaction(async (tx) => {
      await unsplitDeskPayLinkBatchPayments(tx, [a.booking.id, b.booking.id])
    })

    const afterPrimary = await db.payment.findUniqueOrThrow({ where: { id: a.payment.id } })
    const afterSibling = await db.payment.findUniqueOrThrow({ where: { id: b.payment.id } })
    expect(afterPrimary.amount).toBe(price)
    expect(afterSibling.amount).toBe(price)
    expect(deskPayLinkBatchMetaActive(afterPrimary.metadataJson)).toBe(false)
    expect(deskPayLinkBatchMetaActive(afterSibling.metadataJson)).toBe(false)

    await expect(
      assertDeskNotifyBatchAllowed(f.club.id, [a.booking.id, b.booking.id], { guestMobile: '09121234567' }),
    ).resolves.toBeDefined()
  })

  it('multi-hour without link keeps full amount on each payment row', async () => {
    const f = await deskFixtures()
    const price = 420_000
    const a = await deskHourBooking(f.court.id, { date: future, startTime: '10:00', endTime: '11:00', price })
    const b = await deskHourBooking(f.court.id, { date: future, startTime: '11:00', endTime: '12:00', price })
    const c = await deskHourBooking(f.court.id, { date: future, startTime: '12:00', endTime: '13:00', price })

    expect(a.payment.amount).toBe(price)
    expect(b.payment.amount).toBe(price)
    expect(c.payment.amount).toBe(price)
    expect(hasDeskGroupSeriesMeta(a.payment.metadataJson)).toBe(false)
    expect(hasDeskGroupSeriesMeta(b.payment.metadataJson)).toBe(false)

    const totals = await deskNotifyGroupTotals([a.booking.id, b.booking.id, c.booking.id])
    expect(totals.amount).toBe(price * 3)
    expect(totals.payBookingId).toBe(a.booking.id)
  })

  it('cash mark-paid on one hour only updates that payment row', async () => {
    const f = await deskFixtures()
    const price = 380_000
    const a = await deskHourBooking(f.court.id, { date: future, startTime: '14:00', endTime: '15:00', price })
    const b = await deskHourBooking(f.court.id, { date: future, startTime: '15:00', endTime: '16:00', price })

    await db.payment.update({
      where: { id: a.payment.id },
      data: { status: 'PAID' },
    })
    await db.booking.update({
      where: { id: a.booking.id },
      data: { paymentStatus: 'PAID' },
    })

    const afterA = await db.payment.findUniqueOrThrow({ where: { id: a.payment.id } })
    const afterB = await db.payment.findUniqueOrThrow({ where: { id: b.payment.id } })
    expect(afterA.amount).toBe(price)
    expect(afterA.status).toBe('PAID')
    expect(afterB.amount).toBe(price)
    expect(afterB.status).toBe('PAY_AT_CLUB')
  })

  it('cancel one hour leaves sibling payment amounts unchanged', async () => {
    const f = await deskFixtures()
    const price = 400_000
    const a = await deskHourBooking(f.court.id, { date: future, startTime: '16:00', endTime: '17:00', price })
    const b = await deskHourBooking(f.court.id, { date: future, startTime: '17:00', endTime: '18:00', price })

    await cancelCourtBooking({
      bookingId: b.booking.id,
      slotId: b.slot.id,
      reason: 'it-cancel-one-hour',
      userId: null,
      moneyOutcome: 'full_wallet_refund',
    })

    const afterA = await db.payment.findUniqueOrThrow({ where: { id: a.payment.id } })
    expect(afterA.amount).toBe(price)
  })
})