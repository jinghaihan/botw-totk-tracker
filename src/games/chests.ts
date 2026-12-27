import type { CatalogPoint, ChestType, GameId } from '@/domain/game'

type ChestPoint = Pick<CatalogPoint, 'category' | 'key' | 'legendaryChest'>

export function isExChest(game: GameId, point: ChestPoint) {
  // The DLC uses these EX chest actors, including the Travel Medallion's long chest.
  // https://objmap-legacy.zeldamods.org/
  return game === 'botw' && point.category === 'chest' && typeof point.key === 'string'
    && /^MainField_TBox_Field_Iron_NoReaction_Aoc_(?:long_)?\d+$/.test(point.key)
}

export function isCollaborationChest(game: GameId, point: ChestPoint) {
  return game === 'botw' && point.category === 'chest' && typeof point.key === 'string'
    && /^MainField_TBox_Field_Iron_NoReaction_Collabo_\d+$/.test(point.key)
}

export function isSkullChest(game: GameId, point: ChestPoint) {
  return game === 'botw' && point.category === 'chest' && typeof point.key === 'string'
    && /^MainField_TBox_Field_Enemy_\d+$/.test(point.key)
}

export function chestType(game: GameId, point: ChestPoint): ChestType {
  if (game === 'totk')
    return point.category === 'chest' && point.legendaryChest ? 'amiibo' : 'ordinary'
  return isSkullChest(game, point) ? 'skull' : isExChest(game, point) ? 'ex' : isCollaborationChest(game, point) ? 'collaboration' : 'ordinary'
}

export function matchesChestTypes(game: GameId, point: ChestPoint, types?: readonly ChestType[]) {
  return point.category !== 'chest' || !types || types.includes(chestType(game, point))
}
