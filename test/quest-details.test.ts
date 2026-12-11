import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { catalogPointName } from '@/composables/game-labels'
import { pointGuideUrl } from '@/games/guide'
import { botwQuestDetails, questDetails } from '@/games/quest-details'
import { currentLocale, setLocale, tr } from '@/modules/i18n'

const catalog = JSON.parse(readFileSync('public/catalogs/botw.json', 'utf8')) as { id: string, category: string, name: string }[]

describe('quest start information', () => {
  it('attaches only to the exact existing BOTW quest records', () => {
    for (const [id, details] of Object.entries(botwQuestDetails)) {
      expect(catalog.find(point => point.id === id)?.category).toMatch(/quest/)
      expect(questDetails('botw', id)).toBe(details)
      expect(questDetails('totk', id)).toBeUndefined()
      expect(pointGuideUrl(details.guide)).toBe(details.guide)
      expect(details.sources).toContain(details.guide)
    }
    expect(questDetails('botw', 'quest:by-fireflys-light:complete')).toBeUndefined()
    expect(questDetails('botw', 'toString')).toBeUndefined()
  })
  it('keeps the firefly prerequisites and exact weapon sequence available in all five languages', () => {
    const before = currentLocale.value
    try {
      for (const locale of ['zh-CN', 'zh-TW', 'ja-JP', 'ko-KR', 'en-US'] as const) {
        setLocale(locale)
        const weapons = tr('quest.weapons-order').split('\n')
        expect(weapons).toHaveLength(8)
        expect(weapons[0]).toMatch(/^1\. /)
        expect(weapons[7]).toMatch(/^8\. /)
        expect(tr('quest.fireflies-time')).toContain('22:00')
        expect(tr('quest.cottla-time')).toContain('17:00')
        for (const entry of Object.values(botwQuestDetails)) {
          expect(tr(entry.title)).not.toMatch(/^quest\./)
          for (const field of entry.fields)
            expect(tr(field.text)).not.toMatch(/^quest\./)
        }
      }
      setLocale('zh-CN')
      expect(tr('quest.fireflies-prerequisites')).toBe('完成「寻找精灵之泉」和「消失的咕咕鸡」。')
      expect(tr('quest.weapons-order').split('\n')[5]).toBe('6. 守护者之斧+')
      setLocale('ko-KR')
      const point = catalog.find(point => point.id === 'quest:the-weapon-connoisseur')!
      expect(catalogPointName('botw', point, { ids: {}, english: {} })).toBe('어린 무기 마니아')
    }
    finally { setLocale(before) }
  })
})
