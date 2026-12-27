import type { CatalogPoint, ChestType, GameId } from '../domain/game'
import explorationIcons from '../assets/icons/hyrule.json'
import { chestType } from './chests'

type ExplorationIcon = keyof typeof explorationIcons.icons

export const chestTypeIcons = {
  ordinary: 'chest',
  skull: 'skull-chest',
  ex: 'ex-chest',
  amiibo: 'ex-chest',
  collaboration: 'collaboration-chest',
} satisfies Record<ChestType, ExplorationIcon>

const categoryIcons: Partial<Record<string, ExplorationIcon>> = {
  'lightroot': 'lightroot',
  'cave': 'cave',
  'well': 'well',
  'chasm': 'chasm',
  'village': 'village',
  'location': 'location',
  'stable': 'stable',
  'lab': 'lab',
  'shop': 'shop',
  'fairy': 'fairy',
  'bargainer': 'bargainer',
  'dispenser': 'dispenser',
  'blossom': 'blossom',
  'hinox': 'hinox',
  'talus': 'talus',
  'molduga': 'molduga',
  'lynel': 'lynel',
  'guardian-stalker': 'guardian-stalker',
  'guardian-skywatcher': 'guardian-skywatcher',
  'guardian-turret': 'guardian-turret',
  'guardian-decayed': 'guardian-decayed',
  'frox': 'frox',
  'flux': 'flux',
  'gleeok': 'gleeok',
  'gloom': 'gloom',
  'bubbul': 'bubbul',
  'rematch': 'rematch',
  'korok': 'korok',
  'chest': 'chest',
  'memory': 'memory',
  'tear': 'tear',
  'sage-will': 'sage-will',
  'old-map': 'old-map',
  'schema': 'schema-stone',
  'yiga': 'yiga-schematic',
  'tablet': 'stone-tablet',
  'addison': 'sign',
  'voice': 'voice-memory',
  'main-quest': 'main-quest',
  'adventure': 'adventure',
  'quest': 'side-quest',
  'shrine-quest': 'shrine-quest',
  'dlc-quest': 'dlc-quest',
  'minigame': 'minigame',
  'armor': 'armor',
}

const pointIcons: Partial<Record<string, ExplorationIcon>> = {
  'temple:Water_Relic': 'divine-elephant',
  'temple:Wind_Relic': 'divine-bird',
  'temple:Fire_Relic': 'divine-lizard',
  'temple:Electric_Relic': 'divine-camel',
  'temple:SageOfWind': 'wind-temple',
  'temple:SageOfZora': 'water-temple',
  'temple:SageOfFire': 'fire-temple',
  'temple:SageOfGerudo': 'lightning-temple',
  'temple:SageOfSoul': 'spirit-temple',
}

export { explorationIcons }

export const categoryIconClasses = Object.keys(explorationIcons.icons).map(name => `i-hyrule:${name}`)

function categoryIconName(game: GameId, category: string): ExplorationIcon {
  if (category === 'shrine')
    return game === 'botw' ? 'sheikah-shrine' : 'zonai-shrine'
  if (category === 'tower')
    return game === 'botw' ? 'sheikah-tower' : 'skyview-tower'
  if (category === 'temple')
    return game === 'botw' ? 'divine-beast' : 'temple'
  if (game === 'botw' && category === 'korok')
    return 'sheikah-korok'
  if (game === 'botw' && category === 'quest')
    return 'sheikah-side-quest'
  if (game === 'botw' && category === 'shrine-quest')
    return 'sheikah-shrine-quest'
  const name = Object.hasOwn(categoryIcons, category) ? categoryIcons[category] : undefined
  return name ?? 'location'
}

export function categoryIcon(game: GameId, category: string) {
  return `i-hyrule:${categoryIconName(game, category)}`
}

export function pointIconName(game: GameId, point: Pick<CatalogPoint, 'id' | 'category' | 'rule' | 'values' | 'key' | 'legendaryChest'>): ExplorationIcon {
  if (point.category === 'chest')
    return chestTypeIcons[chestType(game, point)]
  if (game === 'totk' && point.category === 'korok' && point.rule === 'enum' && point.values?.includes('Clear'))
    return 'korok-carry'
  const icon = Object.hasOwn(pointIcons, point.id) ? pointIcons[point.id] : undefined
  return icon ?? categoryIconName(game, point.category)
}

export function pointIcon(game: GameId, point: Pick<CatalogPoint, 'id' | 'category' | 'rule' | 'values' | 'key' | 'legendaryChest'>) {
  return `i-hyrule:${pointIconName(game, point)}`
}
