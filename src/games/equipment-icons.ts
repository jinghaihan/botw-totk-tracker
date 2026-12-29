import type { EquipmentSourceKind } from '@/domain/equipment'
import type { CatalogPoint, GameId } from '@/domain/game'
import { categoryIcon, pointIcon } from './category-icons'

const enemyCategories = [
  { pattern: /^Enemy_Lynel(?:_|$)/, category: 'lynel' },
  { pattern: /^Enemy_Giant(?:_|$)/, category: 'hinox' },
  { pattern: /^Enemy_Golem(?:_|$)/, category: 'talus' },
  { pattern: /^Enemy_Sandworm(?:R|_.*)?$/, category: 'molduga' },
] as const

export function equipmentEnemyCategory(actor?: string) {
  return actor ? enemyCategories.find(({ pattern }) => pattern.test(actor))?.category : undefined
}

export const equipmentSourceIconClasses = [
  categoryIcon('botw', 'shop'),
  categoryIcon('botw', 'chest'),
  'i-hyrule:ex-chest',
  'i-hyrule:collaboration-chest',
  'i-hyrule:skull-chest',
  ...enemyCategories.map(({ category }) => categoryIcon('botw', category)),
  'i-lucide:swords',
  'i-lucide:map-pin',
]

export function equipmentSourceIcon(kind: EquipmentSourceKind, point?: Pick<CatalogPoint, 'id' | 'category' | 'rule' | 'values' | 'key' | 'legendaryChest'>, game: GameId = 'botw') {
  if (point && (kind === 'reward' || kind === 'bargainer'))
    return pointIcon(game, point)
  if (kind === 'shop')
    return categoryIcon(game, 'shop')
  if (kind === 'chest' || kind === 'interior')
    return point ? pointIcon(game, point) : categoryIcon(game, 'chest')
  if (kind === 'enemy')
    return point && point.category !== 'location' ? pointIcon(game, point) : 'i-lucide:swords'
  return 'i-lucide:map-pin'
}
