/** Approved padel/tennis news feeds. Booking platforms are excluded on purpose. */

export type NewsSport = 'padel' | 'tennis' | 'both'

export type NewsSource = {
  id: string
  name: string
  feedUrl: string
  language: string
  /** Dedicated sport feeds still drop items that never mention padel or tennis. */
  sportHint: NewsSport
  /** General sports desks must match a padel/tennis keyword before publish. */
  requireKeyword: boolean
  /** Varzesh3 publishes sport desks as JSON, not RSS. */
  format?: 'rss' | 'varzesh3'
}

export const NEWS_SOURCES: NewsSource[] = [
  { id: 'varzesh3-tennis', name: 'ورزش سه', feedUrl: 'https://web-api.varzesh3.ir/v1.0/Tennis/news', language: 'fa', sportHint: 'tennis', requireKeyword: false, format: 'varzesh3' },
  { id: 'varzesh3-padel', name: 'ورزش سه', feedUrl: 'https://web-api.varzesh3.ir/v1.0/Padel/news', language: 'fa', sportHint: 'padel', requireKeyword: false, format: 'varzesh3' },
  { id: 'iritf', name: 'فدراسیون تنیس ایران', feedUrl: 'https://iritf.ir/feed/', language: 'fa', sportHint: 'both', requireKeyword: true },
  { id: 'varzesh3', name: 'ورزش سه', feedUrl: 'https://www.varzesh3.ir/rss/all', language: 'fa', sportHint: 'both', requireKeyword: true },
  { id: 'isna-net', name: 'ایسنا', feedUrl: 'https://www.isna.ir/rss/tp/137', language: 'fa', sportHint: 'both', requireKeyword: true },
  { id: 'irna-sport', name: 'ایرنا', feedUrl: 'https://www.irna.ir/rss/tp/14', language: 'fa', sportHint: 'both', requireKeyword: true },
  { id: 'mehr-net', name: 'مهر', feedUrl: 'https://www.mehrnews.com/rss/tp/60', language: 'fa', sportHint: 'both', requireKeyword: true },
  { id: 'padeladdict', name: 'Padel Addict', feedUrl: 'https://www.padeladdict.com/feed/', language: 'es', sportHint: 'padel', requireKeyword: false },
  { id: 'thebandeja', name: 'The Bandeja', feedUrl: 'https://thebandeja.com/feed/', language: 'en', sportHint: 'padel', requireKeyword: false },
  { id: 'padelpaper', name: 'The Padel Paper', feedUrl: 'https://thepadelpaper.com/feed/', language: 'en', sportHint: 'padel', requireKeyword: false },
  { id: 'padelmag-fr', name: 'Padel Magazine', feedUrl: 'https://padelmagazine.fr/feed/', language: 'fr', sportHint: 'padel', requireKeyword: false },
  { id: 'padelmag-it', name: 'Padel Magazine Italia', feedUrl: 'https://padelmagazine.it/feed/', language: 'it', sportHint: 'padel', requireKeyword: false },
  { id: 'mrpadel', name: 'Mr Padel Paddle', feedUrl: 'https://www.mrpadelpaddle.com/feed/', language: 'it', sportHint: 'padel', requireKeyword: false },
  { id: 'padelstar', name: 'PadelStar', feedUrl: 'https://www.padelstar.es/feed/', language: 'es', sportHint: 'padel', requireKeyword: false },
  { id: 'tennismajors', name: 'Tennis Majors', feedUrl: 'https://www.tennismajors.com/feed', language: 'en', sportHint: 'tennis', requireKeyword: false },
  { id: 'tennis365', name: 'Tennis365', feedUrl: 'https://www.tennis365.com/feed/', language: 'en', sportHint: 'tennis', requireKeyword: false },
  { id: 'tennishead', name: 'Tennishead', feedUrl: 'https://tennishead.net/feed/', language: 'en', sportHint: 'tennis', requireKeyword: false },
  { id: 'tennisnow', name: 'Tennis Now', feedUrl: 'https://www.tennisnow.com/feed/', language: 'en', sportHint: 'tennis', requireKeyword: false },
  { id: 'ubitennis', name: 'Ubitennis', feedUrl: 'https://www.ubitennis.net/feed/', language: 'en', sportHint: 'tennis', requireKeyword: false },
  { id: 'espn-tennis', name: 'ESPN Tennis', feedUrl: 'https://www.espn.com/espn/rss/tennis/news', language: 'en', sportHint: 'tennis', requireKeyword: false },
  { id: 'usopen', name: 'US Open', feedUrl: 'https://www.usopen.org/en_US/news/rss/usopen.rss', language: 'en', sportHint: 'tennis', requireKeyword: false },
]

