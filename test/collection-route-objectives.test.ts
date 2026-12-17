import type { CatalogPoint, PointStatus } from '@/domain/game'
import { describe, expect, it } from 'vitest'
import { firstIncompleteIndex, routeDirectory, routeObjectives, routeResumeIndex } from '../src/games/collection-route/objectives'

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

describe('collection-route resume position', () => {
  const row = (category: string, status: PointStatus = 'incomplete', extra: Partial<CatalogPoint> = {}) => ({
    point: { id: category, name: category, category, ...extra },
    status,
  })

  it('restores the exact saved point even after reordering or completion', () => {
    const rows = [row('chest'), row('korok'), row('shrine', 'complete')]
    expect(routeResumeIndex(rows, 'shrine')).toBe(2)
    expect(routeResumeIndex(rows.slice(1), 'shrine')).toBe(1)
    expect(routeResumeIndex(rows, 'chest')).toBe(0)
    expect(routeResumeIndex(rows, 'missing')).toBe(1)
    expect(firstIncompleteIndex(rows)).toBe(1)
    expect(firstIncompleteIndex([rows[0], rows[2]])).toBe(-1)
  })

  it('skips unfinished ordinary overworld chests without changing their status', () => {
    const rows = [row('korok', 'complete'), row('chest'), row('shrine')]
    expect(routeResumeIndex(rows)).toBe(2)
    expect(rows[1].status).toBe('incomplete')
  })

  it('resumes at unfinished EX chests, including the Travel Medallion chest', () => {
    for (const key of ['MainField_TBox_Field_Iron_NoReaction_Aoc_1', 'MainField_TBox_Field_Iron_NoReaction_Aoc_long_1']) {
      expect(routeResumeIndex([row('chest'), row('chest', 'incomplete', { key }), row('shrine')])).toBe(1)
      expect(routeResumeIndex([row('chest', 'complete', { key }), row('shrine')])).toBe(1)
    }
  })

  it('still resumes at unfinished shrine chests', () => {
    expect(routeResumeIndex([row('chest'), row('chest', 'incomplete', { interior: true }), row('shrine')])).toBe(1)
    expect(routeResumeIndex([row('chest'), row('chest', 'incomplete', { parentId: 'shrine:0' }), row('shrine')])).toBe(1)
  })

  it('resumes at an unfinished location before later required objectives', () => {
    expect(routeResumeIndex([row('chest'), row('location'), row('korok')])).toBe(1)
  })

  it('resumes at discovered but unfinished shrines without changing their status', () => {
    const shrine = { ...row('shrine'), annotation: { pointId: 'shrine', discovered: true, updatedAt: '' } }
    expect(routeResumeIndex([shrine, row('korok')])).toBe(0)
    expect(shrine.status).toBe('incomplete')
    expect(routeResumeIndex([row('chest', 'incomplete', { parentId: 'shrine' }), shrine, row('korok')])).toBe(0)
    expect(routeResumeIndex([row('shrine'), row('korok')])).toBe(0)
  })

  it('resumes at a discovered shrine after earlier objectives are complete', () => {
    const shrine = { ...row('shrine'), annotation: { pointId: 'shrine', discovered: true, updatedAt: '' } }
    expect(routeResumeIndex([row('korok', 'complete'), shrine, row('chest')])).toBe(1)
  })

  it('stays at the last required objective when only optional chests remain', () => {
    expect(routeResumeIndex([row('chest'), row('korok', 'complete'), row('shrine', 'complete'), row('chest')])).toBe(2)
    expect(routeResumeIndex([row('korok', 'complete'), row('shrine', 'complete')])).toBe(1)
  })

  it('handles an empty route', () => {
    expect(routeResumeIndex([])).toBe(0)
  })
})

describe('route completion filter', () => {
  it('keeps original step numbers and moves directly from 11 to 16', () => {
    const rows = Array.from({ length: 18 }, (_, i) => ({
      status: (i === 10 || i >= 15 ? 'incomplete' : 'complete') as PointStatus,
    }))
    const hidden = routeDirectory(rows, false)
    expect(hidden.indices.map(i => i + 1)).toEqual([11, 16, 17, 18])
    expect(hidden.resolve(0)).toBe(10)
    expect(hidden.positions.get(15)).toBe(1)
    expect(hidden.positions.has(14)).toBe(false)
    expect(hidden.indices[hidden.positions.get(15)! - 1]).toBe(10)
    rows[10].status = 'complete'
    expect(routeDirectory(rows, false).resolve(10)).toBe(15)
    const full = routeDirectory(rows, true)
    expect(full.indices).toHaveLength(18)
    expect(full.resolve(10)).toBe(10)
  })

  it('handles earlier omissions and an empty filtered list', () => {
    const rows = [{ status: 'complete' }, { status: 'incomplete' }, { status: 'complete' }] as const
    expect(routeDirectory([...rows], false).resolve(2)).toBe(1)
    const empty = routeDirectory([rows[0]], false)
    expect(empty.indices).toEqual([])
    expect(empty.resolve(0)).toBe(-1)
    expect(routeDirectory([], false).resolve(0)).toBe(-1)
  })
})
