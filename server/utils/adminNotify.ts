import { normalizeIranPhone } from '#shared/phone.ts'
import { resolveSmsProvider } from '#shared/sms.ts'
import type { NotifyTemplate } from './notify'
import { sendNotification } from './notify'
import { renderSmsTemplate } from './sms/templates'

function parseAlertPhoneList(raw: string): string[] {
  const out: string[] = []
  for (const part of raw.split(/[,;]/)) {
    const trimmed = part.trim()
    if (!trimmed) continue
    try {
      out.push(normalizeIranPhone(trimmed))
    }
    catch {
      // skip invalid entries
    }
  }
  return out
}

export function maskAlertPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 6) return '***'
  return `${digits.slice(0, 4)}***${digits.slice(-2)}`
}

/** Default off until `ADMIN_ALERT_SMS_ENABLED=true`. Legacy `ADMIN_ALERT_SMS=false` disables. */
export function isAdminAlertSmsEnabled(): boolean {
  if (process.env.ADMIN_ALERT_SMS === 'false') return false
  return process.env.ADMIN_ALERT_SMS_ENABLED === 'true'
}

/**
 * Platform admin alert mobiles (comma-separated `ADMIN_ALERT_PHONE` only).
 * Empty / unset → no sends (silent skip).
 */
export function adminAlertPhones(): string[] {
  if (!isAdminAlertSmsEnabled()) return []
  const raw = (process.env.ADMIN_ALERT_PHONE || '').trim()
  if (!raw) return []
  return parseAlertPhoneList(raw)
}

/** @deprecated use adminAlertPhones — single phone helper for tests */
export function adminAlertPhone(): string | null {
  const phones = adminAlertPhones()
  return phones[0] ?? null
}

/** @deprecated withdraw alerts use the same admin list (platform admin only). */
export function withdrawFinanceAlertPhones(): string[] {
  return adminAlertPhones()
}

export type AdminSmsTemplate =
  | 'ADMIN_BOOKING_CONFIRMED'
  | 'ADMIN_BOOKING_PAID'
  | 'ADMIN_BOOKING_CANCELLED'
  | 'ADMIN_WITHDRAW_REQUEST'
  | 'ADMIN_CLUB_APPLICATION'
  | 'ADMIN_COACH_APPLICATION'
  | 'ADMIN_WALLET_TOPUP'
  | 'ADMIN_SUPPORT_TICKET'
  | 'ADMIN_SUPPORT_TICKET_REPLY'
  | 'ADMIN_SHEBA_CHANGE'
  | 'ADMIN_MONEY_OPS'

const ADMIN_PANEL_PATH: Record<AdminSmsTemplate, string> = {
  ADMIN_BOOKING_CONFIRMED: '/admin/bookings',
  ADMIN_BOOKING_PAID: '/admin/bookings',
  ADMIN_BOOKING_CANCELLED: '/admin/bookings',
  ADMIN_WITHDRAW_REQUEST: '/admin/withdrawals',
  ADMIN_CLUB_APPLICATION: '/admin/applications',
  ADMIN_COACH_APPLICATION: '/admin/coach-applications',
  ADMIN_WALLET_TOPUP: '/admin/accounting',
  ADMIN_SUPPORT_TICKET: '/admin/tickets',
  ADMIN_SUPPORT_TICKET_REPLY: '/admin/tickets',
  ADMIN_SHEBA_CHANGE: '/admin/sheba-requests',
  ADMIN_MONEY_OPS: '/admin/accounting',
}

export function adminPanelUrl(path: string, query?: Record<string, string>) {
  const base = (process.env.NUXT_PUBLIC_SITE_URL || 'https://inboxs.ir').replace(/\/$/, '')
  const q = query && Object.keys(query).length
    ? `?${new URLSearchParams(query).toString()}`
    : ''
  return `${base}${path}${q}`
}

const recentAlerts = new Map<string, number>()

let loggedSkipDisabled = false
let loggedSkipNoPhone = false

function logAdminAlertConfigSkipOnce(reason: 'disabled' | 'no_phone') {
  if (reason === 'disabled') {
    if (loggedSkipDisabled) return
    loggedSkipDisabled = true
    console.info(
      '[adminNotify:skip] Admin alert SMS disabled — set ADMIN_ALERT_SMS_ENABLED=true (and not ADMIN_ALERT_SMS=false)',
    )
    return
  }
  if (loggedSkipNoPhone) return
  loggedSkipNoPhone = true
  console.info('[adminNotify:skip] Admin alert SMS has no recipients — set ADMIN_ALERT_PHONE')
}

