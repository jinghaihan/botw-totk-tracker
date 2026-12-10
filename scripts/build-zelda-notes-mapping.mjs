import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const read = async path => JSON.parse(await readFile(path, 'utf8'))
const places = await read('scripts/zelda-notes/botw-places.json')
const evidence = await read('scripts/zelda-notes/botw-korok-evidence.json')
const siteEvidence = await read('scripts/zelda-notes/botw-site-reviews.json')
const catalog = await read('public/catalogs/botw.json')
const labels = (await read('public/labels/botw-en-US.json')).ids
const sources = await read('scripts/zelda-notes/sources.json')
const digest = text => createHash('sha256').update(text).digest('hex')
if (digest(await readFile('scripts/zelda-notes/botw-places.json')) !== sources.placesSha256)
  throw new Error('Official place metadata changed; review its provenance first')

const categories = {
  tower: ['tower'],
  dungeon: ['shrine'],
  village: ['village'],
  hatago: ['stable'],
  structure: ['lab', 'location'],
  other: ['location'],
  shop: ['shop'],
  hiddenKorok: ['korok'],
  pictureMemory: ['memory'],
  voiceBotwZelda: ['voice'],
  hinox: ['hinox'],
  stoneTalus: ['talus'],
  molduga: ['molduga'],
  lynel: ['lynel'],
  mainChallenge: ['main-quest'],
  shrineChallenge: ['shrine-quest'],
  miniChallenge: ['quest'],
}
const meanings = {
  Location: 'visited',
  HiddenKorok: 'collected',
  PictureMemory: 'collected',
  Challenge: 'quest-completed',
  EnemyDefeated: 'defeated',
  EnemyDefeatedStrong: 'enemy-type-defeated',
  VoiceMemory: 'heard',
}
const byId = new Map(catalog.map(point => [point.id, point]))
const proofs = new Map(evidence.map(proof => [proof.uid, proof]))
const reviewedSites = new Map(siteEvidence.sites.map(site => [site.uid, site]))
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

function reviewedSiteMatch(place) {
  const site = reviewedSites.get(place.uid)
  if (!site)
    return
  const point = byId.get(site.pointId)
  const reward = site.nodes.find(node => node.hash === site.rewardActor)
  const rewards = site.nodes.filter(node => /^Npc_HiddenKorok(?:Fly|Ground)$/.test(node.actor))
  if (place.flag !== 'HiddenKorok' || place.bit !== site.bit || JSON.stringify(place.at) !== JSON.stringify(site.officialAt))
    throw new Error(`Reviewed official marker changed: ${place.uid}`)
  if (!point || point.category !== 'korok' || !point.key.endsWith(`_${site.rewardActor}`) || rewards.length !== 1 || !reward)
    throw new Error(`Reviewed puzzle reward changed: ${place.uid}`)
  if (distance(point.at, [reward.at[0], reward.at[2]]) > 0.15 || Math.hypot(...place.at.map((n, i) => n - reward.at[i])) > 25)
    throw new Error(`Reviewed puzzle coordinates changed: ${place.uid}`)
  const reached = new Set([site.rewardActor])
  const queue = [site.rewardActor]
  while (queue.length) {
    const current = queue.pop()
    for (const edge of site.links) {
      const next = edge.from === current ? edge.to : edge.to === current ? edge.from : undefined
      if (next !== undefined && !reached.has(next)) {
        reached.add(next)
        queue.push(next)
      }
    }
  }
  if (site.nodes.some(node => !reached.has(node.hash) || !siteEvidence.sources[node.cell]))
    throw new Error(`Disconnected reviewed puzzle: ${place.uid}`)
  return { pointIds: [point.id], method: 'reviewed-puzzle-site' }
}

function actorMatch(place) {
  const proof = proofs.get(place.uid)
  if (!proof)
    return
  const point = byId.get(proof.pointId)
  if (!point || point.category !== 'korok' || Math.hypot(...place.at.map((n, i) => n - proof.nodes[0].at[i])) > 0.15)
    throw new Error(`Invalid actor evidence anchor: ${place.uid}`)
  if (!point.key.endsWith(`_${proof.nodes.at(-1).hash}`))
    throw new Error(`Actor evidence has the wrong save actor: ${place.uid}`)
  for (let i = 1; i < proof.nodes.length; i++) {
    const a = proof.nodes[i - 1].hash
    const b = proof.nodes[i].hash
    if (!proof.links.some(link => (link.from === a && link.to === b) || (link.from === b && link.to === a)))
      throw new Error(`Broken actor evidence chain: ${place.uid}`)
  }
  return { pointIds: [point.id], method: 'actor-link' }
}

