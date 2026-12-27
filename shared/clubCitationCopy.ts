import { toPersianDigits } from './jalali.ts'
import { joinWithAnd } from './courtSlotSelection.ts'
import { formatHour } from './recurringSessions.ts'

export type ClubCitationCopyInput = {
  name: string
  city?: string | null
  district?: string | null
  address?: string | null
  /** Localized sport labels already resolved by the caller (e.g. پدل، تنیس). */
  sports?: string[]
  /** Localized amenity labels already resolved by the caller. */
  amenities?: string[]
  openHour?: number | null
  closeHour?: number | null
  priceFrom?: number | null
  priceTo?: number | null
  descriptionFa?: string | null
  /** Absolute club page URL — used in FAQ answers for booking CTAs. */
  pageUrl: string
  listOnly?: boolean
  listProvince?: string | null
}

export type ClubCitationFaq = {
  question: string
  answer: string
}

export type ClubCitationSection = {
  heading: string
  body: string
}

export type ClubCitationCopy = {
  intro: string
  sections: ClubCitationSection[]
  faqs: ClubCitationFaq[]
}

const SECTION_HEADINGS = {
  access: 'آدرس و دسترسی',
  sports: 'ورزش‌ها و امکانات',
  booking: 'نحوه رزرو در اینباکس',
} as const

const FAQ_HEADING = 'سوالات پرتکرار'

export function clubCitationFaqHeading() {
  return FAQ_HEADING
}

export function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
}

function uniqueNonEmpty(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean))]
}

function locationPhrase(input: ClubCitationCopyInput): string {
  const city = input.city?.trim() || ''
  const district = input.district?.trim() || ''
  if (city && district && city !== district) return `${city}، محله ${district}`
  if (city) return city
  return district ? `محله ${district}` : ''
}

function hasHours(input: ClubCitationCopyInput): boolean {
  return (
    typeof input.openHour === 'number'
    && typeof input.closeHour === 'number'
    && Number.isFinite(input.openHour)
    && Number.isFinite(input.closeHour)
    && input.openHour >= 0
    && input.closeHour > input.openHour
  )
}

function hoursPhrase(input: ClubCitationCopyInput): string {
  if (!hasHours(input)) return ''
  const open = toPersianDigits(formatHour(input.openHour!))
  const close = toPersianDigits(formatHour(input.closeHour!))
  return `از ساعت ${open} تا ${close}`
}

function pricePhrase(input: ClubCitationCopyInput): string {
  const from = typeof input.priceFrom === 'number' && input.priceFrom > 0 ? input.priceFrom : null
  const to = typeof input.priceTo === 'number' && input.priceTo > 0 ? input.priceTo : null
  if (from == null) return ''
  const fromK = toPersianDigits(String(Math.round(from / 1000)))
  if (to != null && to > from) {
    const toK = toPersianDigits(String(Math.round(to / 1000)))
    return `از حدود ${fromK} تا ${toK} هزار تومان`
  }
  return `از حدود ${fromK} هزار تومان`
}

function sportsPhrase(sports: string[]): string {
  if (!sports.length) return 'ورزش‌های اعلام‌شده در همین صفحه'
  return joinWithAnd(sports)
}

function amenitiesPhrase(amenities: string[]): string {
  if (!amenities.length) return ''
  return joinWithAnd(amenities)
}

function buildIntro(input: ClubCitationCopyInput): string {
  const name = input.name.trim()
  const location = locationPhrase(input)
  const sports = uniqueNonEmpty(input.sports || [])
  const amenities = uniqueNonEmpty(input.amenities || [])
  const hours = hoursPhrase(input)
  const price = pricePhrase(input)
  const parts = [
    `${location ? `در ${name} (${location})` : `در ${name}`} می‌توانید ${sports.length ? `زمین ${sportsPhrase(sports)}` : 'زمین ورزشی'} را از طریق اینباکس آنلاین رزرو کنید.`,
  ]
  if (amenities.length) parts.push(`امکانات باشگاه: ${amenitiesPhrase(amenities)}.`)
  if (hours) parts.push(`ساعات فعالیت: ${hours}.`)
  if (price) parts.push(`هزینه هر سانس ${price} است.`)
  return parts.join(' ')
}

function accessText(input: ClubCitationCopyInput): string {
  const address = input.address?.trim()
  const location = locationPhrase(input)
  if (address) return `آدرس ${input.name}: ${address}.`
  if (location) return `${input.name} در ${location} قرار دارد.`
  return `آدرس ${input.name} هنوز ثبت نشده است.`
}

function buildSections(input: ClubCitationCopyInput): ClubCitationSection[] {
  const sports = uniqueNonEmpty(input.sports || [])
  const amenities = uniqueNonEmpty(input.amenities || [])
  const sportParts: string[] = []
  if (sports.length) sportParts.push(`ورزش‌های قابل رزرو: ${sportsPhrase(sports)}.`)
  if (amenities.length) sportParts.push(`امکانات باشگاه: ${amenitiesPhrase(amenities)}.`)
  const sections: ClubCitationSection[] = [
    { heading: SECTION_HEADINGS.access, body: `${accessText(input)} برای دیدن مسیر، نقشهٔ همین صفحه را باز کنید.` },
  ]
  if (sportParts.length) sections.push({ heading: SECTION_HEADINGS.sports, body: sportParts.join(' ') })
  sections.push({
    heading: SECTION_HEADINGS.booking,
    body: 'تاریخ، زمین و سانس آزاد را انتخاب کنید و پس از بررسی مبلغ و روش پرداخت، رزرو را تأیید کنید.',
  })
  return sections
}

