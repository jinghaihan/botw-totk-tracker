import type { CatalogPoint, GameSnapshot, PointStatus } from './game'
import * as CRC32 from 'crc-32'
import murmur from 'murmurhash3js'

export function createProgressReader(snapshot: GameSnapshot) {
  const guids = new Set(snapshot.guids ?? [])
  const cache = new Map<string, number>()
  const hash = (name: string) => {
    if (!cache.has(name))
      cache.set(name, snapshot.game === 'botw' ? CRC32.str(name) >>> 0 : murmur.x86.hash32(name) >>> 0)
    return cache.get(name)!
  }
  const value = (key: string | number) => snapshot.scalars?.[String(typeof key === 'number' ? key : hash(key))]
  function shrineDiscovered(point: CatalogPoint) {
    if (snapshot.game !== 'totk' || point.category !== 'shrine' || point.rule === 'manual' || typeof point.key !== 'string')
      return undefined
    const dungeon = /^DungeonState\.(Dungeon\d+)$/.exec(point.key)?.[1]
    const visited = dungeon && value(`IsVisitLocation.${dungeon}`)
    return visited === undefined ? undefined : visited === 1
  }
  function status(point: CatalogPoint): PointStatus | undefined {
    if (point.rule === 'manual' || point.key === undefined)
      return undefined
    if (snapshot.game === 'totk' && ['quest:DefeatGanondorf', 'quest:MainChallenge'].includes(point.id) && value('IsGameClear') === 1)
      return 'complete'
    if (point.rule === 'guid') {
      if (!snapshot.guids)
        return undefined
      // Some field placements (notably temple chests) use a dedicated flag
      // instead of the GUID list. Each actor variant has its own storage.
      const opened = [String(point.key), ...point.alternateKeys ?? []].some((key) => {
        const id = key.replace(/^guid:/, '')
        if (snapshot.game === 'totk' && point.category === 'chest') {
          const flag = value(`IsTreasureBoxOpen.${id}`)
          if (flag !== undefined)
            return flag === 1
        }
        return guids.has(id)
      })
      return opened ? 'complete' : 'incomplete'
    }
    const actual = value(point.key)
    if (actual === undefined) {
      if (snapshot.game !== 'totk' || point.category !== 'chest')
        return undefined
      const id = /^IsTreasureBoxOpen\.(\d+)$/.exec(String(point.key))?.[1]
      return id && guids.has(id) ? 'complete' : undefined
    }
    if (snapshot.game === 'totk' && point.category === 'tablet' && actual !== hash('Complete'))
      return undefined
    if (point.values?.length)
      return point.values.some(expected => hash(expected) === actual) ? 'complete' : 'incomplete'
    if (point.rule === 'positive')
      return actual > 0 ? 'complete' : 'incomplete'
    return actual === 1 ? 'complete' : actual === 0 ? 'incomplete' : undefined
  }
  function shrineChests(shrine: CatalogPoint, catalog: CatalogPoint[]) {
    const children = catalog.filter(p => p.category === 'chest' && p.parentId === shrine.id)
    if (snapshot.game === 'botw') {
      const dungeon = String(shrine.key).match(/Dungeon\d+/)?.[0]
      const complete = dungeon ? value(`CompleteTreasure_${dungeon}`) : undefined
      return { total: null, opened: null, complete: complete === undefined ? undefined : complete === 1 }
    }
    if (!children.length)
      return { total: null, opened: null, complete: undefined }
    const states = children.map(status)
    return { total: children.length, opened: states.filter(s => s === 'complete').length, complete: states.includes(undefined) ? undefined : states.every(s => s === 'complete') }
  }
  return { hash, status, shrineChests, shrineDiscovered }
}
