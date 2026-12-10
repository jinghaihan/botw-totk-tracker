import type { ZeldaNotesMapping } from '@/domain/zelda-notes'
import { z } from 'zod'
import { readJsonResource } from './data-resource'

const row = z.object({
  uid: z.number().int().positive(),
  flag: z.enum(['PictureMemory', 'Location', 'HiddenKorok', 'Challenge', 'EnemyDefeated', 'EnemyDefeatedStrong', 'VoiceMemory']),
  bit: z.number().int().nonnegative(),
  kind: z.string(),
  meaning: z.enum(['visited', 'collected', 'quest-completed', 'defeated', 'enemy-type-defeated', 'heard']),
  visibleBit: z.number().int().nonnegative().optional(),
  pointIds: z.array(z.string()).min(1).optional(),
  method: z.string().optional(),
  distance: z.number().nonnegative().optional(),
  reason: z.string().optional(),
  completionCompatible: z.boolean(),
})
const mapping = z.object({ schemaVersion: z.literal(1), game: z.literal('botw'), rows: z.array(row) })
let request: Promise<ZeldaNotesMapping> | undefined

export function loadZeldaNotesMapping() {
  request ??= readJsonResource('zelda-notes/botw.json', 'error.catalog-load').then(data => mapping.parse(data)).catch((error) => {
    request = undefined
    throw error
  })
  return request
}
