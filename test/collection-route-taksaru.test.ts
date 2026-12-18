import type { CatalogPoint, PointAnnotation } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveRows } from '@/domain/exploration'
import { remainingRouteLegs, routeApproachGeometry } from '@/games/collection-route/geometry'
import { routeObjectives, routeResumeIndex } from '@/games/collection-route/objectives'
import { taksaru, taksaruApproach, taksaruArticleGuide, taksaruCatalog, taksaruRouteItems, taksaruRows } from '@/games/collection-route/taksaru'
import { routeMarkerGroups } from '@/games/collection-route/viewport'

const catalog: CatalogPoint[] = JSON.parse(readFileSync('public/catalogs/botw.json', 'utf8'))
const byId = new Map(catalog.map(point => [point.id, point]))
const objectives = routeObjectives(taksaruRouteItems(), taksaruCatalog(catalog), 'master')

describe('taksaru 2.05 collection route', () => {
  it('covers the full guide with stable catalog IDs and preserves article order', () => {
    expect(taksaru.id).toBe('taksaru-2.05')
    expect(taksaru.chapters.map(chapter => chapter.id)).toEqual(Array.from({ length: 23 }, (_, i) => i + 1))
    expect(objectives).toHaveLength(taksaru.items.length)
    expect(new Set(objectives.map(({ point }) => point.id)).size).toBe(objectives.length)
    const sourceOrder = taksaru.items.map(item => item.chapter * 1000 + Number(item.reference.split(':')[1]))
    expect(sourceOrder).toEqual([...sourceOrder].sort((a, b) => a - b))
    const seeds = taksaru.items.flatMap(item => item.korok ? [item.korok] : [])
    expect([...seeds].sort((a, b) => a - b)).toEqual(Array.from({ length: 900 }, (_, i) => i + 1))
    // The source visits 776 before 774 and 775; its numbering is not a sort key.
    expect(seeds.slice(seeds.indexOf(773), seeds.indexOf(777))).toEqual([773, 776, 774, 775])
    for (const [category, count] of Object.entries({ shrine: 136, tower: 15, memory: 18, hinox: 40, talus: 40, molduga: 4, temple: 5 }))
      expect(objectives.filter(({ point }) => point.category === category), category).toHaveLength(count)
    for (const { point } of objectives) {
      expect(point.at ?? byId.get(point.parentId ?? '')?.at, point.id).toHaveLength(2)
      expect(taksaruArticleGuide(point.id)?.url, point.id).toMatch(point.parentId === 'temple:FinalTrial' ? /\/wiki\/Final_Trial$/ : point.parentId?.startsWith('temple:') ? /\/vah-(?:ruta|medoh|rudania|naboris)-dungeon\/$/ : /\/76921\/\d+-[a-z0-9-]+$/)
      expect(point.guide, point.id).toBe(point.category === 'korok' ? byId.get(point.id)?.guide : taksaruArticleGuide(point.id)?.url)
    }
  })

  it('opens individual Korok puzzle solutions instead of route chapters', () => {
    const points = new Map(objectives.map(({ point }) => [point.id, point]))
    expect(points.get('korok:P10')?.guide).toBe('https://www.zeldadungeon.net/wiki/Great_Plateau#Seed001')
    expect(points.get('korok:H23')?.guide).toBe('https://www.zeldadungeon.net/wiki/Hebra_West_Summit#Seed388')
    for (const id of ['korok:L17', 'korok:L18']) {
      expect(points.has(id)).toBe(true)
      expect(points.get(id)?.guide).toBeUndefined()
      expect(taksaruArticleGuide(id)?.url).toContain('gamefaqs.gamespot.com')
    }
  })

  it('keeps both metal-door Koroks distinct and follows the mapped Kakariko pillars', () => {
    const korok = (number: number) => taksaru.items.find(item => item.korok === number)?.pointId
    expect(korok(7)).toBe('korok:P12')
    expect(korok(19)).toBe('korok:P13')
    expect([45, 46, 47, 48, 49].map(korok)).toEqual(['korok:D12', 'korok:D08', 'korok:D11', 'korok:D10', 'korok:D09'])
    expect(taksaru.items.some(item => item.korok && item.korok <= 54 && item.pointId === 'korok:P14')).toBe(false)
    expect([40, 41, 42, 43].map(korok)).toEqual(['korok:D17', 'korok:D18', 'korok:D19', 'korok:D20'])
    // These two overlap on a flat map: the tail fin is higher than the spout.
    expect([123, 124].map(korok)).toEqual(['korok:Z17', 'korok:Z16'])
  })

  it('includes every interior chest before completion and labels its shrine context', () => {
    const indices = new Map(objectives.map(({ point }, index) => [point.id, index]))
    const shrines = objectives.filter(({ point }) => point.category === 'shrine')
    for (const { point: shrine } of shrines) {
      for (const chest of catalog.filter(point => point.parentId === shrine.id)) {
        expect(indices.get(chest.id), chest.id).toBeLessThan(indices.get(shrine.id)!)
        expect(taksaruArticleGuide(chest.id)?.scope).toBe('shrine')
      }
    }
    expect(objectives.filter(({ point }) => point.interior && !point.parentId?.startsWith('temple:'))).toHaveLength(205)
  })

  it('requires every Divine Beast and Final Trial chest before dungeon completion', () => {
    const indices = new Map(objectives.map(({ point }, index) => [point.id, index]))
    const totals = { Water_Relic: 7, Wind_Relic: 8, Fire_Relic: 11, Electric_Relic: 9, FinalTrial: 7 }
    for (const [beast, total] of Object.entries(totals)) {
      const parentId = `temple:${beast}`
      const children = catalog.filter(point => point.parentId === parentId)
      expect(children).toHaveLength(total)
      const end = indices.get(parentId)!
      expect(objectives.slice(end - total, end).map(({ point }) => point.id)).toEqual(children.map(point => point.id))
      for (const chest of children) {
        expect(chest.at).toBeUndefined()
        expect(taksaruArticleGuide(chest.id)?.scope).toBe(beast === 'FinalTrial' ? 'final-trial' : 'divine-beast')
        expect(chest.key).toMatch(/^MainFieldDungeon_TBox_Dungeon_/)
        expect(chest.rule).toBe('boolean')
      }
    }
    const rows = taksaruRows(objectives.map(({ point }) => point), resolveRows(undefined, catalog, []))
    const firstChest = rows.findIndex(row => row.point.parentId === 'temple:Water_Relic')
    const marked: typeof rows = rows.map(row => ({ ...row, status: 'complete' }))
    marked[firstChest] = { ...marked[firstChest]!, status: 'incomplete' }
    expect(routeResumeIndex(marked)).toBe(firstChest)
  })

  it('retains explicit warp destinations instead of drawing cross-map walks', () => {
    const jumps = objectives.filter(item => item.jumpBefore)
    expect(jumps.slice(0, 4).map(({ point }) => taksaruApproach(point.id, byId)[0])).toEqual([
      byId.get('tower:great-plateau-tower')!.at,
      byId.get('shrine:Dungeon038')!.at,
      byId.get('shrine:Dungeon041')!.at,
      byId.get('shrine:Dungeon044')!.at,
    ])
  })

  it('preserves every visible stop and its exact anchor throughout the route', () => {
    const anchors = objectives.map(({ point }) => point.korokPath?.points.at(-1) ?? point.at ?? byId.get(point.parentId!)!.at!)
    const indices = objectives.map((_, i) => i)
    expect(indices).toHaveLength(1654)
    for (const visible of [indices, indices.filter(i => i >= 682 && i % 3 !== 0), []]) {
      for (const scale of [0.125, 0.5, 1, 2, 4]) {
        const groups = routeMarkerGroups(anchors, visible, 682, scale)
        expect(groups.flatMap(g => g.indices).sort((a, b) => a - b)).toEqual(visible)
        if (scale >= 1) {
          expect(groups.every(g => !g.cluster && g.indices.every(i => anchors[i][0] === g.at[0] && anchors[i][1] === g.at[1]))).toBe(true)
          expect(groups).toHaveLength(new Set(visible.map(i => anchors[i].join(','))).size)
        }
      }
    }
    const jumps = new Set(indices.filter(i => objectives[i].jumpBefore))
    const warps = new Map(objectives.flatMap(({ point }, i) => taksaruApproach(point.id, byId).map(at => [i, at] as const)))
    const puzzles = new Map(objectives.flatMap(({ point }, i) => point.korokPath ? [[i, point.korokPath.points.slice(0, -1)] as const] : []))
    const { legs } = routeApproachGeometry(anchors, jumps, puzzles, warps)
    expect(warps.size).toBe(60)
    expect(puzzles.size).toBe(128)
    const approach = legs.find(leg => leg.from === 836 && leg.warpOrigins)
    expect(approach?.points[0]).toEqual(byId.get('temple:Electric_Relic')!.at)
    expect(approach?.warpOrigins?.length).toBeGreaterThan(0)
    const filtered = remainingRouteLegs(legs, new Set(approach!.warpOrigins))
    expect(filtered).not.toContain(approach)
    expect(filtered.some(leg => leg.from === 836 && leg.to === 837)).toBe(true)
  })

  it('keeps authored place reminders without adding coverage-only bridge stops', () => {
    const bridge = taksaru.items.find(item => item.pointId === 'location:Location_GoronBridge')!
    expect([bridge.chapter, bridge.reference]).toEqual([10, 'node:088'])
    expect(taksaru.items.find(item => item.pointId === 'location:Location_MinakkareBridgeEast')?.chapter).toBe(16)
    expect(taksaru.items.some(item => item.pointId === 'location:Location_MinakkareBridge')).toBe(false)
    expect(taksaru.items.some(item => item.pointId === 'location:Location_MinakkareBridgeWest')).toBe(false)
    expect(taksaru.items.find(item => item.korok === 585)?.pointId).toBe('korok:A52')
  })

  it('links every visit to source evidence and includes only one acceptance per quest', () => {
    const evidence = JSON.parse(readFileSync('scripts/botw-taksaru-evidence.json', 'utf8'))
    expect(evidence.items.map((item: { pointId: string }) => item.pointId)).toEqual(objectives.map(({ point }) => point.id))
    const quests = taksaru.items.filter(item => byId.get(item.pointId)!.category.includes('quest'))
    expect(quests).toHaveLength(138)
    expect(new Set(quests.map(item => item.pointId)).size).toBe(quests.length)
    for (const quest of quests) {
      expect(quest.phase, quest.pointId).toBe('accept')
      expect(objectives.some(({ point }) => point.id === quest.pointId), quest.pointId).toBe(true)
    }
    expect(taksaru.items.filter(item => item.pointId === 'quest:misko-the-great-bandit').map(item => item.chapter)).toEqual([2])
    expect(taksaru.items.filter(item => item.pointId === 'quest:the-weapon-connoisseur').map(item => item.chapter)).toEqual([3])
    // A short quest uses the same acceptance semantics as a long, deferred quest.
    expect(quests.find(item => item.pointId === 'quest:kokos-kitchen')?.phase).toBe('accept')
    expect(taksaru.items.some(item => item.pointId === 'quest:ex-treasure-fairy-clothes')).toBe(false)
    expect(taksaru.items.some(item => item.pointId === 'chest:3010491383')).toBe(true)
    expect(evidence.omittedQuestAcceptances).toHaveLength(14)
    expect(taksaru.items.find(item => item.reference === 'node:106' && item.chapter === 20 && item.pointId.startsWith('hinox:'))?.pointId).toBe('hinox:3785639248')
  })

  it('shares the same quest mark between the route and quest category', () => {
    const item = taksaru.items.find(item => item.pointId === 'quest:misko-the-great-bandit')!
    const annotation: PointAnnotation = { profileId: 'test', pointId: item.pointId, status: 'complete', updatedAt: '2026-12-07T00:00:00Z' }
    const base = resolveRows(undefined, catalog, [annotation])
    const rows = taksaruRows(objectives.map(({ point }) => point), base)
    expect(rows.find(row => row.point.id === item.pointId)?.status).toBe('complete')
    expect(base.find(row => row.point.id === item.pointId)?.status).toBe('complete')
    expect(base.filter(row => row.point.category === 'quest' && row.status === 'complete')).toHaveLength(1)
    const undone = resolveRows(undefined, catalog, [{ ...annotation, status: 'incomplete' }])
    expect(taksaruRows(objectives.map(({ point }) => point), undone).find(row => row.point.id === item.pointId)?.status).toBe('incomplete')
    expect(undone.filter(row => row.point.category === 'quest' && row.status === 'complete')).toHaveLength(0)
    expect(byId.get('quest:GanonQuest')?.at).toEqual([-254, -611.4])
    expect(rows.find(row => row.point.id === 'quest:GanonQuest')?.point.at).toEqual([-811.8, 1966.7])
    expect(rows.find(row => row.point.id === 'quest:GanonQuest')?.point.region).toBe('Great Plateau Tower')
    expect(rows.find(row => row.point.id === 'quest:Find_Impa')?.point.region).toBe('Great Plateau Tower')
    expect(byId.get('quest:Find_Impa')?.region).toBe('Great Plateau Tower')
  })

  it('resumes at the first unchecked objective, including a quest', () => {
    const ids = new Set(taksaru.items.map(item => item.pointId))
    const annotations: PointAnnotation[] = [...ids].map(pointId => ({ profileId: 'test', pointId, status: 'complete', updatedAt: '2026-12-07T00:00:00Z' }))
    const base = resolveRows(undefined, catalog, annotations)
    const rows = taksaruRows(objectives.map(({ point }) => point), base)
    expect(rows.every(row => row.status === 'complete')).toBe(true)
    const acceptance = rows.findIndex(row => row.point.category.includes('quest'))
    rows[acceptance].status = 'incomplete'
    expect(routeResumeIndex(rows)).toBe(acceptance)
    rows[acceptance].status = 'complete'
    const unfinished = rows.findIndex(row => row.point.id === 'korok:D20')
    rows[unfinished].status = 'incomplete'
    expect(routeResumeIndex(rows)).toBe(unfinished)
  })
})
