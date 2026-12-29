import { toAsciiDigits } from './digits.ts'

export type GiftVoucherCodeStatus = 'ACTIVE' | 'RESERVED' | 'REDEEMED' | 'EXPIRED' | 'REVOKED'

/** Segment: Persian letters, Latin A–Z, digits (after normalization). */
const GIFT_CODE_CHAR = String.raw`[\u0600-\u06FFA-Z0-9]`
const GIFT_VOUCHER_SINGLE_RE = new RegExp(`^${GIFT_CODE_CHAR}{3,32}$`)
const GIFT_VOUCHER_PREFIX_RE = new RegExp(`^${GIFT_CODE_CHAR}{2,20}$`)
const GIFT_VOUCHER_SUFFIX_RE = new RegExp(`^${GIFT_CODE_CHAR}{2,12}$`)

export type GiftVoucherValidity =
  | { ok: true }
  | { ok: false; reason: 'missing' | 'not_found' | 'revoked' | 'expired' | 'already_used' }

/** Trim, strip spaces, Persian/Arabic digits → Latin, uppercase Latin letters. */
export function normalizeVanityGiftVoucherCode(raw: string | null | undefined): string {
  let s = String(raw || '').trim().replace(/\s+/g, '')
  s = toAsciiDigits(s)
  s = s.replace(/[a-z]/g, (c) => c.toUpperCase())
  return s
}

export function normalizeGiftVoucherCode(raw: string | null | undefined): string {
  return normalizeVanityGiftVoucherCode(raw)
}

export function normalizeGiftVoucherBatchPrefix(raw: string | null | undefined): string {
  return normalizeVanityGiftVoucherCode(raw).replace(/-+$/g, '')
}

export type GiftVoucherCodeFormatVerdict =
  | { ok: true }
  | { ok: false; reason: 'empty' | 'length' | 'charset' }

export function evaluateVanityGiftVoucherCode(code: string): GiftVoucherCodeFormatVerdict {
  if (!code) return { ok: false, reason: 'empty' }
  if (!GIFT_VOUCHER_SINGLE_RE.test(code)) {
    return { ok: false, reason: code.length < 3 || code.length > 32 ? 'length' : 'charset' }
  }
  return { ok: true }
}

export function evaluateGiftVoucherBatchPrefix(prefix: string): GiftVoucherCodeFormatVerdict {
  if (!prefix) return { ok: false, reason: 'empty' }
  if (!GIFT_VOUCHER_PREFIX_RE.test(prefix)) {
    return { ok: false, reason: prefix.length < 2 || prefix.length > 20 ? 'length' : 'charset' }
  }
  return { ok: true }
}

export function formatPrefixedGiftVoucherCode(prefix: string, suffix: string): string {
  return `${prefix}-${suffix}`
}

export function evaluatePrefixedGiftVoucherCode(code: string): GiftVoucherCodeFormatVerdict {
  const parts = code.split('-')
  if (parts.length !== 2) return evaluateVanityGiftVoucherCode(code)
  const [head, tail] = parts
  if (!head || !tail) return { ok: false, reason: 'charset' }
  const p = evaluateGiftVoucherBatchPrefix(head)
  if (!p.ok) return p
  if (!GIFT_VOUCHER_SUFFIX_RE.test(tail)) {
    return { ok: false, reason: 'charset' }
  }
  return { ok: true }
}

export function evaluateGiftVoucherUsable(opts: {
  status: GiftVoucherCodeStatus
  expiresAt: Date
  now?: Date
}): GiftVoucherValidity {
  const now = opts.now || new Date()
  if (opts.status === 'REVOKED') return { ok: false, reason: 'revoked' }
  if (opts.status === 'REDEEMED' || opts.status === 'RESERVED') return { ok: false, reason: 'already_used' }
  if (opts.status === 'EXPIRED' || opts.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: 'expired' }
  }
  if (opts.status !== 'ACTIVE') return { ok: false, reason: 'not_found' }
  return { ok: true }
}

export function deriveGiftVoucherDisplayStatus(opts: {
  status: GiftVoucherCodeStatus
  expiresAt: Date
  now?: Date
}): GiftVoucherCodeStatus {
  const now = opts.now || new Date()
  if (opts.status === 'ACTIVE' && opts.expiresAt.getTime() <= now.getTime()) return 'EXPIRED'
  return opts.status
}

/** Gift subsidy applies to full court booking basket (court + equipment), capped at subtotal. */
export function applyGiftVoucherToSubtotal(subtotal: number, faceValueToman: number) {
  const sub = Math.max(0, Math.round(Number(subtotal) || 0))
  const face = Math.max(0, Math.round(Number(faceValueToman) || 0))
  const giftAmount = Math.min(face, sub)
  return {
    subtotalBeforeGift: sub,
    giftAmount,
    total: sub - giftAmount,
  }
}

export const GIFT_VOUCHER_META_AMOUNT_KEY = 'giftVoucherAmount'
export const GIFT_VOUCHER_META_CODE_KEY = 'giftVoucherCode'
export const GIFT_VOUCHER_META_ID_KEY = 'giftVoucherId'

export function giftVoucherAmountFromMeta(meta: Record<string, unknown>): number {
  const n = Number(meta[GIFT_VOUCHER_META_AMOUNT_KEY])
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.floor(n)
}

export function settlementGrossWithGiftVoucher(paymentAmount: number, meta: Record<string, unknown>): number {
  const athletePaid = Math.max(0, Math.floor(Number(paymentAmount) || 0))
  return athletePaid + giftVoucherAmountFromMeta(meta)
}