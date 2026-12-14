import { describe, expect, it } from 'vitest'
import {
  isLinkPreviewBotUserAgent,
  isMarketingLinkCodeShape,
  marketingLinkPublicPath,
  shouldTryMarketingLinkRoute,
} from './clubMarketingLink.ts'

describe('clubMarketingLink', () => {
  it('accepts short lowercase marketing codes', () => {
    expect(isMarketingLinkCodeShape('instagram')).toBe(true)
    expect(isMarketingLinkCodeShape('ab12cd')).toBe(true)
  })

  it('rejects receipt-length segments', () => {
    const receiptLike = 'YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoxMjM0NTY3ODkw'
    expect(shouldTryMarketingLinkRoute(receiptLike)).toBe(false)
  })

  it('routes short code shapes through marketing handler', () => {
    expect(shouldTryMarketingLinkRoute('elm9dm01')).toBe(true)
  })

  it('detects link-preview crawlers', () => {
    expect(isLinkPreviewBotUserAgent('Mozilla/5.0 (compatible; facebookexternalhit/1.1)')).toBe(true)
    expect(isLinkPreviewBotUserAgent('TelegramBot (like TwitterBot)')).toBe(true)
    expect(isLinkPreviewBotUserAgent('Mozilla/5.0 iPhone Safari')).toBe(false)
  })

  it('builds public path', () => {
    expect(marketingLinkPublicPath('abc12345')).toBe('/r/abc12345')
  })
})