<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { GameId } from '@/domain/game'
import type { GalleryKind, JournalItem } from '@/games/journal'
import { useElementSize } from '@vueuse/core'
import { SwitchRoot, SwitchThumb } from 'reka-ui'
import { useMeasuredList } from '@/composables/measured-list'
import { galleryGroups, journalEntries, loadJournal } from '@/games/journal'
import { currentLocale, tr as t } from '@/modules/i18n'

const props = defineProps<{ game: GameId, kind: GalleryKind, rows: ProgressRow[], busy: boolean }>()
const emit = defineEmits<{ toggleComplete: [row: ProgressRow] }>()
const book = computed(() => props.kind === 'compendium')
const groups = computed(() => ['all', ...galleryGroups[props.kind]] as const)
const placeholder = computed(() => t(book.value ? 'journal.book-search' : props.kind === 'recipe' ? 'journal.ingredient-search' : 'journal.search'))
const group = ref<'all' | JournalItem['group']>('all')
const search = ref('')
const missing = ref(false)
const expanded = ref(false)
const items = shallowRef<JournalItem[]>()
const failed = ref(false)
watch([() => props.game, () => props.kind, currentLocale], async ([game, kind, locale], _, onCleanup) => {
  let active = true
  onCleanup(() => {
    active = false
  })
  failed.value = false
  try {
    const data = await loadJournal(game, kind, locale)
    if (active)
      items.value = data
  }
  catch {
    if (active)
      failed.value = true
  }
}, { immediate: true })

const entries = computed(() => journalEntries(items.value ?? [], props.rows))
const matches = computed(() => {
  const query = search.value.normalize('NFKC').trim().toLocaleLowerCase()
  return entries.value.filter(entry => (group.value === 'all' || entry.group === group.value)
    && (!missing.value || entry.row.status === 'incomplete')
    && (!query || entry.search.includes(query) || entry.code.includes(query)))
})
const noMissingItems = computed(() => missing.value && !search.value.trim()
  && entries.value.some(entry => group.value === 'all' || entry.group === group.value))
const selectedId = ref('')
const selected = computed(() => matches.value.find(item => item.id === selectedId.value) ?? matches.value[0])
const list = ref<HTMLElement>()
const { width } = useElementSize(list)
const gap = 8
const columns = computed(() => {
  const size = book.value || props.kind === 'fabric' ? 112 : 94
  return Math.max(2, Math.round((width.value + gap) / size))
})
const grid = computed(() => {
  const count = columns.value
  return Array.from({ length: Math.ceil(matches.value.length / count) }, (_, i) => matches.value.slice(i * count, (i + 1) * count))
})
const virtual = useMeasuredList(list, () => grid.value, () => (width.value + gap) / columns.value)
watch([search, missing, group], () => {
  selectedId.value = ''
  expanded.value = false
  list.value?.scrollTo({ top: 0 })
})
watch(matches, (next, previous) => {
  const index = previous.findIndex(item => item.id === selectedId.value)
  if (index >= 0 && !next.some(item => item.id === selectedId.value))
    selectedId.value = next[Math.min(index, next.length - 1)]?.id ?? ''
})
function move(event: KeyboardEvent) {
  const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns.value, ArrowDown: columns.value }
  if (!offsets[event.key])
    return
  event.preventDefault()
  const focused = (event.target as HTMLElement).closest<HTMLElement>('[data-point-id]')
  const index = matches.value.findIndex(item => item.id === focused?.dataset.pointId) + offsets[event.key]
  const target = matches.value[index]
  if (!target)
    return
  selectedId.value = target.id
  virtual.scrollTo(Math.floor(index / columns.value))
  nextTick(() => list.value?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true }))
}
</script>

