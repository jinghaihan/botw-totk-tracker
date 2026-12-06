import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'

const catalog = JSON.parse(await readFile('public/catalogs/botw.json', 'utf8'))
const guides = JSON.parse(await readFile('scripts/botw-korok-guides.json', 'utf8'))
const argument = name => process.argv[process.argv.indexOf(name) + 1]
const sourceDir = process.argv.includes('--source-dir') ? argument('--source-dir') : undefined
const referenceUrl = 'https://raw.githubusercontent.com/zeldadungeon/maps/develop/public/botw/markers/seeds.json'
async function readSource(url, filename) {
  if (sourceDir)
    return readFile(resolve(sourceDir, filename), 'utf8')
  const response = await fetch(url)
  if (!response.ok)
    throw new Error(`Failed to fetch ${url}: ${response.status}`)
  return response.text()
}
const referenceText = await readSource(referenceUrl, 'zd-seeds.json')
const markers = new Map(JSON.parse(referenceText).flatMap(group => group.layers.flatMap(layer => layer.markers)).map(marker => [marker.id, marker]))
const sources = [{ game: 'botw', source: referenceUrl, sha256: createHash('sha256').update(referenceText).digest('hex'), note: 'White-path types and coverage from Zelda Dungeon. Exact coordinates and activation order come from linked game actors.' }]
const objects = new Map()
const cells = new Map()
const graph = new Map()
for (const x of 'ABCDEFGHIJ') {
  for (let z = 1; z <= 8; z++) {
    const cell = `${x}-${z}`
    const file = `${cell}_Static.json`
    const url = `https://raw.githubusercontent.com/zeldamods/radar/master/content/map/MainField/${cell}/${file}`
    const text = await readSource(url, file)
    for (const object of JSON.parse(text).Objs) {
      objects.set(object.HashId, object)
      cells.set(object.HashId, cell)
    }
    sources.push({ game: 'botw', source: url, sha256: createHash('sha256').update(text).digest('hex'), note: 'Korok save actors, race Reference links and flower activation signals; coordinates are X/Z.' })
  }
}
for (const object of objects.values()) {
  for (const link of object.LinksToObj ?? []) {
    for (const [a, b] of [[object.HashId, link.DestUnitHashId], [link.DestUnitHashId, object.HashId]]) {
      if (!graph.has(a))
        graph.set(a, new Set())
      graph.get(a).add(b)
    }
  }
}
function component(actor) {
  const seen = new Set([actor])
  const queue = [actor]
  while (queue.length) {
    for (const next of graph.get(queue.pop()) ?? []) {
      if (seen.has(next))
        continue
      seen.add(next)
      queue.push(next)
    }
  }
  return [...seen].map(id => objects.get(id)).filter(Boolean)
}
function nextFlowers(actor) {
  const seen = new Set([actor])
  const queue = [actor]
  const found = []
  while (queue.length) {
    for (const link of objects.get(queue.pop()).LinksToObj ?? []) {
      if (!['BasicSig', 'BasicSigOnOnly', 'Create'].includes(link.DefinitionName))
        continue
      const next = objects.get(link.DestUnitHashId)
      if (!next || seen.has(next.HashId))
        continue
      seen.add(next.HashId)
      if (next.UnitConfigName === 'Obj_Plant_Korok_A_01')
        found.push(next)
      else if (/^(?:LinkTag|SwitchTimeLag)/.test(next.UnitConfigName))
        queue.push(next.HashId)
    }
  }
  return found
}
const coordinate = object => [object.Translate[0], object.Translate[2]].map(value => Math.round(value * 10) / 10)
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const points = {}
for (const point of catalog.filter(point => point.category === 'korok')) {
  const marker = markers.get(guides.markers[point.id])
  if (!marker || marker.coords.length < 2)
    continue
  const actor = Number(point.key.split('_').at(-1))
  if (distance(coordinate(objects.get(actor)), point.at) > 0.2)
    throw new Error(`Korok actor does not match catalog: ${point.id}`)
  const group = component(actor)
  const goals = group.filter(object => object.UnitConfigName === 'FldObj_KorokGoal_A_01' && object.LinksToObj?.some(link => link.DefinitionName === 'Reference' && link.DestUnitHashId === actor))
  let kind
  let ordered
  if (goals.length === 1) {
    kind = 'race'
    const goal = goals[0]
    const starts = goal.LinksToObj.filter(link => link.DefinitionName === 'Reference').map(link => objects.get(link.DestUnitHashId)).filter(object => object?.UnitConfigName === 'FldObj_KorokStartingBlock_A_01')
    if (starts.length !== 1)
      throw new Error(`Expected one race stump: ${point.id}`)
    ordered = [starts[0], goal]
  }
  else {
    kind = 'flowers'
    const flowers = group.filter(object => object.UnitConfigName === 'Obj_Plant_Korok_A_01')
    const first = flowers.filter(object => object['!Parameters']?.IsNoAppearEffect)
    if (first.length !== 1)
      throw new Error(`Expected one first flower: ${point.id}`)
    ordered = [first[0]]
    while (!ordered.at(-1)['!Parameters']?.IsLastKorokFlower) {
      const next = nextFlowers(ordered.at(-1).HashId)
      if (next.length !== 1 || ordered.some(object => object.HashId === next[0].HashId))
        throw new Error(`Ambiguous flower activation chain: ${point.id}`)
      ordered.push(next[0])
    }
    if (ordered.length !== flowers.length)
      throw new Error(`Incomplete flower activation chain: ${point.id}`)
  }
  // Zelda Dungeon stores paths from finish to start in its own map projection.
  const reference = marker.coords.toReversed().map(([z, x]) => [x / 2, -z / 2])
  const path = ordered.map(coordinate)
  if (reference.length !== path.length || reference.some(at => !path.some(actual => distance(at, actual) < 15)))
    throw new Error(`Reference path locations disagree with game actors: ${point.id}`)
  points[point.id] = { kind, points: path, actors: ordered.map(object => object.HashId), korokActor: actor, marker: marker.id, referenceOrderMatches: reference.every((at, index) => distance(at, path[index]) < 5), cells: [...new Set(ordered.map(object => cells.get(object.HashId)))] }
}
if (Object.keys(points).length !== 97)
  throw new Error(`Unexpected reference coverage: ${Object.keys(points).length}`)
await writeFile('scripts/botw-korok-paths.json', `${JSON.stringify({ sources, points }, null, 2)}\n`)
console.log(`Verified ${Object.keys(points).length} reference paths against linked game actors.`)
