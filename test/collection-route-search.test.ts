import type { CatalogPoint } from '@/domain/game'
import { describe, expect, it } from 'vitest'
import { routeSearchIndex, searchRoute } from '@/games/collection-route/search'

const points: CatalogPoint[] = [
  { id: 'location:start', category: 'location', name: '复苏神庙' },
  { id: 'chest:bow', category: 'chest', name: '骑士之弓', aliases: ['Knight\'s Bow'], regionLabel: '海拉鲁平原' },
  { id: 'chest:RemainsWater:1', category: 'chest', name: '古代弹簧', parentId: 'temple:Water_Relic' },
  { id: 'temple:Water_Relic', category: 'temple', name: '神兽瓦·露塔', aliases: ['Divine Beast Vah Ruta'] },
]
const index = routeSearchIndex(points)

describe('route search locations', () => {
  it('locates names, English aliases, and multiple words without changing route order or contents', () => {
    const original = structuredClone(points)
    expect(searchRoute(index, '骑士')).toEqual([1])
    expect(searchRoute(index, '  KNIGHT bow  ')).toEqual([1])
    expect(searchRoute(index, '海拉鲁 弓')).toEqual([1])
    expect(searchRoute(index, 'no such place')).toEqual([])
    expect(points).toEqual(original)
  })

  it('locates original one-based step numbers exactly, including full-width input', () => {
    expect(searchRoute(index, '3')).toEqual([2])
    expect(searchRoute(index, '#４')).toEqual([3])
    expect(searchRoute(index, '0')).toEqual([])
    expect(searchRoute(index, '9999')).toEqual([])
  })

  it('matches each point’s own name without inheriting a dungeon name', () => {
    expect(searchRoute(index, '露塔')).toEqual([3])
    expect(searchRoute(index, 'VaH RuTa')).toEqual([3])
    expect(searchRoute(index, '古代弹簧')).toEqual([2])
    expect(searchRoute(index, '')).toEqual([0, 1, 2, 3])
  })
})
