import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import process from 'node:process'

// Pinned public marker metadata only. The optional argument is a local copy.
const source = 'https://raw.githubusercontent.com/Bentheminernz/zelda-notes-types/991abe7155f791d98fcf86972164a46ec2fe7349/src/utils/data/totk-save-data-places.json'
const digest = 'd68cec5583b0675e445e9597e7c77d47961e22ae071667fa0134d02ed7fc582a'
const bytes = process.argv[2] ? await readFile(process.argv[2]) : await (await fetch(source)).arrayBuffer()
assert.equal(createHash('sha256').update(new Uint8Array(bytes)).digest('hex'), digest)
const places = JSON.parse(new TextDecoder().decode(bytes))
const catalog = JSON.parse(await readFile('public/catalogs/totk.json', 'utf8'))
const byId = new Map(catalog.map(p => [p.id, p]))
const visits = new Map(catalog.filter(p => String(p.key).startsWith('IsVisitLocation.')).map(p => [p.key, p]))
const layers = { Ground: 'surface', Sky: 'sky', Underground: 'depths' }
const kinds = {
  schemaStone: 'schema',
  schemaYiga: 'yiga',
  mayoi: 'bubbul',
  stoneTalus: 'talus',
  blockGolem: 'flux',
  villageBoss: 'rematch',
  hiddenKorok: 'korok',
  korokCarry: 'korok',
  caveEntrance: 'cave',
  gacha: 'dispenser',
  signboard: 'addison',
  oldMap: 'old-map',
  sagesWill: 'sage-will',
  dragonTears: 'tear',
  stoneMonument: 'tablet',
  gleeok: 'gleeok',
  hinox: 'hinox',
  molduga: 'molduga',
  frox: 'frox',
  shop: 'shop',
}
// Same horizontal position, different altitude classification in the catalog.
// Use only these specific IDs, never a general cross-layer nearest neighbor.
const exceptions = new Map([
  [4, 'schema:127a75c9'],
  [465, 'gleeok:f811d7cb'],
  [539, 'hinox:27ce40e5'],
  [640, 'flux:25d4c463'],
])
const limits = { 'korok': 26, 'bubbul': 85, 'rematch': 85, 'flux': 16, 'schema': 20, 'old-map': 8, 'sage-will': 10 }
function identify(place) {
  const { viewSubCategory: kind, messageLabel: label, coordinates: [x, , z], layer, uid } = place
  if (place.saveDataFlag === 'Challenge')
    return byId.get(label.replace(/^Info_/, 'quest:'))
  if (place.saveDataFlag === 'Location' && label.startsWith('Ex_')) {
    const key = label.slice(3)
    const prefix = { shrine: 'shrine', skyviewTower: 'tower', lightroot: 'lightroot' }[kind]
    if (prefix)
      return byId.get(`${prefix}:${key}`)
    const visit = visits.get(`IsVisitLocation.${key}`)
    // Shared display labels also cover distinct springs and sand-seal rentals.
    if (key === 'WeaponCureSpring' || key === 'RentalZarashiShop_Gerudo')
      return catalog.find(p => p.key?.toString().startsWith(`IsVisitLocation.${key}`) && Math.hypot(p.at[0] - x, p.at[1] - z) < 1)
    if (uid === 3154) // The mine's construct marker shares the mine's label (UID 3105).
      return
    if (visit && (kind !== 'caveEntrance' || visit.category === 'cave'))
      return visit
  }
  const category = place.saveDataFlag === 'VoiceMemory' ? 'voice' : kinds[kind]
  if (!category)
    return
  const distance = p => Math.hypot(p.at[0] - x, p.at[1] - z)
  if (exceptions.has(uid)) {
    const point = byId.get(exceptions.get(uid))
    assert(point.category === category && distance(point) < 2)
    return point
  }
  const candidates = catalog.filter(p => p.category === category && p.at && p.layer === layers[layer]
    && (category !== 'korok' || (p.seeds === 2) === (kind === 'korokCarry')))
    .map(point => ({ point, distance: distance(point) }))
    .sort((a, b) => a.distance - b.distance)
  const [first, second] = candidates
  // SS42 is separately anchored at (1776, 984) by UID 827. The adjacent
  // stationary-light approach is offset from SS41 by just over six units.
  if (uid === 1257) {
    assert(first.point.id === 'korok:2b65a8c6' && first.distance < 7 && second.point.id === 'korok:89830c69')
    return first.point
  }
  if (first && first.distance <= (limits[category] ?? 2) && (!second || second.distance > first.distance * 2 + 1))
    return first.point
}

// A marker UID is not a bit index. Several approach markers can share a bit.
const rows = []
const targets = new Map()
for (const group of Object.values(Object.groupBy(places, p => `${p.saveDataFlag}:${p.id}`))) {
  const { saveDataFlag: flag, id: bit, viewSubCategory: kind, uid } = group[0]
  if (flag === 'NoSaveDataFlag' || flag === 'EnemyDefeatedStrong')
    continue
  const matches = new Set(group.map(identify).filter(Boolean))
  if (!matches.size)
    continue
  assert.equal(matches.size, 1, `Ambiguous markers at ${flag} ${bit}`)
  const [point] = matches
  if (point.category === 'landmark' || (point.category === 'location' && point.rule === 'manual'))
    continue
  if (point.category === 'korok') {
    // Independently check the puzzle number against the existing guide link.
    const number = bit + (flag === 'HiddenKorok' ? 100 : 0)
    assert(point.guide.endsWith(`Korok${String(number).padStart(4, '0')}`), point.id)
  }
  assert(!targets.has(point.id), `Two flags for ${point.id} at ${uid} and ${targets.get(point.id)}`)
  targets.set(point.id, uid)
  const meaning = { Location: 'visited', Challenge: 'quest-completed', EnemyDefeated: 'defeated', VoiceMemory: 'heard' }[flag] ?? 'collected'
  // Visits alone cannot establish shrine clears, tear collection or tablet photos.
  const completionCompatible = flag !== 'Challenge' && !['shrine', 'dragonTears', 'stoneMonument'].includes(kind)
  rows.push({ uid, flag, bit, kind, meaning, pointIds: [point.id], completionCompatible })
}
const coverage = Object.fromEntries(Object.entries(Object.groupBy(rows, row => byId.get(row.pointIds[0]).category)).map(([key, entries]) => [key, entries.length]))
for (const category of ['korok', 'shrine', 'tower', 'lightroot', 'cave', 'well', 'chasm', 'dispenser', 'bubbul', 'addison', 'schema', 'yiga', 'sage-will', 'old-map', 'voice', 'hinox', 'gleeok', 'talus', 'molduga', 'flux', 'frox', 'rematch'])
  assert.equal(coverage[category], catalog.filter(p => p.category === category).length, category)
console.log(coverage, rows.length)
await writeFile('public/zelda-notes/totk.json', JSON.stringify({ schemaVersion: 1, game: 'totk', rows }))
