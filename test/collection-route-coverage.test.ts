import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import discoveries from '../scripts/botw-discoveries.json'
import { createProgressReader } from '../src/domain/completion'
import { routeObjectives } from '../src/games/collection-route/objectives'
import route from '../src/games/collection-route/ordered.json'
import { snapshot } from './helpers/snapshot'

const catalog: CatalogPoint[] = JSON.parse(readFileSync('public/catalogs/botw.json', 'utf8'))
const byId = new Map(catalog.map(point => [point.id, point]))

describe('botw collection route discovery coverage', () => {
  for (const mode of ['normal', 'master'] as const) {
    it(`retains every collectible and a visit for every mapped discovery field in ${mode} mode`, () => {
      const objectives = routeObjectives(route.items, catalog, mode)
      const ids = new Set(objectives.map(({ point }) => point.id))
      expect(objectives.filter(({ point }) => point.category === 'korok')).toHaveLength(900)
      expect(objectives.filter(({ point }) => point.category === 'shrine')).toHaveLength(136)
      expect(objectives.filter(({ point }) => point.category === 'tower')).toHaveLength(15)
      expect(objectives.filter(({ point }) => point.category === 'temple')).toHaveLength(4)
      expect(objectives.filter(({ point }) => point.category === 'memory')).toHaveLength(18)
      expect(ids.size).toBe(objectives.length)
      expect(new Set(discoveries.coverage.map(item => item.flag)).size).toBe(323)
      for (const visit of discoveries.coverage) {
        expect(ids.has(visit.objectiveId), visit.flag).toBe(true)
        if (visit.basis === 'explicit')
          expect(byId.get(visit.objectiveId)?.key, visit.flag).toBe(visit.flag)
        if (visit.basis === 'shrine')
          expect(String(byId.get(visit.objectiveId)?.key)).toBe(visit.flag.replace('Location_', 'Clear_'))
      }
      for (const { point } of objectives) {
        expect(point.at ?? byId.get(point.parentId ?? '')?.at, point.id).toHaveLength(2)
        expect((point.at ?? byId.get(point.parentId ?? '')?.at)!.every(Number.isFinite)).toBe(true)
      }
    })
  }

  it('keeps task visits together and warps to the ice pickup before the shrine', () => {
    const objectives = routeObjectives(route.items, catalog, 'master')
    const index = (id: string) => objectives.findIndex(({ point }) => point.id === id)
    const town = index('location:Location_UMiiVillage')
    const construction = index('quest:from-the-ground-up')
    expect(town + 1).toBe(construction)
    expect(objectives[construction].point.at).toEqual([3964.3, -1612.2])
    expect(byId.get('quest:from-the-ground-up')?.at).toEqual([3331.2, 2284.6])
    const ice = index('location:Location_IceHouse')
    expect(objectives[ice].jumpBefore).toBe(true)
    expect(objectives[ice + 1].point.parentId).toBe('shrine:Dungeon107')
    expect(objectives[ice + 1].jumpBefore).toBe(false)
    expect(index('location:Location_OrdinBridge') + 1).toBe(index('temple:Fire_Relic'))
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
