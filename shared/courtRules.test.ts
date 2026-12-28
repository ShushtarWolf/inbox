import { describe, expect, it } from 'vitest'
import { courtSlotRules, parseCourtRules } from './courtRules.ts'
import { publicNewsSport } from './newsSources.ts'

describe('court rules and news classification', () => {
  it('formats court rules as safe text', () => {
    expect(parseCourtRules('**قوانین**\n1\\. **کفش** مناسب\n- <b>آب</b>')).toEqual([
      { kind: 'heading', marker: '', parts: [{ text: 'قوانین', bold: false }] },
      { kind: 'item', marker: '1', parts: [{ text: 'کفش', bold: true }, { text: ' مناسب', bold: false }] },
      { kind: 'item', marker: '•', parts: [{ text: '<b>آب</b>', bold: false }] },
    ])
  })

  it('shows delayed starts and weekday audience exceptions', () => {
    const court = { description: 'ساعت شروع سانسهای این زمین با ۱۰ دقیقه تاخیر از ساعت سانس میباشد.\nاین زمین مختص آقایان است، به استثنای ساعات ۷ تا ۱۰ صبح روزهای شنبه و دوشنبه که مختص بانوان می‌باشد.' }
    expect(courtSlotRules(court, 'MEN', '2026-12-28', '07:00')).toMatchObject({ actualStart: '07:10', audience: 'WOMEN', exception: true })
    expect(courtSlotRules(court, 'MEN', '2026-12-28', '10:00')).toMatchObject({ audience: 'MEN', exception: false })
    expect(courtSlotRules(court, 'MEN', '2026-12-29', '07:00')).toMatchObject({ audience: 'MEN', exception: false })
  })

  it('corrects stored news categories', () => {
    expect(publicNewsSport({ sport: 'tennis', titleFa: 'جوانان، آینده تنیس‌روی‌میز را می‌سازند' })).toBe('table-tennis')
    expect(publicNewsSport({ sport: 'tennis', titleFa: 'رونمایی از برترین‌های پیکلبال', summaryFa: 'به گزارش فدراسیون تنیس ایران' })).toBe('pickleball')
    expect(publicNewsSport({ sport: 'both', titleFa: 'قهرمانی در پدل آسایش', summaryFa: 'به گزارش فدراسیون تنیس ایران' })).toBe('padel')
    expect(publicNewsSport({ sport: 'tennis', titleFa: 'قهرمانی در تور جهانی', summaryFa: '' })).toBe('tennis')
    expect(publicNewsSport({ sport: 'both', titleFa: 'از تنیس گرفته تا پدل' })).toBe('both')
  })
})
