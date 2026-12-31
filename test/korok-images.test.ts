import type { CatalogPoint } from '@/domain/game'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { korokImage } from '@/games/korok-images'

describe('direct Korok images from Zelda Dungeon', () => {
  for (const game of ['botw', 'totk']) {
    it(`matches the ${game} guide markers and MediaWiki file paths`, () => {
      const catalog: CatalogPoint[] = JSON.parse(readFileSync(`public/catalogs/${game}.json`, 'utf8'))
      const originals = new Set<string>()
      const missing: string[] = []
      for (const point of catalog.filter(point => point.category === 'korok')) {
        const image = korokImage(point)
        if (!image) {
          missing.push(point.id)
          continue
        }
        const marker = point.guide?.match(/(?:Seed|Korok)(\d+)$/)?.[1]
        const original = image.original ?? image.preview
        const filename = original.split('/').at(-1)!
        expect(filename, point.id).toMatch(new RegExp(`^Korok${marker}[.](png|jpg)$`))
        const hash = createHash('md5').update(filename).digest('hex')
        const path = `${hash[0]}/${hash.slice(0, 2)}/${filename}`
        const base = 'https://www.zeldadungeon.net/wiki/images/'
        expect(original).toBe(base + path)
        if (image.original)
          expect(image.preview).toBe(`${base}thumb/${path}/640px-${filename}`)
        originals.add(original)
      }
      expect(missing.sort()).toEqual(game === 'botw' ? ['korok:L17', 'korok:L18'] : [])
      expect(originals.size).toBe(game === 'botw' ? 898 : 900)
    })
  }

  it('only offers separate full-size requests for available thumbnails', () => {
    expect(korokImage({ category: 'korok', id: 'korok:P10' })).toEqual({
      preview: 'https://www.zeldadungeon.net/wiki/images/a/ae/Korok001.png',
    })
    expect(korokImage({ category: 'korok', id: 'korok:865134f7' })?.original).toBe('https://www.zeldadungeon.net/wiki/images/3/36/Korok0100.png')
    expect(korokImage({ category: 'chest', id: 'korok:P10' })).toBeUndefined()
  })
})