function buildFaqs(input: ClubCitationCopyInput): ClubCitationFaq[] {
  const name = input.name.trim()
  const sports = uniqueNonEmpty(input.sports || [])
  const hours = hoursPhrase(input)
  const price = pricePhrase(input)
  return [
    {
      question: `${name} کجاست و چطور بروم؟`,
      answer: `${accessText(input)} برای دیدن مسیر، نقشهٔ همین صفحه را باز کنید.`,
    },
    {
      question: `در ${name} چه ورزش‌هایی قابل رزرو است؟`,
      answer: sports.length
        ? `می‌توانید زمین ${sportsPhrase(sports)} را آنلاین رزرو کنید.`
        : 'ورزش هر زمین در بخش انتخاب سانس نمایش داده می‌شود.',
    },
    {
      question: `ساعات فعالیت ${name} چگونه است؟`,
      answer: hours
        ? `ساعات فعالیت باشگاه ${hours} است.`
        : 'سانس‌های آزاد را با انتخاب تاریخ در همین صفحه ببینید.',
    },
    {
      question: `هزینه رزرو زمین در ${name} چقدر است؟`,
      answer: price
        ? `هزینه هر سانس ${price} است. مبلغ نهایی پیش از تأیید رزرو نمایش داده می‌شود.`
        : 'قیمت هر سانس پس از انتخاب تاریخ و ساعت نمایش داده می‌شود.',
    },
    {
      question: `چطور در اینباکس برای ${name} رزرو کنم؟`,
      answer: 'تاریخ، زمین و سانس آزاد را انتخاب کنید، مبلغ را بررسی کنید و رزرو را تأیید کنید. جزئیات رزرو در حساب کاربری شما نمایش داده می‌شود.',
    },
  ]
}

/**
 * Build crawlable FA Persian copy for a club page from real fields only.
 */
export function buildClubCitationCopy(input: ClubCitationCopyInput): ClubCitationCopy | null {
  const name = input.name?.trim()
  const pageUrl = input.pageUrl?.trim()
  if (!name || !pageUrl) return null

  const normalized: ClubCitationCopyInput = {
    ...input,
    name,
    pageUrl,
    sports: uniqueNonEmpty(input.sports || []),
    amenities: uniqueNonEmpty(input.amenities || []),
  }

  if (normalized.listOnly) return buildListOnlyCopy(normalized)

  return {
    intro: buildIntro(normalized),
    sections: buildSections(normalized),
    faqs: buildFaqs(normalized),
  }
}

function buildListOnlyCopy(input: ClubCitationCopyInput): ClubCitationCopy {
  const name = input.name
  const province = input.listProvince?.trim() || ''
  const city = input.city?.trim() || ''
  const district = input.district?.trim() || ''
  const location = province && district === province
    ? uniqueNonEmpty([city, `استان ${province}`]).join('، ')
    : locationPhrase(input)
  const address = input.address?.trim() || ''
  const sports = input.sports || []
  const amenities = input.amenities || []
  const unavailable = `رزرو آنلاین ${name} فعلاً در اینباکس فعال نیست.`

  const intro = [
    location ? `${name} باشگاهی در ${location} است.` : `${name} در فهرست باشگاه‌های اینباکس قرار دارد.`,
    unavailable,
    'برای رزرو آنلاین می‌توانید باشگاه دیگری را از فهرست باشگاه‌ها انتخاب کنید.',
  ].join(' ')

  const access = address
    ? `آدرس ${name}: ${address}. برای دیدن مسیر، نقشهٔ همین صفحه را باز کنید.`
    : location
      ? `${name} در ${location} قرار دارد.`
      : `آدرس ${name} هنوز ثبت نشده است.`

  const sportParts: string[] = []
  if (sports.length) sportParts.push(`ورزش‌های ${name}: ${joinWithAnd(sports)}.`)
  if (amenities.length) sportParts.push(`امکانات این باشگاه شامل ${amenitiesPhrase(amenities)} است.`)

  const sections: ClubCitationSection[] = [{ heading: SECTION_HEADINGS.access, body: access }]
  if (sportParts.length) sections.push({ heading: SECTION_HEADINGS.sports, body: sportParts.join(' ') })

  const faqs: ClubCitationFaq[] = [
    {
      question: `آیا می‌توانم ${name} را آنلاین رزرو کنم؟`,
      answer: `${unavailable} برای رزرو آنلاین می‌توانید باشگاه دیگری را از فهرست باشگاه‌ها انتخاب کنید.`,
    },
    {
      question: `${name} کجاست و چطور بروم؟`,
      answer: access,
    },
  ]
  if (sports.length) {
    faqs.push({
      question: `${name} چه ورزش‌هایی دارد؟`,
      answer: sportParts.join(' '),
    })
  }
  return { intro, sections, faqs }
}

/** FAQPage JSON-LD from citation FAQs; omit when empty. */
export function buildClubFaqPageJsonLd(
  faqs: ClubCitationFaq[],
  opts?: { url?: string },
): Record<string, unknown> | null {
  const items = faqs.filter((item) => item.question.trim() && item.answer.trim())
  if (!items.length) return null

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  }

  if (opts?.url) jsonLd.url = opts.url
  return jsonLd
}