/** Hosts that sell court time or send players to a booking competitor. */
export const BLOCKED_NEWS_HOSTS = [
  'aloplay.io',
  'aloplay.com',
  'alo-varzesh.com',
  'alovarzesh.com',
  'courtic.ir',
  'raqetzone.com',
  'padeliran.ir',
  'varzesha.com',
  'playtomic.io',
  'playtomic.com',
  'offtheglass.com',
  'off-the-glass.com',
  'lta.org.uk',
  'usta.com',
  'playtennis.usta.com',
  'tennis.com.au',
]

const KEYWORD_RE = /پدل|تنیس|padel|tennis/i
export const OTHER_RACKET_SPORT_RE = /(?:تنیس|تنس)[\s\u200c-]*روی[\s\u200c-]*میز|پینگ[\s\u200c-]?پنگ|table[\s-]*tennis|ping[\s-]*pong|پیکل[\s\u200c-]*بال|pickle[\s-]*ball/gi
const TABLE_TENNIS_RE = /(?:تنیس|تنس)[\s\u200c-]*روی[\s\u200c-]*میز|پینگ[\s\u200c-]?پنگ|table[\s-]*tennis|ping[\s-]*pong|پیکل[\s\u200c-]*بال|pickle[\s-]*ball/i

export function otherNewsSport(text: string): 'table-tennis' | 'pickleball' | null {
  if (/پیکل[\s\u200c-]*بال|pickle[\s-]*ball/i.test(text)) return 'pickleball'
  if (TABLE_TENNIS_RE.test(text)) return 'table-tennis'
  return null
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return ''
  }
}

export function isBlockedNewsUrl(url: string): boolean {
  const host = hostOf(url)
  if (!host) return true
  return BLOCKED_NEWS_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`))
}

export function mentionsRacketSport(text: string): boolean {
  if (TABLE_TENNIS_RE.test(text) && !/پدل|padel/i.test(text)) return false
  return KEYWORD_RE.test(text.replace(OTHER_RACKET_SPORT_RE, ' '))
}

export function detectNewsSport(text: string, hint: NewsSport): NewsSport {
  const cleaned = text.replace(OTHER_RACKET_SPORT_RE, ' ').replace(/فدراسیون[\s\u200c]+تنیس/g, ' ')
  const padel = /پدل|padel|بادل/i.test(cleaned)
  const tennis = /تنیس|tennis|تنس/i.test(cleaned)
  if (padel && tennis) return 'both'
  if (padel) return 'padel'
  if (tennis) return 'tennis'
  return hint
}

export function publicNewsSport(item: { sport: string; titleFa: string; summaryFa?: string | null }): string {
  const title = item.titleFa || ''
  const summary = item.summaryFa || ''
  const other = otherNewsSport(title)
  if (other && !/پدل|padel/i.test(title) && !/تنیس|tennis|تنس/i.test(title.replace(OTHER_RACKET_SPORT_RE, ' '))) return other
  const titleSport = detectNewsSport(title, 'both')
  if (titleSport !== 'both') return titleSport
  if (/پدل|padel/i.test(title) && /تنیس|tennis|تنس/i.test(title)) return 'both'
  if (!other && otherNewsSport(summary) && !mentionsRacketSport(summary)) return otherNewsSport(summary)!
  const stored = item.sport === 'padel' || item.sport === 'tennis' ? item.sport : 'both'
  return detectNewsSport(`${title} ${summary}`, stored)
}

export function looksPersian(text: string): boolean {
  const letters = text.replace(/[^\p{L}]/gu, '')
  if (!letters) return false
  const persian = letters.replace(/[^\u0600-\u06FF]/g, '')
  return persian.length / letters.length >= 0.45
}
