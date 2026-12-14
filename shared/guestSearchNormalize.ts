import { toAsciiDigits, extractAsciiDigits } from './digits.ts'
import { normalizeIranPhone } from './phone.ts'

/** Arabic letter forms folded to Persian/canonical for guest search matching. */
const ARABIC_TO_CANONICAL: Record<string, string> = {
  '\u064A': '\u06CC', // ي → ی
  '\u0643': '\u06A9', // ك → ک
  '\u0629': '\u0647', // ة → ه
  '\u0623': '\u0627', // أ → ا
  '\u0625': '\u0627', // إ → ا
  '\u0622': '\u0627', // آ → ا (match keyed text stored either way)
  '\u0671': '\u0627', // ٱ → ا
}

const CANONICAL_TO_ARABIC: Record<string, string> = {
  '\u06CC': '\u064A',
  '\u06A9': '\u0643',
}

function stripJoinersAndCollapseSpaces(value: string) {
  return value
    .replace(/[\u200c\u200d]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function toCanonicalChars(value: string) {
  return value.replace(/[\u064A\u0643\u0629\u0623\u0625\u0622\u0671]/g, (ch) => ARABIC_TO_CANONICAL[ch] ?? ch)
}

function toArabicStorageChars(value: string) {
  return value.replace(/[\u06CC\u06A9]/g, (ch) => CANONICAL_TO_ARABIC[ch] ?? ch)
}

/**
 * Normalize guest name / family needles and haystacks (not phones).
 * Lowercases Latin letters; folds Arabic/Persian variants and strips ZWNJ.
 */
export function normalizeGuestSearchComparableText(raw: string): string {
  let s = String(raw ?? '')
  s = s.normalize('NFKC')
  s = stripJoinersAndCollapseSpaces(s)
  s = toCanonicalChars(s)
  return s.toLocaleLowerCase('en-US')
}

export function guestSearchTextIncludes(haystack: string, needle: string): boolean {
  const n = normalizeGuestSearchComparableText(needle)
  if (!n) return true
  return normalizeGuestSearchComparableText(haystack).includes(n)
}

/** Distinct `contains` needles for Prisma when DB may store Arabic or Persian glyphs. */
export function guestSearchDbContainsNeedles(raw: string): string[] {
  const trimmed = stripJoinersAndCollapseSpaces(String(raw ?? '').normalize('NFKC'))
  if (trimmed.length < 2) return []
  const canonical = toCanonicalChars(trimmed)
  const arabic = toArabicStorageChars(canonical)
  return [...new Set([trimmed, canonical, arabic].filter((s) => s.length >= 2))]
}

function stripPhoneDecorators(value: string) {
  return toAsciiDigits(value).replace(/[\s\u200c\u200d\-().]/g, '')
}

/**
 * Normalize typed phone search text (desk / API `field=mobile`).
 * Handles Persian & Arabic-Indic digits and 0098 / +98 / 98 / 9xxxxxxxxx prefixes.
 */
export function normalizeGuestSearchPhoneQuery(raw: string): string {
  let q = stripPhoneDecorators(String(raw ?? ''))
  if (q.startsWith('+98')) q = `0${q.slice(3)}`
  else if (q.startsWith('0098') && q.length > 4) q = `0${q.slice(4)}`
  else if (q.startsWith('98') && q.length >= 12) q = `0${q.slice(2)}`
  return q.replace(/\D/g, '')
}

/** Primary phone needle for exact User lookup (`normalizeIranPhone`). */
export function guestSearchPhoneExactHint(raw: string): string {
  const q = normalizeGuestSearchPhoneQuery(raw)
  return normalizeIranPhone(q) || ''
}

/**
 * Digit needles for `contains` on guestMobile / user.phone (partial search).
 * Includes national and country-prefix forms stored in legacy rows.
 */
export function guestSearchPhoneContainsNeedles(raw: string): string[] {
  const q = normalizeGuestSearchPhoneQuery(raw)
  if (!q) return []

  const set = new Set<string>()
  const push = (value: string) => {
    const v = extractAsciiDigits(value)
    if (v.length >= 3) set.add(v)
  }

  push(q)
  const exact = normalizeIranPhone(q)
  if (exact) {
    push(exact)
    const national = exact.slice(1)
    push(national)
    push(`98${national}`)
    push(`0098${national}`)
  }

  return [...set]
}