function match(place) {
  const allowed = categories[place.kind]
  if (!allowed)
    return { reason: 'unsupported-kind' }
  const candidates = catalog.filter(point => allowed.includes(point.category))
  const reviewed = reviewedSiteMatch(place)
  if (reviewed)
    return reviewed
  const actor = actorMatch(place)
  if (actor)
    return actor
  if (place.kind === 'dungeon') {
    const id = `shrine:${place.label.replace(/^U_/, '')}`
    return byId.has(id) ? { pointIds: [id], method: 'identifier' } : { reason: 'missing-identifier' }
  }
  if (place.flag === 'Challenge') {
    const exact = candidates.filter(point => point.name === labels[place.label])
    return exact.length === 1 ? { pointIds: [exact[0].id], method: 'localized-identifier' } : { reason: 'ambiguous-identifier' }
  }
  if (place.flag === 'Location' && place.kind !== 'shop') {
    // Generic labels, such as all four Great Fairy Fountains, are not unique IDs.
    const sameLabelBits = new Set(places.filter(other => other.flag === place.flag && other.label === place.label).map(other => other.bit))
    if (sameLabelBits.size === 1) {
      const key = place.kind === 'tower' ? place.label.replace(/^U_Tower/, 'Location_MapTower') : place.label.replace(/^U_/, 'Location_')
      const exact = candidates.filter(point => point.key === key)
      if (exact.length)
        return { pointIds: exact.map(point => point.id).sort(), method: 'identifier' }
    }
  }
  const at = [place.at[0], place.at[2]]
  const ranked = candidates.filter(point => point.at).map(point => ({
    point,
    distance: Math.min(...[point.at, ...point.korokPath?.points ?? []].map(position => distance(at, position))),
  })).sort((a, b) => a.distance - b.distance || a.point.id.localeCompare(b.point.id))
  const first = ranked[0]
  if (!first)
    return { reason: 'no-candidate' }
  const next = ranked[1]?.distance ?? Infinity
  const precise = first.distance <= 0.1 && next > 0.2
  const separated = first.distance <= 5 && next > Math.max(5, first.distance * 4)
  if (!precise && !separated)
    return { reason: first.distance > 5 ? 'coordinate-mismatch' : 'ambiguous-coordinates' }
  return {
    pointIds: [first.point.id],
    method: first.point.korokPath && distance(at, first.point.at) > first.distance + 0.1 ? 'puzzle-path' : 'coordinates',
    distance: Number(first.distance.toFixed(4)),
  }
}

const rows = places.map((place) => {
  const meaning = meanings[place.flag]
  const matched = match(place)
  return {
    uid: place.uid,
    flag: place.flag,
    bit: place.bit,
    kind: place.kind,
    meaning,
    ...(place.visibleBit === undefined ? {} : { visibleBit: place.visibleBit }),
    completionCompatible: meaning !== 'quest-completed' && meaning !== 'enemy-type-defeated' && place.kind !== 'dungeon',
    ...matched,
  }
})
for (const site of siteEvidence.sites) {
  const excluded = site.excludedNeighbor
  if (!excluded)
    continue
  const neighbor = rows.find(row => row.uid === excluded.uid)
  if (!neighbor || neighbor.bit !== excluded.bit || neighbor.method !== excluded.method || !neighbor.pointIds?.includes(excluded.pointId) || neighbor.bit === site.bit)
    throw new Error(`Reviewed neighboring puzzle changed: ${site.uid}`)
}

// Alternate markers may share a save bit, even when their positions differ.
// This is never used for global enemy-type flags.
for (const row of rows.filter(row => !row.pointIds && row.flag !== 'EnemyDefeatedStrong')) {
  const peers = rows.filter(peer => peer.flag === row.flag && peer.bit === row.bit && peer.pointIds)
  const targets = new Set(peers.map(peer => JSON.stringify(peer.pointIds)))
  if (targets.size === 1) {
    row.pointIds = peers[0].pointIds
    row.method = 'shared-save-bit'
    delete row.reason
  }
}
// Fail closed when geometric assignments disagree about a save bit or point.
const bindings = new Map()
for (const row of rows.filter(row => row.pointIds && row.flag !== 'EnemyDefeatedStrong')) {
  for (const id of row.pointIds) {
    const key = `${row.flag}:${row.bit}`
    if (!bindings.has(id))
      bindings.set(id, new Set())
    bindings.get(id).add(key)
  }
}
for (const row of rows) {
  if (row.flag !== 'EnemyDefeatedStrong' && row.pointIds?.some(id => bindings.get(id).size !== 1)) {
    delete row.pointIds
    delete row.method
    delete row.distance
    row.reason = 'conflicting-save-bits'
  }
}
const summary = {}
for (const row of rows) {
  const group = summary[row.kind] ??= { records: 0, mapped: 0, unresolved: [] }
  group.records++
  if (row.pointIds)
    group.mapped++
  else
    group.unresolved.push(row.uid)
}
for (const [kinds, expected] of [[['hiddenKorok'], 900], [['dungeon'], 120], [['hinox', 'stoneTalus', 'molduga'], 84]]) {
  const core = rows.filter(row => kinds.includes(row.kind))
  const ids = new Set(core.flatMap(row => row.pointIds ?? []))
  const bits = new Set(core.map(row => `${row.flag}:${row.bit}`))
  if (core.some(row => row.pointIds?.length !== 1) || ids.size !== expected || bits.size !== expected)
    throw new Error(`Incomplete or non-bijective core mapping: ${kinds.join(', ')}`)
}
const output = { schemaVersion: 1, game: 'botw', sources, rows }
await mkdir('public/zelda-notes', { recursive: true })
await writeFile('public/zelda-notes/botw.json', `${JSON.stringify(output, null, 2)}\n`)
await writeFile('scripts/zelda-notes/coverage.json', `${JSON.stringify(summary, null, 2)}\n`)
console.log(JSON.stringify(summary))
