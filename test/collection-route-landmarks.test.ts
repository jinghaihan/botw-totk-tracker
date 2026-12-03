import type { ProgressRow } from '@/domain/exploration'
import { describe, expect, it } from 'vitest'
import { routeLandmarkCategories, routeLandmarks } from '../src/games/collection-route/landmarks'

describe('collection route landmarks', () => {
  const row = (id: string, category: string, extra: Partial<ProgressRow['point']> = {}): ProgressRow => ({
    point: { id, category, name: id, at: [10, 20], ...extra },
    status: 'incomplete',
  })

  it('shows completed landmarks and route objectives as context without creating route steps', () => {
    const complete = { ...row('shrine', 'shrine'), status: 'complete' as const }
    const rows = [complete, row('tower', 'tower'), row('town', 'village'), row('stable', 'stable'), row('korok', 'korok')]
    expect(routeLandmarks(rows, routeLandmarkCategories).map(row => row.point.id)).toEqual(['shrine', 'tower', 'town', 'stable'])
    expect(routeLandmarks(rows, ['shrine'])).toEqual([complete])
    expect(rows[0].status).toBe('complete')
    expect(rows).toHaveLength(5)
  })

  it('supports hiding every category and excludes interiors, other layers, and missing coordinates', () => {
    const rows = [row('shrine', 'shrine'), row('interior', 'shrine', { interior: true }), row('sky', 'shrine', { layer: 'sky' }), row('missing', 'shrine', { at: undefined })]
    expect(routeLandmarks(rows, [])).toEqual([])
    expect(routeLandmarks(rows, ['shrine']).map(row => row.point.id)).toEqual(['shrine'])
    expect(routeLandmarks(rows, ['korok'])).toEqual([])
  })
})
