<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { GameId } from '@/domain/game'
import { useMeasuredList } from '@/composables/measured-list'
import { pointIcon } from '@/games/category-icons'
import { tr as t } from '@/modules/i18n'
import CompletionToggle from './completion-toggle.vue'
import FilterSwitch from './filter-switch.vue'
import SearchField from './search-field.vue'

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
      <SearchField v-model="search" :label="t('explore.search')" :placeholder="t('explore.search-placeholder')" />
      <FilterSwitch v-model="showCompleted" />
    </div>
    <section ref="list" class="point-list" :aria-label="t('explore.point-list')">
      <div v-if="!filtered.length" class="empty-results">
        <h3>{{ t('explore.no-results') }}</h3>
      </div>
      <div aria-hidden="true" :style="{ height: `${virtual.window.value.top}px` }" />
      <div v-for="{ row, index } in visibleRows" :key="row.point.id" :data-virtual-index="index" :data-point-id="row.point.id" class="point-row" :class="{ complete: row.status === 'complete' }">
        <span class="point-symbol" :class="pointIcon(game, row.point)" aria-hidden="true" />
        <span class="point-copy"><strong>{{ row.point.name }}</strong></span>
        <CompletionToggle
          class="point-complete" :complete="row.status === 'complete'" :name="row.point.name"
          :disabled="busy" @click="emit('toggleComplete', row)"
        />
      </div>
      <div aria-hidden="true" :style="{ height: `${virtual.window.value.bottom}px` }" />
    </section>
  </div>
</template>
