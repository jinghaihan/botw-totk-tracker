import type { CatalogPoint } from '@/domain/game'
import { describe, expect, it } from 'vitest'
import { routeObjectives } from '../src/games/collection-route/objectives'

const catalog: CatalogPoint[] = [
  { id: 'start', category: 'korok', name: 'Start', at: [0, 0] },
  { id: 'master', category: 'lynel', name: 'Master encounter', mode: 'master', at: [10, 0] },
  { id: 'end', category: 'shrine', name: 'End', at: [20, 0] },
]
const route = [{ pointId: 'start' }, { pointId: 'master', jumpBefore: true }, { pointId: 'end' }]

describe('collection-route objectives', () => {
  it('excludes unavailable encounters and preserves their preceding warp', () => {
    expect(routeObjectives(route, catalog, 'normal').map(({ point, jumpBefore }) => [point.id, jumpBefore])).toEqual([
      ['start', false],
      ['end', true],
    ])
    expect(routeObjectives(route, catalog).map(({ point }) => point.id)).toEqual(['start', 'end'])
  })

  it('keeps the original encounter order and warp in Master Mode', () => {
    expect(routeObjectives(route, catalog, 'master').map(({ point, jumpBefore }) => [point.id, jumpBefore])).toEqual([
      ['start', false],
      ['master', true],
      ['end', false],
    ])
  })

  it('uses a route visit position without moving the shared catalog point', () => {
    const [objective] = routeObjectives([{ pointId: 'start', at: [12, 34] }], catalog)
    expect(objective.point.at).toEqual([12, 34])
    expect(catalog[0].at).toEqual([0, 0])
    expect(objective.point.id).toBe('start')
  })
})
