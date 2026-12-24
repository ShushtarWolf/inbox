import { describe, expect, it } from 'vitest'
import {
  extractNewsImageFromFeedBlock,
  extractNewsImagesFromHtml,
  isPlaceholderNewsImage,
  isThinNewsBanner,
  pickBestNewsImage,
  publicNewsImageUrl,
} from './newsImage.ts'
import { parseNewsFeed, parseVarzesh3News } from './newsRss.ts'

describe('news story images', () => {
  it('reads the Varzesh3 picture and drops the default gray placeholder', () => {
    const items = parseVarzesh3News(JSON.stringify({
      items: [
        {
          title: 'پیام آلکاراس برای رقبا',
          shortDescription: 'آلکاراس برد.',
          publishedOn: '2026-12-14T20:22:03Z',
          link: 'https://www.varzesh3.ir/news/1/alcaraz',
          picture: 'https://news-cdn.varzesh3.ir/pictures/2026/12/14/A/1r2pkxmc4.webp',
        },
        {
          title: 'نایب قهرمانی مشکات',
          shortDescription: 'تنیس',
          publishedOn: '2026-12-01T20:22:03Z',
          link: 'https://www.varzesh3.ir/news/2/meshkat',
          picture: 'https://static.varzesh3.ir/img/default/default-news.jpg',
        },
      ],
    }))
    expect(items[0]?.imageUrl).toBe('https://news-cdn.varzesh3.ir/pictures/2026/12/14/A/1r2pkxmc4.webp')
    expect(items[1]?.imageUrl).toBeNull()
    expect(isPlaceholderNewsImage('https://static.varzesh3.ir/img/default/default-news.jpg')).toBe(true)
  })

  it('reads RSS media:content and description photos', () => {
    const items = parseNewsFeed(`<?xml version="1.0"?><rss><channel>
      <item>
        <title>Jessica Pegula</title>
        <link>https://tennishead.net/pegula/</link>
        <media:content url="https://cdn1.tennishead.net/uploads/photo.jpg" type="image/jpeg" width="1920" height="1280" />
        <description>خلاصه</description>
      </item>
      <item>
        <title>London P1</title>
        <link>https://thebandeja.com/london-p1/</link>
        <description><![CDATA[<img src="https://thebandeja.com/wp-content/uploads/2026/08/OlympiaLondon-P1.jpg" />]]></description>
      </item>
    </channel></rss>`)
    expect(items[0]?.imageUrl).toBe('https://cdn1.tennishead.net/uploads/photo.jpg')
    expect(items[1]?.imageUrl).toBe('https://thebandeja.com/wp-content/uploads/2026/08/OlympiaLondon-P1.jpg')
  })

  it('prefers a body photo when og:image is a thin banner', () => {
    const html = `
      <meta property="og:image" content="https://thebandeja.com/banner.jpeg" />
      <meta property="og:image:width" content="2560" />
      <meta property="og:image:height" content="235" />
      <article>
        <img src="data:image/gif;base64,AAAA" />
        <img src="https://thebandeja.com/wp-content/uploads/2026/08/OlympiaLondon-P1.jpg" />
      </article>
    `
    expect(isThinNewsBanner(2560, 235)).toBe(true)
    expect(extractNewsImagesFromHtml(html, 'https://thebandeja.com/story/')[0])
      .toBe('https://thebandeja.com/wp-content/uploads/2026/08/OlympiaLondon-P1.jpg')
  })

  it('upgrades http photos and rejects logos and ad strips', () => {
    expect(publicNewsImageUrl('http://www.padeladdict.com/wp-content/uploads/2026/12/bea.jpg'))
      .toBe('https://www.padeladdict.com/wp-content/uploads/2026/12/bea.jpg')
    expect(pickBestNewsImage([
      'https://tennisnow.com/wp-content/uploads/2025/08/Pro-Player-Gear-610X150-03.jpg',
      'https://padelstar.es/wp-content/uploads/2022/12/PADEL-STAR-HORIZONTAL-150X36.png',
      'https://tennisnow.com/wp-content/uploads/2026/12/Akira_Santillan.jpg',
    ])).toBe('https://tennisnow.com/wp-content/uploads/2026/12/Akira_Santillan.jpg')
    expect(extractNewsImageFromFeedBlock('<item><description>no photo</description></item>')).toBeNull()
    expect(publicNewsImageUrl('https://www.varzesh3.ir/_next/image?url=%2Fassets%2Ficons%2Fclose.svg&w=48&q=75')).toBeNull()
    expect(publicNewsImageUrl('https://biz-cdn.varzesh3.ir/banners/2026/12/21/C/oihlfxnz.gif')).toBeNull()
  })
})
