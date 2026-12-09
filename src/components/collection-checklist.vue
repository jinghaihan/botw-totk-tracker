<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { GameId } from '@/domain/game'
import { PaginationEllipsis, PaginationList, PaginationListItem, PaginationNext, PaginationPrev, PaginationRoot, SwitchRoot, SwitchThumb } from 'reka-ui'
import { pointIcon } from '@/games/category-icons'
import { tr as t } from '@/modules/i18n'

const props = defineProps<{ rows: ProgressRow[], game: GameId, busy: boolean }>()
const emit = defineEmits<{ toggleComplete: [row: ProgressRow] }>()
const search = ref('')
const showCompleted = ref(false)
const page = ref(1)
const pageSize = 40
const list = ref<HTMLElement>()
const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return props.rows.filter(row => (showCompleted.value || row.status === 'incomplete')
    && (!query || `${row.point.name} ${row.point.aliases?.join(' ') ?? ''}`.toLocaleLowerCase().includes(query)))
})
const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)))
watch([search, showCompleted], () => {
  page.value = 1
})
watch(pageCount, count => page.value = Math.min(page.value, count))
watch(page, () => list.value?.scrollTo({ top: 0 }))
</script>

<template>
  <div class="collection-checklist">
    <div class="collection-list-tools">
      <label class="atlas-search"><span class="i-lucide:search" aria-hidden="true" /><input v-model="search" autocomplete="off" :aria-label="t('explore.search')" :placeholder="t('explore.search-placeholder')"><button v-if="search" type="button" class="icon-button" :aria-label="t('explore.clear-search')" @click="search = ''"><span class="i-lucide:x" aria-hidden="true" /></button></label>
      <label class="filter-completed">
        <span>{{ t('explore.show-completed') }}</span>
        <SwitchRoot v-model="showCompleted" class="filter-completed-switch"><SwitchThumb class="filter-completed-thumb" /></SwitchRoot>
      </label>
    </div>
    <section ref="list" class="point-list" :aria-label="t('explore.point-list')">
      <div v-if="!filtered.length" class="empty-results">
        <h3>{{ t('explore.no-results') }}</h3>
      </div>
      <div v-for="row in paged" :key="row.point.id" class="point-row" :class="{ complete: row.status === 'complete' }">
        <span class="point-symbol" :class="pointIcon(game, row.point)" aria-hidden="true" />
        <span class="point-copy"><strong>{{ row.point.name }}</strong></span>
        <button type="button" class="icon-button point-complete completion-toggle" :data-complete="row.status === 'complete'" :disabled="busy" :aria-label="`${t(row.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')} · ${row.point.name}`" :title="t(row.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')" @click="emit('toggleComplete', row)">
          <span :class="row.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
        </button>
      </div>
    </section>
    <PaginationRoot v-if="pageCount > 1" v-model:page="page" :total="filtered.length" :items-per-page="pageSize" :sibling-count="0" show-edges class="pagination">
      <PaginationList v-slot="{ items }">
        <PaginationPrev :aria-label="t('common.previous-page')">
          ‹
        </PaginationPrev>
        <template v-for="(item, index) in items" :key="index">
          <PaginationListItem v-if="item.type === 'page'" :value="item.value">
            {{ item.value }}
          </PaginationListItem>
          <PaginationEllipsis v-else :index="index">
            …
          </PaginationEllipsis>
        </template>
        <PaginationNext :aria-label="t('common.next-page')">
          ›
        </PaginationNext>
      </PaginationList>
    </PaginationRoot>
  </div>
</template>
