import { toAsciiDigits } from './digits.ts'
import type { CourtAudience } from './courtAudience.ts'

export type CourtRuleLine = {
  kind: 'heading' | 'item' | 'text'
  marker: string
  parts: Array<{ text: string; bold: boolean }>
}

export function parseCourtRules(text: string): CourtRuleLine[] {
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map((raw) => {
    let line = raw
    let kind: CourtRuleLine['kind'] = 'text'
    let marker = ''
    const heading = line.match(/^#{1,6}\s+(.+)$/)
    const wholeBold = line.match(/^\*\*([^*]+)\*\*$/)
    const ordered = line.match(/^([0-9۰-۹٠-٩]+)\\?[.)]\s+(.+)$/)
    const bullet = line.match(/^[-*+]\s+(.+)$/)
    if (heading || wholeBold) {
      kind = 'heading'
      line = (heading || wholeBold)![1]!
    }
    else if (ordered) {
      kind = 'item'
      marker = ordered[1]!
      line = ordered[2]!
    }
    else if (bullet) {
      kind = 'item'
      marker = '•'
      line = bullet[1]!
    }
    const parts: CourtRuleLine['parts'] = []
    for (const [index, part] of line.split(/\*\*([^*]+)\*\*/g).entries()) {
      if (part) parts.push({ text: part.replace(/\\([\\`*_{}[\]()#+\-.!>])/g, '$1'), bold: index % 2 === 1 })
    }
    return { kind, marker, parts }
  })
}

const WEEKDAYS = ['یکشنبه', 'دوشنبه', 'سه شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه']

function normalize(text: string) {
  return toAsciiDigits(text).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').replace(/تأخیر/g, 'تاخیر')
}

/** Display-only details written by clubs in their court descriptions. */
export function courtSlotRules(
  court: { description?: string | null; audience?: string | null },
  baseAudience: CourtAudience,
  date: string,
  startTime: string,
) {
  // ponytail: recognizes explicit Persian court-description patterns; use structured court fields if owners need more varied schedules.
  const text = normalize(court.description || '')
  const delayMatch = text.match(/شروع[^.\n]*?با\s*(\d{1,2})\s*دقیقه\s*تاخیر/)
  const delay = delayMatch ? Number(delayMatch[1]) : 0
  const [hour = 0, minute = 0] = startTime.split(':').map(Number)
  const actual = (hour * 60 + minute + delay) % (24 * 60)
  const actualStart = delay > 0
    ? `${String(Math.floor(actual / 60)).padStart(2, '0')}:${String(actual % 60).padStart(2, '0')}`
    : ''

  let audience = baseAudience
  let exception = false
  const exceptionMatch = text.match(/به\s*استثنای\s*ساعات?\s*(\d{1,2})(?::(\d{2}))?\s*تا\s*(\d{1,2})(?::(\d{2}))?\s*(صبح|عصر|شب)?\s*(?:روزهای|روز)\s*([^.\n]*?)\s*که\s*مختص\s*(بانوان|آقایان)/)
  if (exceptionMatch && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const evening = exceptionMatch[5] === 'عصر' || exceptionMatch[5] === 'شب'
    const toMinutes = (h: string, m?: string) => {
      let value = Number(h)
      if (evening && value < 12) value += 12
      return value * 60 + Number(m || 0)
    }
    const days = exceptionMatch[6]!.split(/\s*(?:،|,|\sو\s)\s*/)
      .map(day => day.trim().replace(/\s+/g, ''))
    const weekday = WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]!.replace(/\s+/g, '')
    const start = hour * 60 + minute
    if (days.includes(weekday)
      && start >= toMinutes(exceptionMatch[1]!, exceptionMatch[2])
      && start < toMinutes(exceptionMatch[3]!, exceptionMatch[4])) {
      audience = exceptionMatch[7] === 'بانوان' ? 'WOMEN' : 'MEN'
      exception = true
    }
  }
  return { actualStart, audience, exception, hasException: Boolean(exceptionMatch) }
}