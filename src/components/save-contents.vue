<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint, PointAnnotation } from '@/domain/game'
import type { MessageKey } from '@/modules/i18n'
import type { SaveProfile } from '@/storage/profiles'
import { TabsContent } from 'reka-ui'
import { useGameLabels } from '@/composables/game-labels'
import { AppError } from '@/domain/errors'
import { categoryProgress, resolveRows, trackableRows } from '@/domain/exploration'
import { masterCycleName } from '@/domain/game'
import { categoryDisplayOrder, categoryLabel, loadCatalog } from '@/games/catalog'
import { currentLocale, tr as t } from '@/modules/i18n'
import { listAnnotations, putAnnotation } from '@/storage/profiles'
import CollectionChecklist from './collection-checklist.vue'

const props = defineProps<{ profile: SaveProfile }>()
const catalog = shallowRef<CatalogPoint[]>([])
const annotations = shallowRef<PointAnnotation[]>([])
const labels = useGameLabels(() => props.profile.game)
const points = computed(() => catalog.value.map(labels.localize))
const rows = computed(() => resolveRows(props.profile.snapshot, points.value, annotations.value))
const collection = ref('')
const tracked = computed(() => trackableRows(rows.value))
const collectionRows = computed(() => tracked.value.filter(row => row.point.category === collection.value))
const collectionCategories = computed(() => new Set(tracked.value.filter(row => !row.point.at).map(row => row.point.category)))
const saving = ref(false)
const error = shallowRef<AppError>()
const loading = ref(false)
const failed = ref(false)
const progress = computed(() => {
  const counts = categoryProgress(rows.value)
  const records = categoryDisplayOrder.flatMap((category) => {
    const count = counts.get(category)
    return count ? [{ id: category, ...count }] : []
  })
  const shrines = rows.value.filter(row => row.point.category === 'shrine' && row.chests?.total)
  if (shrines.length)
    records.push({ id: 'shrine-chests', total: shrines.length, done: shrines.filter(row => row.chests?.complete).length })
  return records
})
async function toggleComplete(row: ProgressRow) {
  if (saving.value)
    return
  saving.value = true
  error.value = undefined
  const profileId = props.profile.id
  try {
    const status = row.status === 'incomplete' ? 'complete' : row.automatic === 'complete' ? 'incomplete' : undefined
    const record = await putAnnotation({ profileId, pointId: row.point.id, status, updatedAt: new Date().toISOString() })
    if (props.profile.id === profileId) {
      const others = annotations.value.filter(annotation => annotation.pointId !== row.point.id)
      annotations.value = record ? [...others, record] : others
    }
  }
  catch (e) {
    error.value = AppError.from(e, 'error.annotation-save')
  }
  finally {
    saving.value = false
  }
}
watch(() => props.profile.id, () => {
  collection.value = ''
})

let revision = 0
watch(() => [props.profile.id, props.profile.updatedAt, props.profile.mode], async () => {
  const request = ++revision
  const { id, game } = props.profile
  loading.value = true
  failed.value = false
  try {
    const [data, records] = await Promise.all([loadCatalog(game, props.profile.mode), listAnnotations(id)])
    if (request !== revision)
      return
    catalog.value = data
    annotations.value = records
  }
  catch {
    if (request === revision)
      failed.value = true
  }
  finally {
    if (request === revision)
      loading.value = false
  }
}, { immediate: true })
const progressKeys: Partial<Record<string, MessageKey>> = {
  'koroks': 'category.korok',
  'hinoxes': 'category.hinox',
  'taluses': 'category.talus',
  'moldugas': 'category.molduga',
  'compendium': 'category.compendium',
  'shrines': 'progress.shrines-cleared',
  'shrine-chests': 'progress.shrines-with-all-chests',
  'SHRINES_STATUS': 'progress.shrines-cleared',
  'LIGHTROOTS_STATUS': 'category.lightroot',
  'KOROKS_HIDDEN': 'progress.koroks-hidden',
  'KOROKS_CARRY': 'progress.koroks-carry',
  'BUBBULS_DEFEATED': 'category.bubbul',
  'LOCATION_CAVES_VISITED': 'progress.caves',
  'LOCATION_WELLS_VISITED': 'category.well',
  'LOCATIONS_VISITED': 'progress.map-locations',
  'BOSSES_HINOXES_DEFEATED': 'category.hinox',
  'BOSSES_TALUSES_DEFEATED': 'category.talus',
  'BOSSES_MOLDUGAS_DEFEATED': 'category.molduga',
  'BOSSES_FLUX_CONSTRUCT_DEFEATED': 'category.flux',
  'BOSSES_FROXS_DEFEATED': 'category.frox',
  'BOSSES_GLEEOKS_DEFEATED': 'category.gleeok',
  'BOSSES_REMATCH_DEFEATED': 'progress.depths-boss-rematches',
  'SAGE_WILLS_FOUND': 'category.sage-will',
  'TREASURE_MAPS_FOUND': 'category.old-map',
  'ADDISON_COMPLETED': 'category.addison',
}
// Backup snapshots store these labels rather than milestone IDs.
const milestoneKeys = new Map<string, MessageKey>([
  ['剑之试炼', 'progress.trial-of-the-sword'],
  ['英杰们的诗篇', 'progress.champions-ballad'],
  [masterCycleName, 'progress.master-cycle'],
  ['大师摩托 Zero', 'progress.master-cycle'],
  ['通关记录', 'progress.game-clear'],
])
function progressName(id: string, fallback = '') {
  if (categoryDisplayOrder.includes(id))
    return categoryLabel(props.profile.game, id)
  const key = Object.hasOwn(progressKeys, id) ? progressKeys[id] : undefined
  return key ? t(key) : fallback
}
function milestoneName(label: string) {
  const key = milestoneKeys.get(label)
  return key ? t(key) : label
}
const number = (n: number) => n.toLocaleString(currentLocale.value)
</script>

