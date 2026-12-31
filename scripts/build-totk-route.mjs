import { readFile, writeFile } from 'node:fs/promises'

const evidence = JSON.parse(await readFile('scripts/totk-taksaru-evidence.json', 'utf8'))
const catalog = JSON.parse(await readFile('public/catalogs/totk.json', 'utf8'))
const byId = new Map(catalog.map(point => [point.id, point]))
const seen = new Set()
const fields = ['pointId', 'chapter', 'reference', 'korok', 'jumpBefore', 'at', 'layer', 'scope', 'note']
const items = evidence.matches.map((match) => {
  if (!byId.has(match.pointId) || seen.has(match.pointId))
    throw new Error(`Invalid or repeated route point ${match.pointId}`)
  if (!evidence.chapters.some(chapter => chapter.id === match.chapter))
    throw new Error(`Missing source chapter for ${match.pointId}`)
  seen.add(match.pointId)
  return Object.fromEntries(fields.filter(field => match[field] !== undefined).map(field => [field, match[field]]))
})
const result = {
  id: `totk-taksaru-${evidence.version}`,
  author: 'taksaru',
  version: evidence.version,
  updated: evidence.updated,
  source: evidence.source,
  complete: evidence.complete,
  chapters: evidence.chapters.map(({ id, slug }) => ({ id, slug })),
  items,
}
await writeFile('src/games/collection-route/totk.json', `${JSON.stringify(result, null, 2)}\n`)
