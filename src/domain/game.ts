import type { EquipmentPointDetails } from './equipment'
import type { MaterialPointDetails } from './material'

export const botwChestTypes = ['ordinary', 'skull', 'ex', 'collaboration'] as const
// Keep the original TOTK filter key for saved views and exported backups.
export const chestTypes = [...botwChestTypes, 'amiibo'] as const
export type ChestType = typeof chestTypes[number]

export type GameId = 'botw' | 'totk'
export type GameMode = 'normal' | 'master' | 'unknown'
export type PointStatus = 'complete' | 'incomplete'
export type MapLayer = 'surface' | 'sky' | 'depths'

export interface GameSnapshot {
  game: GameId
  filename: string
  fingerprint: string
  importedAt: string
  size: number
  progress: { id: string, label: string, done: number, total: number }[]
  milestones: { label: string, complete: boolean }[]
  scalars: Record<string, number>
  guids: string[]
}

export interface CatalogPoint {
  id: string
  alternateIds?: string[]
  alternateKeys?: string[]
  mode?: 'normal' | 'master'
  category: string
  name: string
  aliases?: string[]
  layer?: MapLayer
  at?: [number, number]
  korokPath?: { kind: 'race' | 'flowers' | 'landing' | 'carry' | 'boulder' | 'snowball' | 'ironball', points: [number, number][], otherStarts?: [number, number][] }
  key?: string | number
  values?: string[]
  detail?: string
  guide?: string
  region?: string
  regionLabel?: string
  equipment?: { weaponType: 'sword-shield' | 'two-handed' | 'spear', arrow: string }
  equipmentLabel?: { weapon: string, arrow: string }
  material?: MaterialPointDetails
  equipmentSource?: EquipmentPointDetails
  legendaryChest?: boolean
  interior?: boolean
  parentId?: string
  rule?: 'positive' | 'boolean' | 'guid' | 'enum' | 'manual'
}

export function isRollingPuzzle(path: CatalogPoint['korokPath']) {
  return path?.kind === 'boulder' || path?.kind === 'snowball' || path?.kind === 'ironball'
}

export interface PointAnnotation {
  profileId: string
  pointId: string
  status?: PointStatus
  discovered?: boolean
  completedAt?: string
  updatedAt: string
}

export const progressLabels: Record<string, string> = {
  koroks: '克洛格',
  KOROKS_HIDDEN: '克洛格 · 普通谜题',
  KOROKS_CARRY: '克洛格 · 运送朋友',
  compendium: '海拉鲁图鉴',
  TREASURE_MAPS_FOUND: '残旧的地图',
}

export const masterCycleName = '大师摩托Zero'

const duplicateTotkLocationFlags = [3937767332, 2777140739]

export function collectionSnapshot(snapshot: GameSnapshot): GameSnapshot {
  const { game, filename, fingerprint, importedAt, size, progress, milestones, scalars, guids } = snapshot
  const normalizedProgress = game === 'totk'
    ? progress.map((record) => {
        if (record.id !== 'LOCATIONS_VISITED' || record.total !== 362)
          return record
        const duplicateCompletions = duplicateTotkLocationFlags.filter(key => scalars[key] === 1).length
        return {
          ...record,
          done: Math.max(0, record.done - duplicateCompletions),
          total: record.total - duplicateTotkLocationFlags.length,
        }
      })
    : progress
  return { game, filename, fingerprint, importedAt, size, progress: normalizedProgress, milestones, scalars, guids }
}
