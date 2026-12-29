import type { ProgressRow } from '@/domain/exploration'
import type { GameId } from '@/domain/game'
import type { MaterialDataset, MaterialDefinition, MaterialIcon, MaterialLocation } from '@/domain/material'
import type { AppLocale } from '@/modules/i18n'
import { AppError } from '@/domain/errors'
import { dataUrl, readJsonResource } from './data-resource'

function parseMaterialDataset(raw: unknown): MaterialDataset {
  if (!raw || typeof raw !== 'object')
    throw new AppError('error.material-load')
  const data = raw as Partial<MaterialDataset>
  if (
    data.version !== 1
    || !Array.isArray(data.materials)
    || !Array.isArray(data.locations)
    || !Array.isArray(data.places)
    || !data.conditions
    || typeof data.conditions !== 'object'
    || Array.isArray(data.conditions)
  ) {
    throw new AppError('error.material-load')
  }
  return data as MaterialDataset
}

const pending: Partial<Record<GameId, Promise<MaterialDataset>>> = {}
const locationCache = new WeakMap<MaterialDataset, Map<string, MaterialLocation>>()

function locationsById(data: MaterialDataset) {
  let index = locationCache.get(data)
  if (!index) {
    index = new Map(data.locations.map(location => [location.id, location]))
    locationCache.set(data, index)
  }
  return index
}

export function loadMaterials(game: GameId = 'botw') {
  pending[game] ??= readJsonResource(`materials/${game}.json`, 'error.material-load').then(parseMaterialDataset).catch((error) => {
    delete pending[game]
    throw error
  })
  return pending[game]
}

export function materialIconStyle(icon: MaterialIcon, size = 40) {
  return {
    width: `${size}px`,
    height: `${size}px`,
    backgroundImage: `url(${dataUrl(`materials/icons/${icon.sheet}.png`)})`,
    backgroundSize: `${icon.columns * size}px ${icon.rows * size}px`,
    backgroundPosition: `${-(icon.index % icon.columns) * size}px ${-Math.floor(icon.index / icon.columns) * size}px`,
  }
}

export function materialRows(data: MaterialDataset, material: MaterialDefinition, locale: AppLocale): ProgressRow[] {
  const byId = locationsById(data)
  const places = new Map(data.places.map(place => [place.id, place.names[locale]]))
  const rows: ProgressRow[] = []
  for (const id of material.locations) {
    const location = byId.get(id)
    if (!location)
      continue
    rows.push({
      status: 'incomplete',
      point: {
        id: `material:${material.id}:${location.id}`,
        category: 'material',
        name: material.names[locale],
        aliases: Object.values(material.names),
        at: location.at,
        layer: location.layer ?? 'surface',
        regionLabel: places.get(location.place),
        material: { materialId: material.id, icon: material.icon, group: material.group, location, conditions: data.conditions[location.actor] },
      },
    })
  }
  return rows
}
