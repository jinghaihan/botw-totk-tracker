import type { MapLayer } from './game'
import type { AppLocale } from '@/modules/i18n'

export interface MaterialIcon {
  sheet: string
  index: number
  columns: number
  rows: number
}

export interface MaterialDefinition {
  id: string
  names: Record<AppLocale, string>
  group: 'plants' | 'fish' | 'insects' | 'ore' | 'other'
  icon: MaterialIcon
  locations: string[]
}

export interface MaterialLocation {
  id: string
  at: [number, number]
  actor: string
  layer?: MapLayer
  kind: 'gather' | 'animal' | 'ore' | 'shop' | 'area'
  place: string
  stock?: Record<string, { stock: number }>
  note?: 'kilton' | 'stealthfin'
  source?: string
  revival?: 'random' | 'blood-moon'
}

interface MaterialConditions {
  invalidTimes: string[]
  invalidWeathers: string[]
}

export interface MaterialDataset {
  version: number
  materials: MaterialDefinition[]
  locations: MaterialLocation[]
  places: { id: string, at: [number, number], names: Record<AppLocale, string> }[]
  conditions: Record<string, MaterialConditions>
}

export interface MaterialPointDetails {
  materialId: string
  icon: MaterialIcon
  group: MaterialDefinition['group']
  location: MaterialLocation
  conditions?: MaterialConditions
}

const periods: [string, number, number][] = [
  ['Night_B', 0, 4],
  ['Morning_A1', 4, 5],
  ['Morning_A2', 5, 7],
  ['Morning_B', 7, 10],
  ['Noon_A', 10, 13],
  ['Noon_B', 13, 17],
  ['Evening_A', 17, 19],
  ['Evening_B', 19, 21],
  ['Night_A', 21, 24],
]

export function materialTimeRanges(invalid: string[]) {
  const ranges: [number, number][] = []
  for (const [name, start, end] of periods) {
    if (invalid.includes(name))
      continue
    const previous = ranges.at(-1)
    if (previous && previous[1] === start)
      previous[1] = end
    else
      ranges.push([start, end])
  }
  const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`
  return ranges.map(([start, end]) => `${clock(start)}–${clock(end)}`).join(' · ')
}

export function searchMaterials(materials: MaterialDefinition[], query: string) {
  const normalized = query.normalize('NFKC').trim().toLocaleLowerCase()
  return materials.filter(material => !normalized || Object.values(material.names)
    .some(name => name.normalize('NFKC').toLocaleLowerCase().includes(normalized)))
}
