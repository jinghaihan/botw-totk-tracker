import type { ComputedRef, InjectionKey, Ref, ShallowRef } from 'vue'
import type { ProgressRow, ShrineState } from '@/domain/exploration'
import type { CatalogPoint, GameId, GameMode, PointAnnotation } from '@/domain/game'
import type { ProfileView, SaveProfile } from '@/storage/profiles'
import { liveQuery } from 'dexie'
import { computed, inject, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { useGameLabels } from '@/composables/game-labels'
import { AppError } from '@/domain/errors'
import { resolveRows } from '@/domain/exploration'
import { loadCatalog } from '@/games/catalog'
import { tr as t } from '@/modules/i18n'
import { createProfile, db, listAnnotations, putAnnotation } from '@/storage/profiles'

export interface MapCatalogContext {
  catalog: ShallowRef<CatalogPoint[]>
  annotations: ShallowRef<PointAnnotation[]>
  points: ComputedRef<CatalogPoint[]>
  rows: ComputedRef<ProgressRow[]>
  localize: (point: CatalogPoint) => CatalogPoint
  loading: Ref<boolean>
  error: ShallowRef<AppError | undefined>
  saving: Set<string>
  creatingProfile: Ref<boolean>
  reload: () => Promise<void>
  setShrineState: (row: ProgressRow, state: ShrineState) => Promise<string | undefined>
  toggleCompletion: (row: ProgressRow, savedView?: ProfileView) => Promise<string | undefined>
}

export const MAP_CATALOG_KEY: InjectionKey<MapCatalogContext> = Symbol('map-catalog')

export function provideMapCatalog(
  source: () => { game: GameId, mode: GameMode, profile?: SaveProfile },
  onProfileCreated: (profile: SaveProfile) => void,
): MapCatalogContext {
  const gameLabels = useGameLabels(() => source().game)
  const catalog = shallowRef<CatalogPoint[]>([])
  const annotations = shallowRef<PointAnnotation[]>([])
  const loading = ref(true)
  const error = shallowRef<AppError>()
  const saving = reactive(new Set<string>())
  const creatingProfile = ref(false)
  let generation = 0
  let unsubscribe: (() => void) | undefined

  const points = computed(() => catalog.value.map(gameLabels.localize))
  const rows = computed(() => resolveRows(source().profile?.snapshot, points.value, annotations.value))

  async function reload() {
    const { game, mode, profile } = source()
    const revision = ++generation
    const activeMode = profile?.mode ?? mode
    loading.value = true
    error.value = undefined
    try {
      const [data, records] = await Promise.all([
        loadCatalog(game, activeMode),
        profile ? listAnnotations(profile.id) : Promise.resolve([]),
      ])
      if (revision !== generation)
        return
      catalog.value = data
      annotations.value = records
    }
    catch (e) {
      if (revision !== generation)
        return
      // Never present the previous profile's catalog as the result of a failed read.
      catalog.value = []
      error.value = AppError.from(e, 'error.exploration-load')
    }
    finally {
      if (revision === generation)
        loading.value = false
    }
  }

  watch(
    () => {
      const { game, mode, profile } = source()
      return [game, profile?.mode ?? mode, profile?.id, profile?.updatedAt]
    },
    reload,
    { immediate: true },
  )

  watch(
    () => source().profile?.id,
    (id) => {
      unsubscribe?.()
      unsubscribe = undefined
      annotations.value = []
      if (!id)
        return
      const subscription = liveQuery(() => listAnnotations(id)).subscribe({
        next: (value) => { annotations.value = value },
        error: (e) => { error.value = AppError.from(e, 'error.exploration-load') },
      })
      unsubscribe = () => subscription.unsubscribe()
    },
    { immediate: true },
  )

  async function toggleCompletion(row: ProgressRow, savedView?: ProfileView) {
    const { game, mode, profile } = source()
    const profileId = profile?.id
    const pointId = row.point.id
    if (creatingProfile.value || saving.has(pointId))
      return
    if (!profileId) {
      creatingProfile.value = true
      error.value = undefined
      const revision = generation
      try {
        const created = await db.transaction('rw', [db.profiles, db.annotations, db.views], async () => {
          const next = await createProfile(game, t(game === 'botw' ? 'game.botw' : 'game.totk'), mode)
          await putAnnotation({ profileId: next.id, pointId, status: 'complete', updatedAt: new Date().toISOString() })
          if (savedView)
            await db.views.put({ ...savedView, profileId: next.id })
          return next
        })
        if (revision === generation)
          onProfileCreated(created)
        return created.id
      }
      catch (e) {
        error.value = AppError.from(e, 'error.annotation-save')
        return undefined
      }
      finally {
        creatingProfile.value = false
      }
    }
    saving.add(pointId)
    error.value = undefined
    try {
      const status = row.status === 'incomplete' ? 'complete' : row.automatic === 'complete' ? 'incomplete' : undefined
      const record = await putAnnotation({ ...row.annotation, profileId, pointId, status, updatedAt: new Date().toISOString() })
      if (source().profile?.id !== profileId)
        return undefined
      const others = annotations.value.filter(item => item.pointId !== pointId)
      annotations.value = record ? [...others, record] : others
      return profileId
    }
    catch (e) {
      error.value = AppError.from(e, 'error.annotation-save')
      return undefined
    }
    finally {
      saving.delete(pointId)
    }
  }

  async function setShrineState(row: ProgressRow, state: ShrineState) {
    const profileId = source().profile?.id
    const pointId = row.point.id
    if (!profileId || row.point.category !== 'shrine' || creatingProfile.value || saving.has(pointId))
      return
    saving.add(pointId)
    error.value = undefined
    try {
      const record = await putAnnotation({
        ...row.annotation,
        profileId,
        pointId,
        status: state === 'complete' ? 'complete' : 'incomplete',
        discovered: state !== 'undiscovered',
        updatedAt: new Date().toISOString(),
      })
      if (source().profile?.id !== profileId || !record)
        return
      annotations.value = [...annotations.value.filter(item => item.pointId !== pointId), record]
      return profileId
    }
    catch (e) {
      error.value = AppError.from(e, 'error.annotation-save')
      return undefined
    }
    finally {
      saving.delete(pointId)
    }
  }

  onBeforeUnmount(() => {
    unsubscribe?.()
  })

  return { catalog, annotations, points, rows, localize: gameLabels.localize, loading, error, saving, creatingProfile, reload, toggleCompletion, setShrineState }
}

export function useMapCatalog() {
  const context = inject(MAP_CATALOG_KEY)
  if (!context)
    throw new Error('useMapCatalog must be called inside a map catalog provider')
  return context
}
