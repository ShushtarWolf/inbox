import { describe, expect, it } from 'vitest'
import { prepareNewsItem } from './newsFilter.ts'
import { parseNewsFeed, parseVarzesh3News, clipNewsSummary } from './newsRss.ts'
import { isBlockedNewsUrl, looksPersian, mentionsRacketSport, NEWS_SOURCES } from './newsSources.ts'

const varzesh = NEWS_SOURCES.find((source) => source.id === 'varzesh3')!
const padel = NEWS_SOURCES.find((source) => source.id === 'padelpaper')!

describe('news feed filter', () => {
  it('keeps a Farsi tennis headline from a general sports feed', () => {
    const prepared = prepareNewsItem(varzesh, {
      title: 'صعود زنان تنیس ایران',
      url: 'https://www.varzesh3.ir/news/1',
      summary: 'تیم ملی تنیس زنان ایران به گروه دوم صعود کرد.',
      publishedAt: new Date('2026-12-20T10:00:00Z'),
      imageUrl: null,
    })
    expect(prepared?.sport).toBe('tennis')
    expect(prepared?.needsTranslation).toBe(false)
  })

  it('drops unrelated sports and booking competitors', () => {
    expect(prepareNewsItem(varzesh, {
      title: 'برد استقلال',
      url: 'https://www.varzesh3.ir/news/2',
      summary: 'فوتبال',
      publishedAt: null,
      imageUrl: null,
    })).toBeNull()

    expect(isBlockedNewsUrl('https://raqetzone.com/news')).toBe(true)
    expect(prepareNewsItem(padel, {
      title: 'Padel club opens',
      url: 'https://playtomic.io/blog/club',
      summary: 'A new padel club',
      publishedAt: null,
      imageUrl: null,
    })).toBeNull()
  })

  it('marks English padel copy for AI translation', () => {
    const prepared = prepareNewsItem(padel, {
      title: 'Spain win the padel final',
      url: 'https://thepadelpaper.com/spain-final/',
      summary: 'Spain beat Argentina in the padel final.',
      publishedAt: new Date('2026-12-18T10:00:00Z'),
      imageUrl: null,
    })
    expect(prepared?.needsTranslation).toBe(true)
    expect(looksPersian('قهرمانی پدل')).toBe(true)
  })

  it('parses RSS items and clips long excerpts', () => {
    const items = parseNewsFeed(`<?xml version="1.0"?><rss><channel>
      <item><title>تنیس ایران</title><link>https://example.com/a</link><description><![CDATA[<p>خلاصه کوتاه</p>]]></description><pubDate>Sun, 20 Dec 2026 10:00:00 GMT</pubDate></item>
    </channel></rss>`)
    expect(items).toHaveLength(1)
    expect(items[0]?.summary).toBe('خلاصه کوتاه')
    expect(clipNewsSummary('الف '.repeat(200)).endsWith('…')).toBe(true)
  })

  it('does not treat ordinary Persian words as padel, and drops table tennis', () => {
    expect(mentionsRacketSport('ذخیره آب مبادله‌شده برای پایداری آبخوان')).toBe(false)
    expect(mentionsRacketSport('مرد تنیس روی میز به صندلی مهم ورزش ایران رسید')).toBe(false)
    expect(mentionsRacketSport('قهرمانی پدل ۵۰۰ امتیازی')).toBe(true)
    expect(prepareNewsItem(varzesh, {
      title: 'بازار آب یزد با ذخیره ۱۰ درصدی',
      url: 'https://www.varzesh3.ir/news/3',
      summary: 'آب مبادله‌شده برای پایداری آبخوان',
      publishedAt: null,
      imageUrl: null,
    })).toBeNull()
  })

  it('reads Varzesh3 sport desk JSON', () => {
    const items = parseVarzesh3News(JSON.stringify({
      items: [{
        title: 'پیام آلکاراس برای رقبا',
        shortDescription: 'آلکاراس با پیروزی در برزیل به استقبال فصل رفت.',
        publishedOn: '2026-12-14T20:22:03Z',
        link: 'https://www.varzesh3.ir/news/2451816/alcaraz',
      }],
    }))
    expect(items).toHaveLength(1)
    expect(items[0]?.title).toContain('آلکاراس')
    expect(items[0]?.imageUrl).toBeNull()
  })
})
