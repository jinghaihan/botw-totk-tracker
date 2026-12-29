import type { GameId } from '@/domain/game'
import type { MaterialDefinition, MaterialLocation } from '@/domain/material'
import { categoryIcon } from './category-icons'
import { mapMarkerSvg } from './map-marker'

export interface MaterialMarkerSpec {
  html: string
  size: [number, number]
  anchor: [number, number]
  tooltipOffset: number
}

export const materialKindIconClasses = [
  'i-lucide:sprout',
  'i-lucide:bug',
  'i-lucide:fish',
  'i-lucide:gem',
  categoryIcon('botw', 'shop'),
  'i-lucide:circle-dashed',
]

export function materialKindIcon(kind: MaterialLocation['kind'], group?: MaterialDefinition['group']) {
  if (kind === 'shop')
    return categoryIcon('botw', 'shop')
  if (kind === 'ore')
    return 'i-lucide:gem'
  if (kind === 'area')
    return 'i-lucide:circle-dashed'
  if (kind === 'animal')
    return group === 'fish' ? 'i-lucide:fish' : 'i-lucide:bug'
  return 'i-lucide:sprout'
}

export function materialMarkerSpec(kind: MaterialLocation['kind'], game: GameId = 'botw'): MaterialMarkerSpec {
  if (kind === 'shop') {
    return {
      html: mapMarkerSvg(game, { id: 'material-shop', category: 'shop', name: '', layer: 'surface' }, 'incomplete'),
      size: [24, 28],
      anchor: [12, 14],
      tooltipOffset: -18,
    }
  }
  if (kind === 'area') {
    return {
      html: '<svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="14.5" fill="#ecd69128" stroke="#ecd691" stroke-width="1.7" stroke-dasharray="4 3"/><circle cx="17" cy="17" r="3" fill="#ecd691" stroke="#202429" stroke-width="1.2"/></svg>',
      size: [34, 34],
      anchor: [17, 17],
      tooltipOffset: -18,
    }
  }
  if (kind === 'ore') {
    return {
      html: '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 1.6 16.4 9 9 16.4 1.6 9Z" fill="#202429" stroke="#ecd691" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 5.4 12.6 9 9 12.6 5.4 9Z" fill="#ecd691"/></svg>',
      size: [18, 18],
      anchor: [9, 9],
      tooltipOffset: -11,
    }
  }
  if (kind === 'animal') {
    return {
      html: '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7" fill="#202429" stroke="#c7e0a0" stroke-width="1.8"/><path d="M9 5.3 11.8 9 9 12.7 6.2 9Z" fill="#c7e0a0"/></svg>',
      size: [18, 18],
      anchor: [9, 9],
      tooltipOffset: -11,
    }
  }
  return {
    html: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="#202429" stroke="#ecd691" stroke-width="1.8"/><circle cx="8" cy="8" r="2.6" fill="#ecd691"/></svg>',
    size: [16, 16],
    anchor: [8, 8],
    tooltipOffset: -10,
  }
}
