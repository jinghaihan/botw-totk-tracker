import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { routeObjectives } from '@/games/collection-route/objectives'
import route from '@/games/collection-route/ordered.json'
import { routeVideoGuide } from '@/games/collection-route/videos'
import videos from '@/games/collection-route/videos.json'

const catalog: CatalogPoint[] = JSON.parse(readFileSync('public/catalogs/botw.json', 'utf8'))
const byId = new Map(catalog.map(point => [point.id, point]))
const sourceById = new Map(videos.points.map(point => [point.pointId, point]))

describe('collection-route video guides', () => {
  it('labels source-omitted shrine chests as shrine context instead of a filmed pickup', () => {
    const id = 'chest:Dungeon050:3173256521'
    const source = sourceById.get(id)!
    expect(source).toMatchObject({ scope: 'shrine', contextTime: 268 })
    expect(source.time).toBe(sourceById.get('shrine:Dungeon050')!.time)
    const guide = routeVideoGuide(id)!
    expect(guide.scope).toBe('shrine')
    expect(Number(new URL(guide.url).searchParams.get('t'))).toBe(253)
    expect(routeVideoGuide('chest:Dungeon135:2691561845')?.scope).toBeUndefined()
  })

  it('distinguishes the filmed Woodland wooden chest from a distant Master Mode bow platform', () => {
    expect(sourceById.has('chest:232214255')).toBe(false)
    expect(sourceById.get('chest:956481320')).toMatchObject({ part: 57, time: 1287 })
    expect(sourceById.get('chest:1319867852')).toMatchObject({ part: 57, time: 1309 })
    for (const mode of ['normal', 'master'] as const)
      expect(routeObjectives(route.items, catalog, mode).some(({ point }) => point.id === 'chest:956481320')).toBe(true)
    expect(byId.get('chest:2945309755')).toMatchObject({ at: [3610.5, -1026], mode: 'master' })
    expect(sourceById.get('chest:2945309755')).toMatchObject({ part: 44, time: 621 })
  })

  it('distinguishes the elevated Floria pool pair from the lower northern pool', () => {
    expect(sourceById.get('chest:48319296')).toMatchObject({ part: 54, time: 1445 })
    expect(sourceById.get('chest:1167755580')).toMatchObject({ part: 54, time: 1453 })
    expect(sourceById.has('chest:3602720041')).toBe(false)
    expect(byId.get('chest:1167755580')?.at).toEqual([1853.5, 3694])
  })

  it('uses the filmed stable arrival, boss defeat, and post-beast return locations', () => {
    expect(sourceById.get('stable:Location_FaronHatago001')).toMatchObject({ part: 54, time: 0 })
    expect(sourceById.get('stable:Location_GerudoHatago')).toMatchObject({ part: 63, time: 1512 })
    expect(sourceById.get('chest:Dungeon024:114738522')).toMatchObject({ part: 14, time: 1919 })
    expect(sourceById.get('hinox:3831867213')).toMatchObject({ part: 23, time: 1770 })
    expect(sourceById.has('hinox:1925665429')).toBe(false)
    const objectives = routeObjectives(route.items, catalog, 'master')
    for (const [beast, village] of [
      ['Water_Relic', 'WhiteZora'],
      ['Wind_Relic', 'Rito'],
      ['Fire_Relic', 'Goron'],
      ['Electric_Relic', 'Gerudo'],
    ]) {
      const objective = objectives.find(({ point }) => point.id === `temple:${beast}`)!
      expect(objective.jumpBefore).toBe(true)
      expect(objective.point.at).toEqual(byId.get(`location:Location_${village}`)!.at)
      expect(objective.point.at).not.toEqual(byId.get(objective.point.id)!.at)
    }
  })

  it('links the recorded Traveler bow chest to the correct part and approach', () => {
    expect(routeVideoGuide('chest:1675229188')).toEqual({
      url: 'https://www.bilibili.com/video/BV1pPpJ6QEUb/?p=7&t=790',
      part: 7,
      time: '13:10',
    })
  })

  it('does not invent a timestamp for withdrawn locations or unknown points', () => {
    for (const id of [undefined, '', 'location:Location_TimesShrine', 'location:Location_UMiiVillage', 'location:Location_EzzuBridge', 'unknown'])
      expect(routeVideoGuide(id)).toBeUndefined()
  })

  it('follows the filmed village exit, ridge fights, chest, and Twin Peaks approach', () => {
    const objectives = routeObjectives(route.items, catalog, 'master')
    const index = objectives.findIndex(({ point }) => point.id === 'korok:D05')
    expect(objectives.slice(index, index + 10).map(({ point }) => point.id)).toEqual([
      'korok:D05',
      'chest:3911656389',
      'korok:D17',
      'guardian:144669291',
      'talus:1450825465',
      'chest:2108624220',
      'chest:2746088988',
      'korok:D30',
      'korok:D41',
      'korok:D40',
    ])
    expect(objectives.slice(index, index + 10).every(objective => !objective.jumpBefore)).toBe(true)
    expect(byId.get('chest:3911656389')).toMatchObject({ name: 'Topaz', at: [1707.9, 1079] })
    expect(routeVideoGuide('chest:3911656389')).toEqual({
      url: 'https://www.bilibili.com/video/BV1pPpJ6QEUb/?p=9&t=526',
      part: 9,
      time: '8:46',
    })
  })

  it.each([
    ['korok:D01', [954.4, 942.5], 6, 2487],
    ['korok:D16', [1040.6, 1318.2], 6, 2813],
    ['korok:D17', [1293.4, 1331.4], 9, 697],
    ['korok:D56', [1886.2, 2418.7], 7, 2029],
    ['korok:D55', [1682.7, 2327.6], 9, 2303],
    ['korok:C06', [506.9, -882.6], 28, 325],
    ['korok:C13', [1265.2, -707.3], 28, 597],
    ['korok:L12', [625.2, 2305.9], 49, 215],
    ['korok:L20', [833.8, 2434.6], 51, 2835],
    ['korok:W36', [-4224.9, 2738.1], 68, 2803],
    ['korok:W25', [-4876.9, 2469.7], 69, 107],
    ['talus:1450825465', [1186.6, 1642.8], 9, 943],
    ['talus:2009332164', [1465.9, 1328.9], 17, 2821],
  ] as const)('keeps the verified map identity and visit for %s', (id, at, part, time) => {
    expect(byId.get(id)?.at).toEqual(at)
    expect(sourceById.get(id)).toEqual({ pointId: id, part, time })
    const url = new URL(routeVideoGuide(id)!.url)
    expect(Number(url.searchParams.get('p'))).toBe(part)
    expect(Number(url.searchParams.get('t'))).toBe(time - videos.leadSeconds)
  })

  it.each([
    ['chest:2056288946', 2, 185],
    ['chest:1272405920', 3, 1581],
    ['chest:1116013200', 4, 1547],
    ['chest:1633197501', 4, 1873],
    ['chest:3908874605', 4, 1887],
    ['chest:2215561456', 5, 1621],
    ['chest:2719018821', 6, 1945],
    ['chest:974581977', 6, 2431],
    ['chest:652873662', 7, 393],
    ['chest:520058780', 7, 1839],
    ['chest:4039997011', 8, 471],
  ] as const)('includes the filmed Master Mode platform chest %s', (id, part, time) => {
    expect(byId.get(id)?.mode).toBe('master')
    expect(sourceById.get(id)).toEqual({ pointId: id, part, time })
    expect(routeObjectives(route.items, catalog, 'normal').some(({ point }) => point.id === id)).toBe(false)
    expect(routeObjectives(route.items, catalog, 'master').some(({ point }) => point.id === id)).toBe(true)
  })

  it('records the early quest completions at their filmed visits', () => {
    expect(sourceById.get('quest:wild-horses')).toMatchObject({ part: 8, time: 101 })
    expect(sourceById.get('quest:misko-the-great-bandit')).toMatchObject({ part: 7, time: 2388 })
    expect(sourceById.get('quest:the-priceless-maracas')).toMatchObject({ part: 8, time: 996 })
    const misko = routeObjectives(route.items, catalog, 'master').find(({ point }) => point.id === 'quest:misko-the-great-bandit')!
    expect(misko.point.at).toEqual(byId.get('chest:2437411730')!.at)
    expect(misko.point.at).not.toEqual(byId.get(misko.point.id)!.at)
  })

  it('places the first shrine chest and completion at their filmed actions', () => {
    expect(sourceById.get('chest:Dungeon038:3375369818')).toMatchObject({ part: 1, time: 2201 })
    expect(sourceById.get('shrine:Dungeon038')).toMatchObject({ part: 1, time: 2281 })
  })

  it('requires one bounded source timestamp for every route objective in chronological order', () => {
    const ids = route.items.map(item => item.pointId)
    const durations = new Map(videos.parts.map(part => [part.part, part.duration]))
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(videos.points.map(point => point.pointId)).size).toBe(videos.points.length)
    expect(videos.points.map(point => point.pointId)).toEqual(ids)
    expect(videos.parts.map(part => part.part)).toEqual(Array.from({ length: 90 }, (_, index) => index + 1))
    let previous: { part: number, time: number } | undefined
    for (const id of ids) {
      const point = sourceById.get(id)
      expect(point, id).toBeDefined()
      expect(point!.time, id).toBeGreaterThanOrEqual(0)
      expect(point!.time, id).toBeLessThan(durations.get(point!.part)!)
      if (previous) {
        expect(point!.part, id).toBeGreaterThanOrEqual(previous.part)
        if (point!.part === previous.part)
          expect(point!.time, id).toBeGreaterThanOrEqual(previous.time)
      }
      previous = point
      const url = new URL(routeVideoGuide(id)!.url)
      expect(url.origin).toBe('https://www.bilibili.com')
      expect(Number(url.searchParams.get('p'))).toBe(point!.part)
      expect(Number(url.searchParams.get('t'))).toBeGreaterThanOrEqual(0)
      expect(Number(url.searchParams.get('t'))).toBeLessThanOrEqual(point!.time)
    }
  })

  it('keeps video identity after filtering Master Mode encounters', () => {
    for (const mode of ['normal', 'master'] as const) {
      const objectives = routeObjectives(route.items, catalog, mode)
      const chest = objectives.find(({ point }) => point.id === 'chest:1675229188')!
      expect(routeVideoGuide(chest.point.id)?.url).toContain('p=7&t=790')
    }
  })
})
