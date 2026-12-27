import type { CatalogPoint } from '../src/domain/game'
import { describe, expect, it } from 'vitest'
import { createProgressReader } from '../src/domain/completion'
import { snapshot } from './helpers/snapshot'

describe('completion evidence', () => {
  it('distinguishes an absent record from an explicit incomplete record', () => {
    const reader = createProgressReader(snapshot({ scalars: { 42: 0 } }))
    expect(reader.status({ id: 'a', name: 'a', category: 'chest', key: 42, rule: 'boolean' })).toBe('incomplete')
    expect(reader.status({ id: 'b', name: 'b', category: 'chest', key: 43, rule: 'boolean' })).toBeUndefined()
  })
  it('preserves 64-bit treasure IDs without floating point conversion', () => {
    const reader = createProgressReader(snapshot({ game: 'totk', guids: ['17027564096477698406'] }))
    expect(reader.status({ id: 'a', name: 'a', category: 'chest', key: 'guid:17027564096477698406', rule: 'guid' })).toBe('complete')
  })
  it('prefers TOTK chest opening flags for field actors and falls back to GUIDs per variant', () => {
    const id = '15483674811188868433'
    const chest: CatalogPoint = { id: `chest:${id}`, name: 'Arrows', category: 'chest', key: `guid:${id}`, rule: 'guid' }
    const save = snapshot({ game: 'totk' })
    const reader = createProgressReader(save)
    const flag = reader.hash(`IsTreasureBoxOpen.${id}`)
    save.scalars[flag] = 1
    expect(reader.status(chest)).toBe('complete')
    expect(reader.status({ ...chest, rule: 'manual' })).toBeUndefined()
    save.scalars[flag] = 0
    const withGuids = createProgressReader({ ...save, guids: [id, '99'] })
    expect(withGuids.status(chest)).toBe('incomplete')
    expect(withGuids.status({ ...chest, alternateKeys: ['guid:99'] })).toBe('complete')
    save.scalars[reader.hash('IsTreasureBoxOpen.98')] = 1
    expect(reader.status({ ...chest, alternateKeys: ['guid:98'] })).toBe('complete')
  })
  it('recognizes a TOTK interior chest GUID without inferring an opening from a missing flag', () => {
    const chest: CatalogPoint = { id: 'chest:123', name: 'Chest', category: 'chest', key: 'IsTreasureBoxOpen.123', rule: 'boolean' }
    const save = snapshot({ game: 'totk' })
    expect(createProgressReader(save).status(chest)).toBeUndefined()
    expect(createProgressReader({ ...save, guids: ['123'] }).status(chest)).toBe('complete')
  })
  it('keeps BOTW shrine completion separate from its all-chests flag', () => {
    const state = snapshot()
    const reader = createProgressReader(state)
    state.scalars[String(reader.hash('Clear_Dungeon000'))] = 1
    state.scalars[String(reader.hash('CompleteTreasure_Dungeon000'))] = 0
    const shrine: CatalogPoint = { id: 'shrine:0', name: 'test', category: 'shrine', key: 'Clear_Dungeon000', rule: 'boolean' }
    expect(reader.status(shrine)).toBe('complete')
    expect(reader.shrineChests(shrine, []).complete).toBe(false)
    expect(reader.shrineChests(shrine, []).total).toBeNull()
  })
  it('aggregates TOTK child chests using their own opening records', () => {
    const reader = createProgressReader(snapshot({ game: 'totk', scalars: { 42: 1, 43: 0 } }))
    const shrine: CatalogPoint = { id: 'shrine:0', name: 'test', category: 'shrine' }
    const chests: CatalogPoint[] = [42, 43].map(key => ({ id: String(key), name: 'chest', category: 'chest', parentId: shrine.id, key, rule: 'boolean' }))
    expect(reader.shrineChests(shrine, chests)).toMatchObject({ total: 2, opened: 1, complete: false })
  })
})

it('keeps individual tablets unknown until their overall quest is complete', () => {
  const save = snapshot({ game: 'totk' })
  const reader = createProgressReader(save)
  const tablet: CatalogPoint = { id: 'tablet:a', category: 'tablet', name: 'Tablet', key: 'Step_ZonauReliefSearch', values: ['Complete'], rule: 'enum' }
  save.scalars[String(reader.hash('Step_ZonauReliefSearch'))] = reader.hash('Research')
  expect(reader.status(tablet)).toBeUndefined()
  save.scalars[String(reader.hash('Step_ZonauReliefSearch'))] = reader.hash('Complete')
  expect(reader.status(tablet)).toBe('complete')
})
