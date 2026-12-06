import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'

const catalog = JSON.parse(await readFile('public/catalogs/botw.json', 'utf8'))
const races = catalog.filter(point => point.category === 'korok' && point.detail === 'Goal Ring (Race)')
const sourceIndex = process.argv.indexOf('--source-dir')
const sourceDir = sourceIndex >= 0 ? process.argv[sourceIndex + 1] : undefined
const objects = new Map()
const sources = new Map()
const cells = new Map()
const base = 'https://raw.githubusercontent.com/zeldamods/radar/master/content/map/MainField/'
async function load(cell) {
  if (sources.has(cell))
    return
  const file = `${cell}_Static.json`
  const url = `${base}${cell}/${file}`
  const text = sourceDir ? await readFile(resolve(sourceDir, file), 'utf8') : await (await fetch(url)).text()
  const data = JSON.parse(text)
  sources.set(cell, { game: 'botw', source: url, sha256: createHash('sha256').update(text).digest('hex'), note: 'Race goal Reference links identify the Korok save actor and its starting stump; coordinates are X/Z.' })
  for (const object of data.Objs) {
    objects.set(object.HashId, object)
    cells.set(object.HashId, cell)
  }
}
const cellOf = point => [Math.floor((point.at[0] + 5000) / 1000), Math.floor((point.at[1] + 4000) / 1000)]
const cellName = ([x, z]) => `${String.fromCharCode(65 + x)}-${z + 1}`
for (const cell of new Set(races.map(point => cellName(cellOf(point)))))
  await load(cell)
function goalFor(actor) {
  return [...objects.values()].filter(object => object.UnitConfigName === 'FldObj_KorokGoal_A_01' && object.LinksToObj?.some(link => link.DefinitionName === 'Reference' && link.DestUnitHashId === actor))
}
// Placement groups can straddle map-cell boundaries (for example W58).
for (const point of races) {
  const actor = Number(point.key.split('_').at(-1))
  if (goalFor(actor).length)
    continue
  const [x, z] = cellOf(point)
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    if (x + dx < 0 || x + dx > 9 || z + dz < 0 || z + dz > 7)
      continue
    await load(cellName([x + dx, z + dz]))
    if (goalFor(actor).length)
      break
  }
}
const coordinate = object => [object.Translate[0], object.Translate[2]].map(value => Math.round(value * 10) / 10)
const points = {}
for (const point of races) {
  const korokActor = Number(point.key.split('_').at(-1))
  const goals = goalFor(korokActor)
  if (goals.length !== 1)
    throw new Error(`Expected one linked race goal: ${point.id}`)
  const goal = goals[0]
  const starts = goal.LinksToObj.filter(link => link.DefinitionName === 'Reference').map(link => objects.get(link.DestUnitHashId)).filter(object => object?.UnitConfigName === 'FldObj_KorokStartingBlock_A_01')
  if (starts.length !== 1)
    throw new Error(`Expected one linked starting stump: ${point.id}`)
  const start = starts[0]
  const at = coordinate(goal)
  const korokAt = coordinate(objects.get(korokActor))
  if (Math.hypot(korokAt[0] - point.at[0], korokAt[1] - point.at[1]) > 0.2)
    throw new Error(`Race Korok does not match the catalog location: ${point.id}`)
  points[point.id] = { start: coordinate(start), goal: at, korokActor, startActor: start.HashId, goalActor: goal.HashId, cell: cells.get(goal.HashId) }
}
await writeFile('scripts/botw-korok-races.json', `${JSON.stringify({ sources: [...sources.values()], points }, null, 2)}\n`)
console.log(`Matched ${races.length} race goals to their starting stumps by actor references.`)
