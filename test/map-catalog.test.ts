import type { MapCatalogContext } from '@/composables/map-catalog'
import type { CatalogPoint } from '@/domain/game'
import { expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import { provideMapCatalog } from '@/composables/map-catalog'
import { loadCatalog } from '@/games/catalog'
import { createProfile, db, listAnnotations, putAnnotation } from '@/storage/profiles'
import { renderer } from './helpers/renderer'

vi.mock('@/games/catalog', () => ({ loadCatalog: vi.fn() }))
vi.mock('@/composables/game-labels', () => ({ useGameLabels: () => ({ localize: (point: CatalogPoint) => point }) }))

it('hides stale collection rows after a failed profile switch and retries the current profile', async () => {
  const a = await createProfile('totk', 'A')
  const b = await createProfile('botw', 'B')
  const profile = shallowRef(a)
  const point = { id: 'armor:test', category: 'armor', name: 'Tunic' }
  await putAnnotation({ profileId: a.id, pointId: point.id, status: 'complete', updatedAt: a.updatedAt })
  vi.mocked(loadCatalog).mockResolvedValue([point])
  let catalog!: MapCatalogContext
  const app = renderer.createApp({
    setup() {
      catalog = provideMapCatalog(() => ({ game: profile.value.game, mode: profile.value.mode, profile: profile.value }), () => {})
      return () => null
    },
  })
  app.mount({})
  try {
    await vi.waitFor(() => expect(catalog.rows.value[0]?.status).toBe('complete'))
    vi.mocked(loadCatalog).mockRejectedValueOnce(new Error('Offline'))
    profile.value = b
    await vi.waitFor(() => expect(catalog.error.value?.key).toBe('error.exploration-load'))
    expect(catalog.rows.value).toEqual([])
    await catalog.reload()
    expect(catalog.rows.value[0].status).toBe('incomplete')
    expect(catalog.error.value).toBeUndefined()
    expect(await listAnnotations(a.id)).toHaveLength(1)
    expect(await listAnnotations(b.id)).toEqual([])
  }
  finally {
    app.unmount()
    await db.annotations.clear()
    await db.profiles.clear()
  }
})