/** Test-only reset for once-per-process skip logs. */
export function resetAdminAlertSkipLogsForTests() {
  loggedSkipDisabled = false
  loggedSkipNoPhone = false
}

function throttleMs() {
  const sec = Number(process.env.ADMIN_ALERT_SMS_THROTTLE_SEC || 120)
  return Number.isFinite(sec) && sec > 0 ? sec * 1000 : 120_000
}

function shouldThrottle(dedupeKey: string): boolean {
  const now = Date.now()
  const window = throttleMs()
  const last = recentAlerts.get(dedupeKey)
  if (last != null && now - last < window) return true
  recentAlerts.set(dedupeKey, now)
  if (recentAlerts.size > 500) {
    for (const [key, at] of recentAlerts) {
      if (now - at > window * 2) recentAlerts.delete(key)
    }
  }
  return false
}

function defaultAdminUrl(template: AdminSmsTemplate, data: Record<string, unknown>) {
  const path = ADMIN_PANEL_PATH[template]
  if (template === 'ADMIN_SUPPORT_TICKET' || template === 'ADMIN_SUPPORT_TICKET_REPLY') {
    const ticketId = String(data.ticketId || '').trim()
    if (ticketId) return adminPanelUrl(path, { highlight: ticketId })
  }
  if (template === 'ADMIN_SHEBA_CHANGE' && data.requestId) {
    return adminPanelUrl(path)
  }
  return adminPanelUrl(path)
}

async function deliverAdminSms(
  template: AdminSmsTemplate,
  data: Record<string, unknown>,
  clubId?: string,
) {
  const phones = adminAlertPhones()
  if (!phones.length) return

  const adminUrl = String(data.adminUrl || defaultAdminUrl(template, data))
  const payload = { ...data, adminUrl }
  const mode = resolveSmsProvider()
  const body = renderSmsTemplate(template as NotifyTemplate, payload)

  for (const phone of phones) {
    try {
      console.log('[adminNotify:sms]', mode, template, maskAlertPhone(phone), body)
      await sendNotification({
        channel: 'sms',
        to: phone,
        template: template as NotifyTemplate,
        data: payload,
        clubId,
      })
    }
    catch (err) {
      console.error('[adminNotify:sms]', template, maskAlertPhone(phone), err)
    }
  }
}

/** Fire-and-forget admin SMS — never throws; skips when unset/disabled/throttled. */
export function notifyAdminSms(
  template: AdminSmsTemplate,
  data: Record<string, unknown>,
  opts?: { clubId?: string; dedupeKey?: string },
) {
  if (!isAdminAlertSmsEnabled()) {
    logAdminAlertConfigSkipOnce('disabled')
    return
  }
  if (!adminAlertPhones().length) {
    logAdminAlertConfigSkipOnce('no_phone')
    return
  }
  const dedupeKey = opts?.dedupeKey
    || `${template}:${String(data.bookingId || data.requestId || data.ticketId || '')}`
  if (shouldThrottle(dedupeKey)) return

  void deliverAdminSms(template, data, opts?.clubId).catch((err) => {
    console.error('[adminNotify:sms:async]', template, err)
  })
}

export function notifyAdminClubApplication(opts: {
  clubName: string
  city?: string | null
  contactName?: string | null
  sportSlug?: string | null
  clubId?: string | null
}) {
  notifyAdminSms(
    'ADMIN_CLUB_APPLICATION',
    {
      clubName: opts.clubName,
      city: opts.city || '',
      contactName: opts.contactName || '',
      sportSlug: opts.sportSlug || '',
    },
    { clubId: opts.clubId || undefined, dedupeKey: `club-app:${opts.clubId || opts.clubName}` },
  )
}

export function notifyAdminCoachApplication(opts: {
  coachName: string
  city?: string | null
  email?: string | null
}) {
  notifyAdminSms(
    'ADMIN_COACH_APPLICATION',
    {
      coachName: opts.coachName,
      city: opts.city || '',
    },
    { dedupeKey: `coach-app:${opts.coachName}:${opts.city || ''}` },
  )
}

export function notifyAdminWithdrawRequest(opts: {
  kind: 'club' | 'athlete' | 'coach' | string
  amount: number
  sheba?: string | null
  clubName?: string | null
  clubId?: string | null
  userName?: string | null
  requestId?: string | null
}) {
  notifyAdminSms(
    'ADMIN_WITHDRAW_REQUEST',
    {
      kind: opts.kind,
      amount: opts.amount,
      sheba: opts.sheba || '',
      clubName: opts.clubName || '',
      userName: opts.userName || '',
      requestId: opts.requestId || '',
    },
    {
      clubId: opts.clubId || undefined,
      dedupeKey: `withdraw:${opts.requestId || opts.kind}:${opts.amount}`,
    },
  )
}

