import { readFile } from 'node:fs/promises'

const placements = JSON.parse(await readFile(new URL('./totk-chests.json', import.meta.url), 'utf8'))

// MainField and MinusField placements carry the opening records. The standalone
// LargeDungeon templates use different IDs and must not count toward temple totals.
export function linkTotkChests(rows) {
  const points = new Map(rows.map(point => [point.id, point]))
  function chest(id) {
    const point = points.get(id)
    if (point?.category !== 'chest' || point.interior || point.key !== `guid:${id.slice('chest:'.length)}`)
      throw new Error(`Missing TOTK field chest: ${id}`)
    return point
  }
  for (const [parent, ids] of Object.entries(placements.temples)) {
    if (points.get(parent)?.category !== 'temple')
      throw new Error(`Missing TOTK temple: ${parent}`)
    for (const id of ids)
      chest(id).parentId = parent
  }

  // Both reward pools share one marker, independent of translated item names.
  for (const rewards of [placements.amiiboRewards, placements.botwDlcRewards]) {
    for (const id of Object.keys(rewards))
      chest(id).legendaryChest = true
  }
}
