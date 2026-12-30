import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const catalog: CatalogPoint[] = JSON.parse(readFileSync('public/catalogs/totk.json', 'utf8'))
const koroks = catalog.filter(point => point.category === 'korok')

describe('puzzles for TOTK Koroks', () => {
  it('uses short puzzle types and links each marker exactly once', () => {
    expect(koroks).toHaveLength(900)
    expect(new Set(koroks.map(p => p.guide)).size).toBe(900)
    expect(new Set(koroks.map(p => p.key)).size).toBe(900)
    const evidence = JSON.parse(readFileSync('scripts/totk-koroks.json', 'utf8')).points
    expect(new Set(koroks.map(p => p.detail)).size).toBe(24)
    for (const point of koroks) {
      const { detail, marker } = evidence[point.id]
      expect(point.detail).toBe(detail)
      expect(new URL(point.guide!).searchParams.get('m')).toBe(marker)
    }
    for (const [code, type] of [['LL37', 'Rock Lift'], ['GH16', 'Goal Ring (Race)'], ['LB46', 'Flower Trail']])
      expect(koroks.find(p => p.name === `Korok ${code}`)?.detail).toBe(type)
  })

  it('starts at the playable position and preserves progress keys', () => {
    const paths = koroks.flatMap(p => p.korokPath ? [p.korokPath] : [])
    expect(paths).toHaveLength(207)
    for (const [kind, count] of Object.entries({ race: 34, flowers: 45, landing: 28, carry: 100 }))
      expect(paths.filter(path => path.kind === kind)).toHaveLength(count)
    for (const point of koroks) {
      expect(point.key).toBe(Number.parseInt(point.id.slice(6), 16))
      if (point.korokPath)
        expect(point.korokPath.points[0]).toEqual(point.at)
    }
    expect(koroks.find(p => p.name === 'Korok GC19')).toMatchObject({
      id: 'korok:603e2b23',
      key: 1614687011,
      values: ['Clear'],
      rule: 'enum',
      korokPath: { kind: 'carry', points: [[-1708, 2341.18], [-1640.75, 2359.43]] },
    })
    expect(koroks.find(p => p.name === 'Korok GH16')?.guide).toMatch(/\?m=Korok0100$/)
    expect(koroks.find(p => p.name === 'Korok LB46')?.korokPath?.points).toHaveLength(10)
    expect(paths.filter(p => p.kind === 'flowers').flatMap(p => p.points)).toHaveLength(275)
  })
})
