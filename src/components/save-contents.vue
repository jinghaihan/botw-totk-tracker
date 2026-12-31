<script setup lang="ts">
import type { MessageKey } from '@/modules/i18n'
import type { SaveProfile } from '@/storage/profiles'
import { TabsContent } from 'reka-ui'
import { useMapCatalog } from '@/composables/map-catalog'
import { categoryProgress, trackableRows } from '@/domain/exploration'
import { masterCycleName } from '@/domain/game'
import { categoryDisplayOrder, categoryLabel } from '@/games/catalog'
import { inJournal, isGalleryKind, journalPreviews } from '@/games/journal'
import { currentLocale, tr as t } from '@/modules/i18n'
import CollectionChecklist from './collection-checklist.vue'
import CollectionGallery from './collection-gallery.vue'
import LoadingIndicator from './loading-indicator.vue'

const props = defineProps<{ profile: SaveProfile }>()
const { rows: catalogRows, loading, error, saving, reload, toggleCompletion } = useMapCatalog()
const rows = computed(() => catalogRows.value.filter(({ point }) => inJournal(point.id, props.profile.game, props.profile.mode)))
const collection = ref('')
const gallery = computed(() => isGalleryKind(collection.value) ? collection.value : undefined)
const previews = computed(() => journalPreviews(props.profile.game))
const heading = ref<HTMLElement>()
let overviewTop = 0
function openCollection(category: string) {
  const host = heading.value?.closest('.journal-page')
  if (host && category)
    overviewTop = host.scrollTop
  collection.value = category
  nextTick(() => host?.scrollTo({ top: category ? 0 : overviewTop }))
}
const tracked = computed(() => trackableRows(rows.value))
const collectionRows = computed(() => tracked.value.filter(row => row.point.category === collection.value))
const collectionCategories = computed(() => new Set(tracked.value.filter(row => !row.point.at).map(row => row.point.category)))
const progress = computed(() => {
  const counts = categoryProgress(rows.value)
  const records = categoryDisplayOrder.flatMap((category) => {
    const count = counts.get(category)
    return count ? [{ id: category, ...count }] : []
  })
  const shrines = rows.value.filter(row => row.point.category === 'shrine' && row.chests?.total)
  if (shrines.length)
    records.push({ id: 'shrine-chests', total: shrines.length, done: shrines.filter(row => row.chests?.complete).length })
  return {
    shelves: records.filter(p => Object.hasOwn(previews.value, p.id)),
    other: records.filter(p => !Object.hasOwn(previews.value, p.id)),
  }
})
const importedProgress = computed(() => {
  const snapshot = props.profile.snapshot
  if (!snapshot || props.profile.game !== 'botw' || props.profile.mode !== 'normal')
    return snapshot?.progress
  const book = rows.value.filter(row => row.point.category === 'compendium')
  if (!book.length || book.some(row => row.automatic == null))
    return snapshot.progress
  return snapshot.progress.map(p => p.id === 'compendium'
    ? { ...p, done: book.filter(row => row.automatic === 'complete').length, total: book.length }
    : p)
})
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
  <TabsContent value="progress" :class="{ 'journal-gallery': gallery }">
    <header ref="heading" class="journal-heading">
      <div class="journal-title">
        <button v-if="collection" class="icon-button" :aria-label="t('progress.back-to-overview')" :title="t('progress.back-to-overview')" @click="openCollection('')">
          <span class="i-lucide:arrow-left" aria-hidden="true" />
        </button>
        <h1>{{ collection ? categoryLabel(profile.game, collection) : t('progress.tab') }}</h1>
        <span v-if="collection" class="journal-count">{{ collectionRows.filter(r => r.status === 'complete').length }} / {{ collectionRows.length }}</span>
      </div>
      <slot />
    </header>
    <p v-if="error" role="alert" class="error-message">
      {{ t(error.key, error.values) }}
      <button v-if="!rows.length" type="button" @click="reload">
        {{ t('common.reload') }}
      </button>
    </p>
    <template v-if="collection">
      <CollectionGallery v-if="gallery" :key="gallery" :kind="gallery" :rows="collectionRows" :game="profile.game" :busy="saving.size > 0 || loading" @toggle-complete="toggleCompletion" />
      <CollectionChecklist v-else :key="collection" :rows="collectionRows" :game="profile.game" :busy="saving.size > 0 || loading" @toggle-complete="toggleCompletion" />
    </template>
    <template v-else>
      <LoadingIndicator v-if="loading" />
      <template v-else-if="rows.length">
        <div class="journal-shelves">
          <button v-for="p in progress.shelves" :key="p.id" :data-gallery="p.id" @click="openCollection(p.id)">
            <span><strong>{{ progressName(p.id) }}</strong><span class="journal-count">{{ p.done }} / {{ p.total }}</span></span>
            <span class="shelf-preview" aria-hidden="true">
              <span v-for="image in previews[p.id]" :key="image.backgroundImage + image.backgroundPosition" :style="image" />
            </span>
            <span class="i-lucide:chevron-right" aria-hidden="true" />
          </button>
        </div>
        <section class="progress-grid">
          <article v-for="p in progress.other" :key="p.id" class="progress-card">
            <div class="card-heading">
              <button v-if="collectionCategories.has(p.id)" class="progress-category" :aria-label="`${progressName(p.id)} · ${t('explore.checklist')}`" @click="openCollection(p.id)">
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
      </template>
      <details v-if="profile.snapshot" class="imported-progress">
        <summary>{{ t('progress.imported-game-progress') }}</summary>
        <section class="progress-grid">
          <article v-for="p in importedProgress" :key="p.id" class="progress-card">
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
