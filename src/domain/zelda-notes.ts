import type { GameId, GameMode, PointStatus } from './game'
import { z } from 'zod'

export const zeldaNotesFlagSizes = {
  pictureMemory: 4,
  location: 44,
  hiddenKorok: 116,
  enemyLive: 16,
  enemyDefeated: 12,
  enemyDefeatedStrong: 4,
  challenge: 20,
  eventFlag: 4,
  searchableFlag: 16,
  voiceMemory: 16,
} as const

// Only the prefix containing published marker bits crosses the TOTK bridge.
// The official page may include alignment bytes after the last known bit.
export const totkFlagSizes = {
  location: 199,
  hiddenKorok: 100,
  korokCarry: 13,
  enemyDefeated: 33,
  cavemaster: 19,
  signboard: 11,
  treasureBox: 7,
  blueprint: 6,
  challenge: 32,
  voiceMemory: 30,
} as const
export const flagSizesByGame = { botw: zeldaNotesFlagSizes, totk: totkFlagSizes }
export type ZeldaNotesFlag = keyof typeof zeldaNotesFlagSizes | keyof typeof totkFlagSizes
const bytes = z.preprocess(value => value instanceof Uint8Array ? Array.from(value) : value, z.array(z.number().int().min(0).max(255)).max(1024))
const flagsFor = (sizes: Record<string, number>) => z.object(Object.fromEntries(Object.keys(sizes).map(key => [key, bytes.optional()]))).strict()
const common = z.object({
  schemaVersion: z.literal(1),
  mode: z.enum(['normal', 'master', 'unknown']).default('unknown'),
  updatedAt: z.iso.datetime().optional(),
}).strict()
const snapshotSchema = z.discriminatedUnion('game', [
  common.extend({ game: z.literal('botw'), flags: flagsFor(zeldaNotesFlagSizes) }),
  common.extend({ game: z.literal('totk'), mode: z.enum(['normal', 'unknown']).default('normal'), flags: flagsFor(totkFlagSizes).extend({
    location: bytes,
    hiddenKorok: bytes,
    korokCarry: bytes,
    enemyDefeated: bytes,
  }) }),
])

export interface ZeldaNotesSnapshot {
  schemaVersion: 1
  game: GameId
  mode: GameMode
  updatedAt?: string
  flags: Partial<Record<ZeldaNotesFlag, number[]>>
}

export function parseZeldaNotesSnapshot(input: unknown): ZeldaNotesSnapshot {
  return snapshotSchema.parse(input) as ZeldaNotesSnapshot
}

export type ZeldaNotesMeaning = 'visited' | 'collected' | 'quest-completed' | 'defeated' | 'enemy-type-defeated' | 'heard'
export type ZeldaNotesSaveFlag = keyof typeof flagNames

export interface ZeldaNotesMappingRow {
  uid: number
  flag: ZeldaNotesSaveFlag
  bit: number
  kind: string
  meaning: ZeldaNotesMeaning
  visibleBit?: number
  pointIds?: string[]
  method?: string
  distance?: number
  reason?: string
  completionCompatible: boolean
}

export interface ZeldaNotesMapping {
  schemaVersion: 1
  game: GameId
  rows: ZeldaNotesMappingRow[]
}

export const flagNames = {
  PictureMemory: 'pictureMemory',
  Location: 'location',
  HiddenKorok: 'hiddenKorok',
  Challenge: 'challenge',
  EnemyDefeated: 'enemyDefeated',
  EnemyDefeatedStrong: 'enemyDefeatedStrong',
  VoiceMemory: 'voiceMemory',
  KorokCarry: 'korokCarry',
  Cavemaster: 'cavemaster',
  Signboard: 'signboard',
  TreasureBox: 'treasureBox',
  Blueprint: 'blueprint',
} as const satisfies Record<string, ZeldaNotesFlag>

