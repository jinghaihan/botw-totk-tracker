import type { ProgressRow } from '@/domain/exploration'
import type { GameId } from '@/domain/game'

export function equipmentArmorProgress(game: GameId, itemId: string, catalog: ReadonlyMap<string, ProgressRow>) {
  // Resource and collection catalogs use different base/upgrade IDs for these items.
  let canonical = itemId.replace(/^Armor_184_/, 'Armor_168_')
  if (game === 'totk')
    canonical = canonical.replace(/^Armor_179_/, 'Armor_1146_')
  else if (canonical === 'Armor_141_Lower')
    canonical = 'Armor_140_Lower'
  return catalog.get(`armor:${itemId}`) ?? catalog.get(`armor:${canonical}`)
}

export function equipmentCompletionAvailable(row: ProgressRow) {
  return row.point.category === 'chest' && row.point.id.startsWith('chest:') && !!row.point.rule && !!row.point.equipmentSource
}

export function equipmentProgressRows(game: GameId, rows: ProgressRow[], catalog: ProgressRow[]): ProgressRow[] {
  const byId = new Map(catalog.map(row => [row.point.id, row]))
  return rows.map((row) => {
    const location = row.point.equipmentSource?.location
    if (!location || (location.kind !== 'chest' && location.kind !== 'interior'))
      return row
    let id: string
    if (game === 'totk') {
      try {
        if (typeof location.hash === 'number' && !Number.isSafeInteger(location.hash))
          return row
        id = `chest:${BigInt(location.hash).toString()}`
      }
      catch { return row }
    }
    else if (location.kind === 'interior') {
      id = `chest:${location.map}:${location.hash}`
    }
    else if (location.map === 'MainField') {
      id = `chest:${location.hash}`
    }
    else {
      return row
    }
    const original = byId.get(id)
    if (!original || original.point.category !== 'chest' || (location.parent && original.point.parentId !== location.parent))
      return row
    return {
      ...original,
      point: {
        ...original.point,
        name: row.point.name,
        at: row.point.at,
        layer: row.point.layer,
        regionLabel: row.point.regionLabel,
        guide: row.point.guide,
        equipmentSource: row.point.equipmentSource,
      },
    }
  })
}