<template>
  <TabsContent value="progress">
    <template v-if="collection">
      <div class="section-heading">
        <h2>{{ categoryLabel(profile.game, collection) }}</h2><button class="button secondary" @click="collection = ''">
          <span class="i-lucide:arrow-left" aria-hidden="true" />{{ t('progress.back-to-overview') }}
        </button>
      </div>
      <p v-if="error" role="alert" class="error-message">
        {{ t(error.key, error.values) }}
      </p>
      <CollectionChecklist :key="collection" :rows="collectionRows" :game="profile.game" :busy="saving" @toggle-complete="toggleComplete" />
    </template>
    <template v-else>
      <div class="section-heading">
        <h2>{{ t('progress.exploration-records') }}</h2>
      </div>
      <p v-if="loading" role="status">
        {{ t('common.loading') }}
      </p>
      <p v-else-if="failed" role="alert" class="error-message">
        {{ t('error.exploration-load') }}
      </p>
      <section v-else class="progress-grid">
        <article v-for="p in progress" :key="p.id" class="progress-card">
          <div class="card-heading">
            <button v-if="collectionCategories.has(p.id)" class="progress-category" :aria-label="`${progressName(p.id)} · ${t('explore.checklist')}`" @click="collection = p.id">
              {{ progressName(p.id) }}<span class="i-lucide:chevron-right" aria-hidden="true" />
            </button><span v-else>{{ progressName(p.id) }}</span><span class="complete-mark" :data-complete="p.done === p.total">{{ p.done === p.total ? t('status.complete') : t('status.incomplete') }}</span>
          </div><div class="progress-number">
            {{ number(p.done) }}<span>/ {{ number(p.total) }}</span>
          </div><div class="progress-track">
            <span :style="{ width: `${p.done / p.total * 100}%` }" />
          </div><p>
            {{ p.total - p.done === 0 ? t('progress.all-complete') : t('progress.remaining-count', { count: p.total - p.done }) }}
          </p>
        </article>
      </section>
      <details v-if="profile.snapshot" class="imported-progress">
        <summary>{{ t('progress.imported-game-progress') }}</summary>
        <section class="progress-grid">
          <article v-for="p in profile.snapshot.progress" :key="p.id" class="progress-card">
            <div class="card-heading">
              <span>{{ progressName(p.id, p.label) }}</span>
            </div>
            <div class="progress-number">
              {{ number(p.done) }}<span>/ {{ number(p.total) }}</span>
            </div>
            <div class="progress-track">
              <span :style="{ width: `${p.done / p.total * 100}%` }" />
            </div>
          </article>
        </section>
        <div class="section-heading">
          <h2>{{ t('progress.challenges-and-unlocks') }}</h2>
        </div>
        <section class="milestones">
          <div v-for="m in profile.snapshot.milestones" :key="m.label">
            <strong>{{ milestoneName(m.label) }}</strong><span class="milestone-state" :data-complete="m.complete">{{ milestoneKeys.get(m.label) === 'progress.master-cycle' ? (m.complete ? t('status.unlocked') : t('status.locked')) : (m.complete ? t('status.complete') : t('status.not-yet-complete')) }}</span>
          </div>
        </section>
      </details>
    </template>
  </TabsContent>
</template>
