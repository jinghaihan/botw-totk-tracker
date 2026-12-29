import type { EquipmentDataset, EquipmentDefinition } from '@/domain/equipment'
import type { ProgressRow } from '@/domain/exploration'
import type { GameId, GameMode } from '@/domain/game'
import type { AppLocale } from '@/modules/i18n'
import { equipmentLocations } from '@/domain/equipment'
import { AppError } from '@/domain/errors'
import { dataUrl, readJsonResource } from './data-resource'
import { equipmentEnemyCategory } from './equipment-icons'

export { equipmentSourceIcon } from './equipment-icons'

const pending: Partial<Record<GameId, Promise<EquipmentDataset>>> = {}
export function loadEquipment(game: GameId = 'botw') {
  pending[game] ??= readJsonResource(`equipment/${game}.json`, 'error.equipment-load').then((raw) => {
    const data = raw as EquipmentDataset
    if (!data || data.version !== 1 || !Array.isArray(data.items) || !Array.isArray(data.locations) || !Array.isArray(data.places))
      throw new AppError('error.equipment-load')
    return data
  }).catch((error) => {
    delete pending[game]
    throw error
  })
  return pending[game]
}

export function equipmentIconStyle(icon: EquipmentDefinition['icon'], size = 40) {
  return {
    width: `${size}px`,
    height: `${size}px`,
    backgroundImage: `url(${dataUrl(`equipment/icons/${icon.sheet}.png`)})`,
    backgroundSize: `${icon.columns * size}px ${icon.rows * size}px`,
    backgroundPosition: `${-(icon.index % icon.columns) * size}px ${-Math.floor(icon.index / icon.columns) * size}px`,
  }
}

export function equipmentRows(data: EquipmentDataset, item: EquipmentDefinition, mode: GameMode, locale: AppLocale): ProgressRow[] {
  const places = new Map(data.places.map(place => [place.id, place.names[locale]]))
  const items = new Map(data.items.map(item => [item.id, item]))
  return equipmentLocations(data, item, mode).map(location => ({
    status: 'incomplete',
    point: {
      id: `equipment:${item.id}:${location.id}`,
      category: location.category ?? (location.kind === 'chest' || location.kind === 'interior' ? 'chest' : location.kind === 'shop' ? 'shop' : location.kind === 'enemy' ? equipmentEnemyCategory(location.actor) ?? 'location' : 'location'),
      guide: location.guide,
      legendaryChest: location.legendaryChest,
      key: location.actor ? `${location.map}_${location.actor}` : undefined,
      name: item.names[locale],
      at: location.at,
      layer: location.layer ?? 'surface',
      regionLabel: location.parentNames?.[locale] ?? places.get(location.place),
      equipmentSource: { item, location, baseName: items.get(location.baseItem)?.names[locale] ?? '' },
    },
  }))
}
