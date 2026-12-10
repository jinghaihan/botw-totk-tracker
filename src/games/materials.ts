import type { ProgressRow } from '@/domain/exploration'
import type { MaterialDataset, MaterialDefinition, MaterialIcon } from '@/domain/material'
import type { AtlasLocale } from '@/modules/i18n'
import { z } from 'zod'
import { dataUrl, readJsonResource } from './data-resource'

const names = z.object({ 'zh-CN': z.string().min(1), 'zh-TW': z.string().min(1), 'ja-JP': z.string().min(1), 'ko-KR': z.string().min(1), 'en-US': z.string().min(1) })
const icon = z.object({ sheet: z.string().regex(/^(?:Item_[A-Za-z]+|Other)$/), index: z.number().int().nonnegative(), columns: z.number().int().positive(), rows: z.number().int().positive() })
const schema = z.object({
  version: z.literal(1),
  materials: z.array(z.object({ id: z.string(), names, group: z.enum(['plants', 'fish', 'insects', 'ore', 'other']), icon, locations: z.array(z.string()) })),
  locations: z.array(z.object({ id: z.string(), at: z.tuple([z.number(), z.number()]), actor: z.string(), kind: z.enum(['gather', 'animal', 'ore', 'shop', 'area']), place: z.string(), stock: z.record(z.string(), z.object({ stock: z.number() })).optional(), note: z.enum(['kilton', 'stealthfin']).optional(), source: z.string().url().optional(), revival: z.enum(['random', 'blood-moon']).optional() })),
  places: z.array(z.object({ id: z.string(), at: z.tuple([z.number(), z.number()]), names })),
  conditions: z.record(z.string(), z.object({ invalidTimes: z.array(z.string()), invalidWeathers: z.array(z.string()) })),
})

let pending: Promise<MaterialDataset> | undefined
export function loadMaterials() {
  pending ??= readJsonResource('materials/botw.json', 'error.material-load').then(data => schema.parse(data)).catch((error) => {
    pending = undefined
    throw error
  })
  return pending
}

export function materialIconStyle(icon: MaterialIcon, size = 40) {
  return {
    width: `${size}px`,
    height: `${size}px`,
    backgroundImage: `url(${dataUrl(`materials/icons/${icon.sheet}.png`)})`,
    backgroundSize: `${icon.columns * size}px ${icon.rows * size}px`,
    backgroundPosition: `${-(icon.index % 16) * size}px ${-Math.floor(icon.index / 16) * size}px`,
  }
}

export function materialRows(data: MaterialDataset, material: MaterialDefinition, locale: AtlasLocale): ProgressRow[] {
  const ids = new Set(material.locations)
  const places = new Map(data.places.map(place => [place.id, place.names[locale]]))
  return data.locations.filter(location => ids.has(location.id)).map(location => ({
    status: 'incomplete',
    point: {
      id: `material:${material.id}:${location.id}`,
      category: 'material',
      name: material.names[locale],
      aliases: Object.values(material.names),
      at: location.at,
      layer: 'surface',
      regionLabel: places.get(location.place),
      material: { materialId: material.id, icon: material.icon, group: material.group, location, conditions: data.conditions[location.actor] },
    },
  }))
}
