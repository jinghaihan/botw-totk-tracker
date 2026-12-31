<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { GameId, MapLayer } from '@/domain/game'
import type { MaterialDataset, MaterialDefinition, MaterialLocation } from '@/domain/material'
import { useMeasuredList } from '@/composables/measured-list'
import { coordinateLabel } from '@/domain/coordinates'
import { searchMaterials } from '@/domain/material'
import { materialKindIcon } from '@/games/material-marker'
import { loadMaterials, materialIconStyle, materialRows } from '@/games/materials'
import { currentLocale, tr as t } from '@/modules/i18n'
import '@/assets/materials.css'

const props = defineProps<{ game: GameId, layer: MapLayer, active: boolean, selected: string }>()
const emit = defineEmits<{ rows: [visible: ProgressRow[], all: ProgressRow[]], select: [id: string] }>()
const data = shallowRef<MaterialDataset>()
const failed = ref(false)
const loading = ref(false)
const search = ref('')
const chosen = ref('')
const kindFilter = ref<'all' | MaterialLocation['kind']>('all')
const list = ref<HTMLElement>()
const savedScroll = ref(0)
const kindOrder: MaterialLocation['kind'][] = ['shop', 'gather', 'animal', 'ore', 'area']

const material = computed(() => data.value?.materials.find(item => item.id === chosen.value))
const materials = computed(() => searchMaterials(data.value?.materials ?? [], search.value))
const allRows = computed(() => {
  if (!data.value || !material.value)
    return []
  const items = materialRows(data.value, material.value, currentLocale.value)
  return [...items.filter(row => row.point.material?.location.kind === 'shop'), ...items.filter(row => row.point.material?.location.kind !== 'shop')]
})
const layerRows = computed(() => allRows.value.filter(row => row.point.layer === props.layer))
const kindCounts = computed(() => {
  const counts = new Map<MaterialLocation['kind'], number>()
  for (const row of layerRows.value) {
    const kind = row.point.material!.location.kind
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  return kindOrder.filter(kind => counts.has(kind)).map(kind => ({ kind, count: counts.get(kind)! }))
})
const rows = computed(() => kindFilter.value === 'all' ? layerRows.value : layerRows.value.filter(row => row.point.material?.location.kind === kindFilter.value))
const virtual = useMeasuredList<ProgressRow | MaterialDefinition>(list, () => material.value ? rows.value : materials.value, () => 64)
const visibleMaterials = computed(() => virtual.indices.value.map(index => ({ item: materials.value[index], index })))
const visibleRows = computed(() => virtual.indices.value.map(index => ({ row: rows.value[index], index })))
const showRowKind = computed(() => kindCounts.value.length > 1 && kindFilter.value === 'all')
const selectedMeta = computed(() => {
  const count = t('material.locations', { count: rows.value.length })
  if (kindCounts.value.length === 1)
    return `${count} · ${t(`material.${kindCounts.value[0].kind}`)}`
  return count
})

watch(() => props.layer, () => {
  kindFilter.value = 'all'
})
watch([rows, allRows], ([visible, all]) => emit('rows', visible, all), { immediate: true })
watch([search, kindFilter, () => props.layer], () => {
  list.value?.scrollTo({ top: 0 })
})

function chooseMaterial(id: string) {
  savedScroll.value = list.value?.scrollTop ?? 0
  chosen.value = id
  kindFilter.value = 'all'
  nextTick(() => list.value?.scrollTo({ top: 0 }))
}

function backToList() {
  chosen.value = ''
  kindFilter.value = 'all'
  nextTick(() => {
    if (list.value)
      list.value.scrollTop = savedScroll.value
    virtual.onScroll()
  })
}

function shopStock(row: ProgressRow) {
  const details = row.point.material!
  return details.location.stock?.[details.materialId]?.stock ?? 0
}

async function load() {
  if (loading.value)
    return
  failed.value = false
  loading.value = true
  try {
    data.value = await loadMaterials(props.game)
  }
  catch { failed.value = true }
  finally { loading.value = false }
}
watch(() => props.active, active => active && !data.value && load(), { immediate: true })
</script>

<template>
  <div class="material-browser">
    <label v-if="!material" class="app-search">
      <span class="i-lucide:search" aria-hidden="true" />
      <input v-model="search" name="materials" autocomplete="off" :aria-label="t('material.search')" :placeholder="t('material.search-placeholder')">
      <button v-if="search" type="button" class="icon-button" :aria-label="t('explore.clear-search')" @click="search = ''"><span class="i-lucide:x" aria-hidden="true" /></button>
    </label>
    <div v-if="failed" class="error-message" role="alert">
      {{ t('error.material-load') }}<button @click="load">
        {{ t('common.reload') }}
      </button>
    </div>
    <p v-else-if="loading" class="panel-loading" role="status">
      {{ t('common.loading') }}
    </p>
    <template v-else>
      <div v-if="material" class="material-selected">
        <button type="button" class="icon-button" :aria-label="t('material.back')" :title="t('material.back')" @click="backToList">
          <span class="i-lucide:arrow-left" aria-hidden="true" />
        </button>
        <span class="material-icon" :style="materialIconStyle(material.icon, 42)" aria-hidden="true" />
        <div class="material-selected-copy">
          <strong>{{ material.names[currentLocale] }}</strong>
          <small>{{ selectedMeta }}</small>
        </div>
      </div>
      <div v-if="material && kindCounts.length > 1" class="material-kind-filters" role="group" :aria-label="t('material.location-list')">
        <button type="button" class="material-kind-chip" :aria-pressed="kindFilter === 'all'" @click="kindFilter = 'all'">
          <span>{{ t('material.all') }}</span>
          <small>{{ layerRows.length }}</small>
        </button>
        <button v-for="item in kindCounts" :key="item.kind" type="button" class="material-kind-chip" :aria-pressed="kindFilter === item.kind" @click="kindFilter = item.kind">
          <span :class="materialKindIcon(item.kind, material.group)" aria-hidden="true" />
          <span>{{ t(`material.${item.kind}`) }}</span>
          <small>{{ item.count }}</small>
        </button>
      </div>
      <section ref="list" class="point-list material-list" :aria-label="t(material ? 'material.location-list' : 'material.list')">
        <div aria-hidden="true" :style="{ height: `${virtual.window.value.top}px` }" />
        <template v-if="!material">
          <div v-if="!materials.length" class="empty-results">
            <h3>{{ t('explore.no-results') }}</h3>
          </div>
          <button v-for="{ item, index } in visibleMaterials" :key="item.id" :data-virtual-index="index" :data-item-id="item.id" type="button" class="material-choice" @click="chooseMaterial(item.id)">
            <span class="material-icon" :style="materialIconStyle(item.icon, 40)" aria-hidden="true" />
            <span class="point-copy"><strong>{{ item.names[currentLocale] }}</strong><small>{{ t(`material.${item.group}`) }} · {{ t('material.locations', { count: item.locations.length }) }}</small></span>
            <span class="i-lucide:chevron-right material-chevron" aria-hidden="true" />
          </button>
        </template>
        <template v-else>
          <div v-for="{ row, index } in visibleRows" :key="row.point.id" :data-virtual-index="index" :data-point-id="row.point.id" class="point-row material-location" :class="{ selected: selected === row.point.id }">
            <button type="button" class="point-row-details" @click="emit('select', row.point.id)">
              <span class="point-copy">
                <strong>{{ t('material.nearby', { name: row.point.regionLabel ?? '' }) }}</strong>
                <small v-if="row.point.material!.location.kind === 'shop'">
                  {{ t('material.shop') }}<template v-if="shopStock(row) > 0"> · {{ t('material.stock') }} {{ shopStock(row) }}</template>
                </small>
                <small v-else>
                  <template v-if="showRowKind">{{ t(`material.${row.point.material!.location.kind}`) }} · </template><span translate="no">{{ coordinateLabel(row.point.at!) }}</span>
                </small>
              </span>
              <span class="i-lucide:chevron-right material-chevron" aria-hidden="true" />
            </button>
          </div>
        </template>
        <div aria-hidden="true" :style="{ height: `${virtual.window.value.bottom}px` }" />
      </section>
    </template>
  </div>
</template>
