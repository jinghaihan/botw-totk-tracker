import type { GameId } from '@/domain/game'
import type { ZeldaNotesMapping } from '@/domain/zelda-notes'
import { z } from 'zod'
import { flagNames } from '@/domain/zelda-notes'
import { readJsonResource } from './data-resource'

const row = z.object({
  uid: z.number().int().positive(),
  flag: z.enum(Object.keys(flagNames) as (keyof typeof flagNames)[]),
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
const mapping = z.object({ schemaVersion: z.literal(1), game: z.enum(['botw', 'totk']), rows: z.array(row) })
const requests: Partial<Record<GameId, Promise<ZeldaNotesMapping>>> = {}

export function loadZeldaNotesMapping(game: GameId = 'botw') {
  requests[game] ??= readJsonResource(`zelda-notes/${game}.json`, 'error.catalog-load').then((data) => {
    const result = mapping.parse(data)
    if (result.game !== game)
      throw new Error('Incompatible Zelda Notes mapping')
    return result
  }).catch((error) => {
    delete requests[game]
    throw error
  })
  return requests[game]
}
