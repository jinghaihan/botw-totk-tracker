import { describe, expect, it } from 'vitest'
import { pointGuideUrl } from '@/games/guide'

describe('point guide links', () => {
  it('preserves normalized article, namespace, marker and section URLs', () => {
    expect(pointGuideUrl('https://www.zeldadungeon.net/wiki/To_Quomo_Shrine')).toBe('https://www.zeldadungeon.net/wiki/To_Quomo_Shrine')
    for (const url of [
      'https://www.zeldadungeon.net/wiki/Walkthrough%3AWind_Temple_(Tears_of_the_Kingdom)',
      'https://www.zeldadungeon.net/wiki/Presenting%3A_Sensor_%2B!',
      'https://www.zeldadungeon.net/wiki/Illusory_Realm#Waterblight_Ganon_at_Vah_Ruta',
      'https://www.zeldadungeon.net/wiki/Hebra_West_Summit#Seed388',
    ])
      expect(pointGuideUrl(url)).toBe(url)
  })
  it('omits absent guides, invalid URLs and executable or insecure links', () => {
    for (const value of [undefined, '', '  ', 'javascript:alert(1)', 'data:text/html,hello', 'http://example.com', 'https://', '//example.com', 'https://user:password@example.com', 'Walkthrough:Wind Temple', 'Tajikats Shrine'])
      expect(pointGuideUrl(value)).toBeUndefined()
  })
})
