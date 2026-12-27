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

  // Use amiibo gear from both games, including the Awakening set, independent of translated reward names.
  for (const id of Object.keys(placements.amiiboRewards))
    chest(id).amiiboChest = true
}