<template>
  <p v-if="failed" role="alert" class="error-message">
    {{ t('error.catalog-load') }}
  </p>
  <p v-else-if="!items" role="status">
    {{ t('common.loading') }}
  </p>
  <div v-else class="gallery" :data-kind="kind" :class="{ 'gallery-book': book }">
    <div class="gallery-tools">
      <div class="gallery-groups">
        <button v-for="key in groups" :key="key" :aria-pressed="group === key" @click="group = key">
          {{ t(`journal.${key}`) }}
        </button>
      </div>
      <label class="app-search">
        <span class="i-lucide:search" aria-hidden="true" />
        <input v-model="search" autocomplete="off" :aria-label="placeholder" :placeholder="placeholder">
        <button v-if="search" class="icon-button" :aria-label="t('explore.clear-search')" @click="search = ''"><span class="i-lucide:x" aria-hidden="true" /></button>
      </label>
      <label class="filter-completed">
        <span>{{ t('journal.missing') }}</span>
        <SwitchRoot v-model="missing" class="filter-completed-switch"><SwitchThumb class="filter-completed-thumb" /></SwitchRoot>
      </label>
    </div>
    <div class="gallery-body">
      <div ref="list" class="gallery-grid" :style="{ '--columns': columns, '--gap': `${gap}px` }" @keydown="move">
        <div v-if="!matches.length" class="empty-results">
          <h3>{{ t(noMissingItems ? 'progress.all-complete' : 'explore.no-results') }}</h3>
        </div>
        <div aria-hidden="true" :style="{ height: `${virtual.window.value.top}px` }" />
        <div v-for="index in virtual.indices.value" :key="index" :data-virtual-index="index" class="gallery-row">
          <button
            v-for="item in grid[index]" :key="item.id" class="gallery-tile" :data-point-id="item.id"
            :aria-pressed="item.id === selected?.id" :data-complete="item.row.status === 'complete'"
            :aria-label="[item.code, item.name, t(item.row.status === 'complete' ? 'status.complete' : 'status.incomplete')].join(' ')"
            :title="item.name" @click="selectedId = item.id"
          >
            <span class="gallery-sprite" :style="item.image" />
            <span v-if="item.code || item.defense != null" class="tile-value">{{ item.code || item.defense }}</span>
          </button>
        </div>
        <div aria-hidden="true" :style="{ height: `${virtual.window.value.bottom}px` }" />
      </div>
      <aside v-if="selected" :key="selected.id" class="gallery-inspector" :class="{ expanded }">
        <div v-if="selected.decayed" class="weapon-pair">
          <div><span :style="selected.decayed" />{{ t('journal.decayed') }}</div>
          <span class="i-lucide:chevron-right" aria-hidden="true" />
          <div><span :style="selected.image" />{{ t('journal.pristine') }}</div>
        </div>
        <div class="gallery-portrait" :class="{ 'weapon-thumbnail': selected.decayed }">
          <div class="gallery-sprite" :style="selected.image" />
        </div>
        <div class="gallery-info">
          <div class="gallery-meta">
            <span v-if="selected.code">{{ selected.code }}</span>
            <span>{{ t(`journal.${selected.group}`) }}</span>
            <span v-if="selected.defense != null">{{ t('journal.base-defense') }} <b>{{ selected.defense }}</b></span>
          </div>
          <h2>{{ selected.name }}</h2>
        </div>
        <button class="icon-button gallery-expand" :aria-label="t('journal.details')" :aria-expanded="expanded" @click="expanded = !expanded">
          <span :class="expanded ? 'i-lucide:chevron-down' : 'i-lucide:chevron-up'" aria-hidden="true" />
        </button>
        <div v-if="selected.ingredients" class="recipe-ingredients">
          <strong>{{ t('journal.ingredients') }}</strong>
          <ul>
            <li v-for="ingredient in selected.ingredients" :key="ingredient.name">
              <span :style="ingredient.image" />{{ ingredient.name }}
            </li>
          </ul>
        </div>
        <p v-if="selected.decayed" class="weapon-unlock-note">
          {{ t('journal.unlock-note') }}
        </p>
        <p>{{ selected.description }}</p>
        <button class="button gallery-action" :class="selected.row.status === 'complete' ? 'secondary' : 'primary'" :disabled="busy" @click="emit('toggleComplete', selected.row)">
          <span :class="selected.row.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
          {{ t(selected.row.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete') }}
        </button>
      </aside>
    </div>
  </div>
</template>
