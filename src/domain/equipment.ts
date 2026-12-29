import type { GameMode, MapLayer } from './game'
import type { MaterialIcon } from './material'
import type { AppLocale } from '@/modules/i18n'

export type EquipmentKind = 'weapon' | 'bow' | 'shield' | 'armor'
export type EquipmentSourceKind = 'ground' | 'chest' | 'enemy' | 'shop' | 'interior' | 'ghost' | 'bargainer' | 'reward'
export type EquipmentModifier = 'none' | 'blue' | 'yellow' | 'scaling' | 'unknown'
export type EquipmentBonusTier = 'blue' | 'yellow'
export type EquipmentModifierOutcome = 'none' | EquipmentBonusTier
type Names = Record<AppLocale, string>
export interface EquipmentDefinition {
  id: string
  kind: EquipmentKind
  subtype: string
  names: Names
  descriptions: Names
  icon: MaterialIcon
  locations: string[]
  amiiboSources?: string[]
  requiresBreak?: boolean
  variant?: 'decayed' | 'pristine'
  attack?: number | string
  durability?: number
  guard?: number
  arrows?: number
  defense?: number
  upgrades?: { stars: number, defense: number, materials: { id: string, names: Names, count: number }[] }[]
  bonuses?: Record<'blue' | 'yellow', Record<'attack' | 'durability' | 'guard', [number, number]>>
}
export interface EquipmentLocation {
  id: string
  at: [number, number]
  kind: EquipmentSourceKind
  actor?: string
  actorNames?: Names
  place: string
  baseItem: string
  items: string[]
  scaling: boolean
  modifier: EquipmentModifier
  randomBlue?: boolean
  bonusTiers?: Record<string, EquipmentBonusTier[]>
  modifierOutcomes?: Record<string, EquipmentModifierOutcome[]>
  revival?: boolean
  stock?: number
  mode?: 'master'
  parent?: string
  parentNames?: Names
  map: string
  hash: number | string
  layer?: MapLayer
  legendaryChest?: boolean
  category?: string
  guide?: string
}
export interface EquipmentDataset {
  version: number
  items: EquipmentDefinition[]
  locations: EquipmentLocation[]
  places: { id: string, names: Names }[]
}
export interface EquipmentPointDetails {
  item: EquipmentDefinition
  location: EquipmentLocation
  baseName: string
}

export function searchEquipment(items: EquipmentDefinition[], query: string, kind?: EquipmentKind) {
  const normalized = query.normalize('NFKC').trim().toLocaleLowerCase()
  return items.filter(item => (!kind || item.kind === kind) && (!normalized || Object.values(item.names).some(name => name.normalize('NFKC').toLocaleLowerCase().includes(normalized))))
}

export function equipmentLocations(data: EquipmentDataset, item: EquipmentDefinition, mode: GameMode) {
  const ids = new Set(item.locations)
  return data.locations.filter(location => ids.has(location.id) && (!location.mode || mode === location.mode))
}

export function equipmentBonusTiers({ item, location }: EquipmentPointDetails): EquipmentBonusTier[] {
  if (location.modifier === 'none' || location.modifier === 'unknown')
    return []
  return location.bonusTiers?.[item.id] ?? (location.scaling ? [] : location.modifier === 'yellow' ? ['yellow'] : ['blue'])
}

export function equipmentModifierKey(details: EquipmentPointDetails) {
  const { location } = details
  if (location.modifier === 'none' || location.modifier === 'unknown')
    return `modifier-${location.modifier}` as const
  const outcomes = location.modifierOutcomes?.[details.item.id]
    ?? (location.scaling ? [] : [...(location.randomBlue ? ['none'] : []), ...equipmentBonusTiers(details)])
  if (outcomes.includes('yellow'))
    return 'modifier-yellow'
  if (outcomes.includes('blue'))
    return 'modifier-blue'
  return outcomes.includes('none') ? 'modifier-none' : 'modifier-unknown'
}
