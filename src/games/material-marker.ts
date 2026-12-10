import type { MaterialDefinition, MaterialLocation } from '@/domain/material'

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
  'i-lucide:store',
  'i-lucide:circle-dashed',
]

export function materialKindIcon(kind: MaterialLocation['kind'], group?: MaterialDefinition['group']) {
  if (kind === 'shop')
    return 'i-lucide:store'
  if (kind === 'ore')
    return 'i-lucide:gem'
  if (kind === 'area')
    return 'i-lucide:circle-dashed'
  if (kind === 'animal')
    return group === 'fish' ? 'i-lucide:fish' : 'i-lucide:bug'
  return 'i-lucide:sprout'
}

export function materialMarkerSpec(kind: MaterialLocation['kind']): MaterialMarkerSpec {
  if (kind === 'shop') {
    return {
      html: '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="6" fill="#1b2729" stroke="#7ec9c2" stroke-width="1.8"/><path d="M7.2 10.2h9.6l-.8-3H8l-.8 3Zm1 0v6.2h7.6v-6.2m-4.8 6.2v-3.2h2v3.2" fill="none" stroke="#a6e2dc" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      size: [24, 24],
      anchor: [12, 12],
      tooltipOffset: -14,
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