export function notifyAdminWalletTopUp(opts: {
  amount: number
  userName?: string | null
  paymentId?: string | null
}) {
  notifyAdminSms(
    'ADMIN_WALLET_TOPUP',
    {
      amount: opts.amount,
      userName: opts.userName || '',
      paymentId: opts.paymentId || '',
    },
    { dedupeKey: `topup:${opts.paymentId || opts.amount}` },
  )
}

export function notifyAdminSupportTicket(opts: {
  ticketId: string
  source: string
  senderName?: string | null
}) {
  notifyAdminSms(
    'ADMIN_SUPPORT_TICKET',
    {
      ticketId: opts.ticketId,
      source: opts.source,
      senderName: opts.senderName || '',
    },
    { dedupeKey: `ticket-new:${opts.ticketId}` },
  )
}

export function notifyAdminSupportTicketReply(opts: {
  ticketId: string
  senderName?: string | null
}) {
  notifyAdminSms(
    'ADMIN_SUPPORT_TICKET_REPLY',
    {
      ticketId: opts.ticketId,
      senderName: opts.senderName || '',
    },
    { dedupeKey: `ticket-reply:${opts.ticketId}` },
  )
}

export function notifyAdminShebaChange(opts: {
  requestId: string
  subject: 'CLUB' | 'USER'
  subjectName?: string | null
}) {
  notifyAdminSms(
    'ADMIN_SHEBA_CHANGE',
    {
      requestId: opts.requestId,
      subject: opts.subject,
      subjectName: opts.subjectName || '',
    },
    { dedupeKey: `sheba:${opts.requestId}` },
  )
}

/** Non-blocking: resolve display name then alert; never throws to callers. */
export function scheduleAdminShebaChangeAlert(opts: {
  requestId: string
  subject: 'CLUB' | 'USER'
  clubId?: string
  userId?: string
}) {
  void (async () => {
    try {
      let subjectName = ''
      if (opts.subject === 'CLUB' && opts.clubId) {
        const row = await prisma.club.findUnique({
          where: { id: opts.clubId },
          select: { nameFa: true, nameEn: true },
        })
        subjectName = row?.nameFa || row?.nameEn || ''
      }
      else if (opts.userId) {
        const row = await prisma.user.findUnique({
          where: { id: opts.userId },
          select: { name: true },
        })
        subjectName = row?.name || ''
      }
      notifyAdminShebaChange({
        requestId: opts.requestId,
        subject: opts.subject,
        subjectName,
      })
    }
    catch (err) {
      console.error('[adminNotify:shebaSchedule]', opts.requestId, err)
    }
  })()
}

/** Non-blocking withdraw alert with optional display-name lookup; never throws to callers. */
export function scheduleAdminWithdrawRequestAlert(opts: {
  kind: 'club' | 'athlete' | 'coach' | string
  amount: number
  sheba?: string | null
  requestId: string
  clubId?: string
  userId?: string
}) {
  void (async () => {
    try {
      let clubName = ''
      let userName = ''
      if (opts.clubId) {
        const club = await prisma.club.findUnique({
          where: { id: opts.clubId },
          select: { nameFa: true, nameEn: true },
        })
        clubName = club?.nameFa || club?.nameEn || ''
      }
      if (opts.userId) {
        const user = await prisma.user.findUnique({
          where: { id: opts.userId },
          select: { name: true, nameFamily: true },
        })
        userName = [user?.name, user?.nameFamily].filter(Boolean).join(' ').trim()
      }
      notifyAdminWithdrawRequest({
        kind: opts.kind,
        amount: opts.amount,
        sheba: opts.sheba,
        clubName: clubName || undefined,
        clubId: opts.clubId,
        userName: userName || undefined,
        requestId: opts.requestId,
      })
    }
    catch (err) {
      console.error('[adminNotify:withdrawSchedule]', opts.requestId, err)
    }
  })()
}

export function notifyAdminMoneyOps(opts: {
  label: string
  detail?: string
  dedupeKey: string
}) {
  notifyAdminSms(
    'ADMIN_MONEY_OPS',
    {
      label: opts.label,
      detail: opts.detail || '',
    },
    { dedupeKey: opts.dedupeKey },
  )
}