export interface ZeldaNotesObservation {
  uid: number
  pointId: string
  meaning: ZeldaNotesMeaning
  value: boolean | undefined
  visible: boolean | undefined
}

export interface ZeldaNotesIssue {
  uid?: number
  pointId?: string
  flag?: ZeldaNotesFlag
  reason: string
}

export interface ZeldaNotesMappedProgress {
  game: GameId
  mode: GameMode
  updatedAt?: string
  completion: Record<string, PointStatus>
  observations: ZeldaNotesObservation[]
  issues: ZeldaNotesIssue[]
}

/** Resolve transport-independent data without creating profiles or modifying marks. */
export function mapZeldaNotesProgress(input: unknown, mapping: ZeldaNotesMapping, catalog: { id: string, mode?: 'normal' | 'master' }[]): ZeldaNotesMappedProgress {
  const snapshot = parseZeldaNotesSnapshot(input)
  if (snapshot.game !== mapping.game || mapping.schemaVersion !== 1)
    throw new Error('Incompatible Zelda Notes mapping')
  const issues: ZeldaNotesIssue[] = []
  const invalid = new Set<ZeldaNotesFlag>()
  for (const [key, size] of Object.entries(flagSizesByGame[snapshot.game])) {
    const flag = key as ZeldaNotesFlag
    if (snapshot.flags[flag] && snapshot.flags[flag]!.length !== size) {
      invalid.add(flag)
      issues.push({ flag, reason: 'unexpected-flag-length' })
    }
  }
  function bit(flag: ZeldaNotesFlag, index: number): boolean | undefined {
    const data = snapshot.flags[flag]
    if (!data || invalid.has(flag) || !Number.isInteger(index) || index < 0 || index >= data.length * 8)
      return undefined
    return (data[index >> 3] & (1 << (index & 7))) !== 0
  }
  const points = new Map(catalog.map(point => [point.id, point]))
  const observations: ZeldaNotesObservation[] = []
  const completion: Record<string, PointStatus> = Object.create(null)
  const conflicts = new Set<string>()
  for (const row of mapping.rows) {
    if (!row.pointIds?.length) {
      issues.push({ uid: row.uid, reason: row.reason ?? 'unmapped' })
      continue
    }
    const value = bit(flagNames[row.flag], row.bit)
    for (const id of row.pointIds) {
      const point = points.get(id)
      if (!point || (point.mode && point.mode !== snapshot.mode)) {
        issues.push({ uid: row.uid, pointId: id, reason: point ? 'mode-mismatch' : 'missing-catalog-point' })
        continue
      }
      observations.push({ uid: row.uid, pointId: id, meaning: row.meaning, value, visible: row.visibleBit === undefined ? true : bit('searchableFlag', row.visibleBit) })
      if (value === undefined) {
        issues.push({ uid: row.uid, pointId: id, reason: 'missing-progress' })
        continue
      }
      // Visibility only selects a marker variant; it never changes collection status.
      // A completed quest proves acceptance; an incomplete quest says nothing
      // about acceptance and must not clear the user's shared task checkbox.
      const acceptedQuest = row.flag === 'Challenge' && row.meaning === 'quest-completed' && value
      if ((!row.completionCompatible && !acceptedQuest) || (row.flag === 'Challenge' && !acceptedQuest) || row.flag === 'EnemyDefeatedStrong' || (row.flag === 'Location' && ['dungeon', 'shrine'].includes(row.kind)))
        continue
      const status = value ? 'complete' : 'incomplete'
      if (completion[id] !== undefined && completion[id] !== status) {
        conflicts.add(id)
        issues.push({ uid: row.uid, pointId: id, reason: 'conflicting-progress' })
      }
      completion[id] = status
    }
  }
  for (const id of conflicts)
    delete completion[id]
  return { game: snapshot.game, mode: snapshot.mode, updatedAt: snapshot.updatedAt, completion, observations, issues }
}
