import type { CatalogPoint, ChestType, GameId } from '@/domain/game'

export function isExChest(game: GameId, point: Pick<CatalogPoint, 'category' | 'key'>) {
  // The DLC uses these EX chest actors, including the Travel Medallion's long chest.
  // https://objmap-legacy.zeldamods.org/
  return game === 'botw' && point.category === 'chest' && typeof point.key === 'string'
    && /^MainField_TBox_Field_Iron_NoReaction_Aoc_(?:long_)?\d+$/.test(point.key)
}

export function isCollaborationChest(game: GameId, point: Pick<CatalogPoint, 'category' | 'key'>) {
  return game === 'botw' && point.category === 'chest' && typeof point.key === 'string'
    && /^MainField_TBox_Field_Iron_NoReaction_Collabo_\d+$/.test(point.key)
}

export function isSkullChest(game: GameId, point: Pick<CatalogPoint, 'category' | 'key'>) {
  return game === 'botw' && point.category === 'chest' && typeof point.key === 'string'
    && /^MainField_TBox_Field_Enemy_\d+$/.test(point.key)
}

export function chestType(game: GameId, point: Pick<CatalogPoint, 'category' | 'key'>): ChestType {
  return isSkullChest(game, point) ? 'skull' : isExChest(game, point) ? 'ex' : isCollaborationChest(game, point) ? 'collaboration' : 'ordinary'
}

export function matchesChestTypes(game: GameId, point: Pick<CatalogPoint, 'category' | 'key'>, types?: readonly ChestType[]) {
  return game !== 'botw' || point.category !== 'chest' || !types || types.includes(chestType(game, point))
}
