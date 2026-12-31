import type { GameId } from './game'
import type { ZeldaNotesFlag, ZeldaNotesSnapshot } from './zelda-notes'
import { flagSizesByGame, parseZeldaNotesSnapshot } from './zelda-notes'

const limit = 8 * 1024 * 1024
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

/** Decode data rows only. Never evaluate scripts from the authenticated page. */
export function readZeldaNotesPage(html: string, game: GameId = 'botw'): ZeldaNotesSnapshot {
  if (html.length > limit)
    throw new Error('invalid-progress')
  const chunks: Uint8Array[] = []
  let length = 0
  for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const source = match[1].trim()
    const push = /^self\.__next_f\.push\(([\s\S]*)\);?$/.exec(source)
    if (!push)
      continue
    let row: unknown
    try {
      row = JSON.parse(push[1])
    }
    catch { throw new Error('invalid-progress') }
    if (!Array.isArray(row) || typeof row[1] !== 'string' || ![1, 3].includes(row[0]))
      continue
    const bytes = row[0] === 1 ? encoder.encode(row[1]) : Uint8Array.from(atob(row[1]), c => c.charCodeAt(0))
    length += bytes.length
    if (length > limit)
      throw new Error('invalid-progress')
    chunks.push(bytes)
  }
  const flight = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    flight.set(chunk, offset)
    offset += chunk.length
  }
  const records = new Map<string, unknown>()
  const binary = new Map<string, Uint8Array>()
  offset = 0
  while (offset < flight.length) {
    // Binary records are length-prefixed; their bytes can include newlines/colons.
    const colon = flight.indexOf(58, offset)
    if (colon < 0 || colon - offset > 12)
      throw new Error('invalid-progress')
    const id = decoder.decode(flight.subarray(offset, colon))
    if (!/^[\da-f]*$/i.test(id))
      throw new Error('invalid-progress')
    offset = colon + 1
    const tag = String.fromCharCode(flight[offset])
    if ('TAOoUSsLlGgMmV'.includes(tag)) {
      const comma = flight.indexOf(44, offset)
      const sizeHex = comma < 0 ? '' : decoder.decode(flight.subarray(offset + 1, comma))
      if (!/^[\da-f]+$/i.test(sizeHex))
        throw new Error('invalid-progress')
      const size = Number.parseInt(sizeHex, 16)
      offset = comma + 1
      if (offset + size > flight.length)
        throw new Error('invalid-progress')
      const data = flight.slice(offset, offset + size)
      if (tag === 'T')
        records.set(id, decoder.decode(data))
      else binary.set(id, data)
      offset += size
    }
    else {
      const end = flight.indexOf(10, offset)
      if (end < 0)
        throw new Error('invalid-progress')
      const text = decoder.decode(flight.subarray(offset, end))
      try {
        records.set(id, JSON.parse(text))
      }
      catch { /* Imports and debug records are not progress data. */ }
      offset = end + 1
    }
  }
  const found: Record<string, unknown>[] = []
  function visit(value: unknown, depth = 0) {
    if (depth > 80)
      throw new Error('invalid-progress')
    if (!value || typeof value !== 'object')
      return
    if (Array.isArray(value)) {
      for (const child of value) visit(child, depth + 1)
      return
    }
    const object = value as Record<string, unknown>
    if (object.completeFlagType && typeof object.completeFlagType === 'object' && !Array.isArray(object.completeFlagType))
      found.push(object.completeFlagType as Record<string, unknown>)
    for (const child of Object.values(object)) visit(child, depth + 1)
  }
  for (const value of records.values()) visit(value)
  if (found.length !== 1)
    throw new Error('notes-unavailable')
  const flags: ZeldaNotesSnapshot['flags'] = {}
  for (const [key, expected] of Object.entries(flagSizesByGame[game])) {
    const value = found[0][key]
    if (value === undefined)
      continue
    const data = typeof value === 'string' && /^\$[\da-f]+$/i.test(value) ? binary.get(value.slice(1)) : value
    if (!(data instanceof Uint8Array) && !Array.isArray(data))
      throw new Error('invalid-progress')
    if (game === 'botw' ? data.length !== expected : data.length < expected || data.length > 1024)
      throw new Error('invalid-progress')
    flags[key as ZeldaNotesFlag] = Array.from(data.slice(0, expected))
  }
  // An unauthenticated/changed page must never look like an empty playthrough.
  if (!flags.hiddenKorok || !flags.location || !flags.enemyDefeated || (game === 'totk' && !flags.korokCarry))
    throw new Error('invalid-progress')
  return parseZeldaNotesSnapshot({ schemaVersion: 1, game, flags })
}
