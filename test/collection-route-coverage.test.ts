import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import discoveries from '../scripts/botw-discoveries.json'
import { createProgressReader } from '../src/domain/completion'
import { routeObjectives, routeResumeIndex } from '../src/games/collection-route/objectives'
import route from '../src/games/collection-route/ordered.json'
import { snapshot } from './helpers/snapshot'

const catalog: CatalogPoint[] = JSON.parse(readFileSync('public/catalogs/botw.json', 'utf8'))
const byId = new Map(catalog.map(point => [point.id, point]))

describe('botw collection route discovery coverage', () => {
  it('requires every individual shrine chest before its shrine completion', () => {
    const indices = new Map(route.items.map((item, index) => [item.pointId, index]))
    const chests = catalog.filter(point => point.category === 'chest' && point.interior && !point.parentId?.startsWith('temple:'))
    expect(chests).toHaveLength(205)
    for (const chest of chests) {
      expect(indices.get(chest.id), chest.id).toBeDefined()
      expect(indices.get(chest.id)!, chest.id).toBeLessThan(indices.get(chest.parentId!)!)
    }
    const objectives = routeObjectives(route.items, catalog, 'master')
    const rows = objectives.map(({ point }) => ({ point, status: 'complete' as const }))
    const index = rows.findIndex(row => row.point.id === 'chest:Dungeon050:3173256521')
    const unfinished = rows.map((row, i) => i === index ? { ...row, status: 'incomplete' as const } : row)
    expect(routeResumeIndex(unfinished)).toBe(index)
  })

  for (const mode of ['normal', 'master'] as const) {
    it(`retains the recorded collectibles in ${mode} mode`, () => {
      const objectives = routeObjectives(route.items, catalog, mode)
      const ids = new Set(objectives.map(({ point }) => point.id))
      expect(objectives.filter(({ point }) => point.category === 'korok')).toHaveLength(900)
      expect(objectives.filter(({ point }) => point.category === 'shrine')).toHaveLength(136)
      expect(objectives.filter(({ point }) => point.category === 'tower')).toHaveLength(15)
      expect(objectives.filter(({ point }) => point.category === 'temple')).toHaveLength(4)
      expect(objectives.filter(({ point }) => point.category === 'memory')).toHaveLength(18)
      expect(ids.size).toBe(objectives.length)
      expect(new Set(discoveries.coverage.map(item => item.flag)).size).toBe(323)
      for (const { point } of objectives) {
        expect(point.at ?? byId.get(point.parentId ?? '')?.at, point.id).toHaveLength(2)
        expect((point.at ?? byId.get(point.parentId ?? '')?.at)!.every(Number.isFinite)).toBe(true)
      }
    })
  }

  it('keeps discovery mapping independent of source-video route coverage', () => {
    for (const visit of discoveries.coverage) {
      expect(byId.has(visit.objectiveId), visit.flag).toBe(true)
      if (visit.basis === 'explicit')
        expect(byId.get(visit.objectiveId)?.key, visit.flag).toBe(visit.flag)
      if (visit.basis === 'shrine')
        expect(String(byId.get(visit.objectiveId)?.key)).toBe(visit.flag.replace('Location_', 'Clear_'))
    }
  })

  it('preserves filmed quest positions and warps across withdrawn markers', () => {
    const objectives = routeObjectives(route.items, catalog, 'master')
    const construction = objectives.find(({ point }) => point.id === 'quest:from-the-ground-up')!
    expect(construction.point.at).toEqual([3964.3, -1612.2])
    expect(byId.get('quest:from-the-ground-up')?.at).toEqual([3331.2, 2284.6])
    for (const id of ['chest:Dungeon107:3717856843', 'dlc-shrine:Dungeon132', 'quest:BalladOfHeroes'])
      expect(objectives.find(({ point }) => point.id === id)?.jumpBefore, id).toBe(true)
    for (const id of ['location:Location_IceHouse', 'location:Location_GarakishiVillage', 'location:Location_StartPoint', 'location:Location_EzzuBridge'])
      expect(objectives.some(({ point }) => point.id === id), id).toBe(false)
  })

  it('reads the restored landmark, fountain, and construction discovery fields', () => {
    for (const [id, correction] of Object.entries(discoveries.corrections)) {
      const point = byId.get(id)!
      expect(point, id).toMatchObject(correction)
      if ('key' in correction) {
        const reader = createProgressReader(snapshot({ game: 'botw' }))
        expect(createProgressReader(snapshot({ game: 'botw', scalars: { [reader.hash(correction.key)]: 3 } })).status(point), id).toBe('complete')
      }
    }
  })
})
