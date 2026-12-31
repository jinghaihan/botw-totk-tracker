<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { GameId } from '@/domain/game'
import { SwitchRoot, SwitchThumb } from 'reka-ui'
import { useMeasuredList } from '@/composables/measured-list'
import { pointIcon } from '@/games/category-icons'
import { tr as t } from '@/modules/i18n'

const props = defineProps<{ rows: ProgressRow[], game: GameId, busy: boolean }>()
const emit = defineEmits<{ toggleComplete: [row: ProgressRow] }>()
const search = ref('')
const showCompleted = ref(false)
const list = ref<HTMLElement>()
const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return props.rows.filter(row => (showCompleted.value || row.status === 'incomplete')
    && (!query || `${row.point.name} ${row.point.aliases?.join(' ') ?? ''}`.toLocaleLowerCase().includes(query)))
})
const virtual = useMeasuredList(list, () => filtered.value, () => 53)
const visibleRows = computed(() => virtual.indices.value.map(index => ({ row: filtered.value[index], index })))
watch([search, showCompleted], () => {
  list.value?.scrollTo({ top: 0 })
})
</script>

<template>
  <div class="collection-checklist">
    <div class="collection-list-tools">
      <label class="app-search"><span class="i-lucide:search" aria-hidden="true" /><input v-model="search" autocomplete="off" :aria-label="t('explore.search')" :placeholder="t('explore.search-placeholder')"><button v-if="search" type="button" class="icon-button" :aria-label="t('explore.clear-search')" @click="search = ''"><span class="i-lucide:x" aria-hidden="true" /></button></label>
      <label class="filter-completed">
        <span>{{ t('explore.show-completed') }}</span>
        <SwitchRoot v-model="showCompleted" class="filter-completed-switch"><SwitchThumb class="filter-completed-thumb" /></SwitchRoot>
      </label>
    </div>
    <section ref="list" class="point-list" :aria-label="t('explore.point-list')">
      <div v-if="!filtered.length" class="empty-results">
        <h3>{{ t('explore.no-results') }}</h3>
      </div>
      <div aria-hidden="true" :style="{ height: `${virtual.window.value.top}px` }" />
      <div v-for="{ row, index } in visibleRows" :key="row.point.id" :data-virtual-index="index" :data-point-id="row.point.id" class="point-row" :class="{ complete: row.status === 'complete' }">
        <span class="point-symbol" :class="pointIcon(game, row.point)" aria-hidden="true" />
        <span class="point-copy"><strong>{{ row.point.name }}</strong></span>
        <button type="button" class="icon-button point-complete completion-toggle" :aria-pressed="row.status === 'complete'" :data-complete="row.status === 'complete'" :disabled="busy" :aria-label="`${t(row.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')} · ${row.point.name}`" :title="t(row.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')" @click="emit('toggleComplete', row)">
          <span v-if="row.status === 'complete'" class="i-lucide:check" aria-hidden="true" />
        </button>
      </div>
      <div aria-hidden="true" :style="{ height: `${virtual.window.value.bottom}px` }" />
    </section>
  </div>
</template>
