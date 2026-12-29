<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { GameId, GameMode, MapLayer } from '@/domain/game'
import type { SaveProfile } from '@/storage/profiles'
import { useLocalStorage, useMediaQuery } from '@vueuse/core'
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import EquipmentBrowser from '@/components/equipment-browser.vue'
import MapLandmarkMenu from '@/components/map-landmark-menu.vue'
import MaterialBrowser from '@/components/material-browser.vue'
import PointDetail from '@/components/point-detail.vue'
import { useMapCanvas } from '@/composables/map-canvas'
import { useMapCatalog } from '@/composables/map-catalog'
import { LandmarkLayer } from '@/games/landmark-layer'
import { mapFocusPadding } from '@/games/map-focus'
import { defaultMaterialLandmarkCategories, surfaceLandmarkCategories, surfaceLandmarks } from '@/games/map-landmarks'
import { PointLayer } from '@/games/point-layer'
import { tr as t } from '@/modules/i18n'

const props = defineProps<{ game: GameId, kind: 'material' | 'equipment', profile?: SaveProfile, mode?: GameMode, active: boolean }>()
const layer = defineModel<MapLayer>('layer', { required: true })
const activeLayer = computed(() => props.game === 'totk' ? layer.value : 'surface')
const title = computed(() => t(props.kind === 'equipment' ? 'gear.tab' : 'material.tab'))
const panelOpen = defineModel<boolean>('panelOpen', { default: true })
const sidebar = ref<HTMLElement>()
const compact = useMediaQuery('(max-width: 760px)')
const mapCanvas = useMapCanvas()
const { points, rows: catalogRows, saving, creatingProfile, toggleCompletion, setShrineState } = useMapCatalog()
const allRows = shallowRef<ProgressRow[]>([])
const rows = shallowRef<ProgressRow[]>([])
const layers = ['sky', 'surface', 'depths'] as const
const availableLayers = computed(() => new Set(allRows.value.map(row => row.point.layer)))
const landmarkCategories = useLocalStorage<string[]>(`zelda-notes:${props.kind}-landmarks${props.game === 'totk' ? '-totk' : ''}`, props.game === 'totk' ? [...defaultMaterialLandmarkCategories, 'lightroot'] : [...defaultMaterialLandmarkCategories])
const landmarkMenuOpen = ref(false)
const selected = ref('')
const detailOpen = ref(false)
const focus = ref<[number, number]>()
const focusFromList = ref(false)
let pointLayer: PointLayer | undefined
let landmarkLayer: LandmarkLayer | undefined

const availableLandmarkCategories = computed(() => surfaceLandmarkCategories(catalogRows.value, undefined, activeLayer.value))
const landmarks = computed(() => surfaceLandmarks(catalogRows.value, landmarkCategories.value, undefined, activeLayer.value))
const current = computed(() => rows.value.find(row => row.point.id === selected.value) ?? catalogRows.value.find(row => row.point.id === selected.value))
const children = computed(() => current.value && !current.value.point.equipmentSource && !current.value.point.material ? catalogRows.value.filter(row => row.point.parentId === selected.value) : [])

function drawLandmarks() {
  if (!props.active || !landmarkLayer)
    return
  landmarkLayer.draw(landmarks.value, detailOpen.value ? selected.value : undefined)
}

function focusPadding() {
  const host = mapCanvas.host.value
  if (!host)
    return undefined
  const panel = sidebar.value
  const detail = document.querySelector('.point-detail:not(.point-detail-embedded)')
  return mapFocusPadding(host.getBoundingClientRect(), {
    left: !compact.value && panelOpen.value ? panel?.getBoundingClientRect() : undefined,
    right: compact.value ? undefined : detail?.getBoundingClientRect(),
    top: document.querySelector('.app-header')?.getBoundingClientRect(),
    bottom: compact.value ? detail?.getBoundingClientRect() : undefined,
  })
}

function syncFocus() {
  const isLandmark = Boolean(selected.value && landmarks.value.some(row => row.point.id === selected.value))
  pointLayer?.setFocus(props.active && detailOpen.value ? focus.value : undefined, {
    fromList: focusFromList.value,
    padding: focusPadding(),
    isLandmark,
    row: current.value,
  })
}

function syncLayers() {
  const map = mapCanvas.map.value
  if (!map || !pointLayer || !landmarkLayer)
    return
  if (props.active) {
    pointLayer.attach()
    pointLayer.setData(rows.value, props.game, detailOpen.value ? selected.value : undefined)
    landmarkLayer.attach()
    map.on('moveend zoomend', drawLandmarks)
    drawLandmarks()
    syncFocus()
  }
  else {
    map.off('moveend zoomend', drawLandmarks)
    pointLayer.detach()
    landmarkLayer.detach()
  }
}

watch(mapCanvas.map, (map, previous) => {
  previous?.off('moveend zoomend', drawLandmarks)
  pointLayer?.destroy()
  landmarkLayer?.destroy()
  pointLayer = undefined
  landmarkLayer = undefined
  if (!map)
    return
  pointLayer = new PointLayer(map, { onSelect: id => select(id) })
  landmarkLayer = new LandmarkLayer(map, { game: props.game, pane: 'map-landmarks', zIndex: 480, onSelect: id => select(id) })
  syncLayers()
}, { immediate: true })

watch(() => props.active, (active) => {
  if (!active) {
    detailOpen.value = false
    landmarkMenuOpen.value = false
  }
  syncLayers()
})

watch(detailOpen, (open) => {
  if (!open)
    focus.value = undefined
  pointLayer?.setData(rows.value, props.game, open ? selected.value : undefined)
  syncFocus()
  drawLandmarks()
})

watch([rows, selected], () => {
  if (selected.value && !current.value) {
    selected.value = ''
    detailOpen.value = false
  }
  pointLayer?.setData(rows.value, props.game, detailOpen.value ? selected.value : undefined)
  drawLandmarks()
})

watch(landmarks, drawLandmarks)
watch(focus, () => nextTick(syncFocus), { flush: 'post' })

watch(activeLayer, () => {
  selected.value = ''
  detailOpen.value = false
  landmarkMenuOpen.value = false
})

function onRows(visible: ProgressRow[], results: ProgressRow[]) {
  rows.value = visible
  allRows.value = results
  if (props.game === 'totk' && results.length && !availableLayers.value.has(layer.value))
    layer.value = results[0].point.layer ?? 'surface'
}

function select(id: string, fromList = false) {
  selected.value = id
  detailOpen.value = true
  landmarkMenuOpen.value = false
  const point = rows.value.find(row => row.point.id === id)?.point ?? points.value.find(item => item.id === id)
  if (point?.at) {
    focusFromList.value = fromList
    focus.value = [...point.at]
  }
}

onBeforeUnmount(() => {
  mapCanvas.map.value?.off('moveend zoomend', drawLandmarks)
  pointLayer?.destroy()
  landmarkLayer?.destroy()
})
</script>

<template>
  <div v-show="active" class="explorer material-map" :class="{ 'equipment-map': kind === 'equipment' }">
    <aside v-show="compact ? !detailOpen : panelOpen" ref="sidebar" class="exploration-panel material-panel" :class="{ 'equipment-panel': kind === 'equipment' }" :aria-label="title">
      <slot v-if="!compact" name="drawer-top" />
      <header class="material-panel-heading">
        <h2>{{ title }}</h2>
        <ToggleGroupRoot v-if="game === 'totk' && allRows.length" :model-value="activeLayer" type="single" class="filter-layers" :aria-label="t('map.layers')" @update:model-value="value => { if (value === 'sky' || value === 'surface' || value === 'depths') layer = value }">
          <ToggleGroupItem v-for="value in layers" :key="value" :value="value" :disabled="!availableLayers.has(value)">
            {{ t(`map.${value}`) }}
          </ToggleGroupItem>
        </ToggleGroupRoot>
        <MapLandmarkMenu
          v-model="landmarkCategories" v-model:open="landmarkMenuOpen" :game="game"
          :categories="availableLandmarkCategories" :compact="compact"
        />
      </header>
      <MaterialBrowser v-if="kind === 'material'" :game="game" :layer="activeLayer" :active="active" :selected="detailOpen ? selected : ''" @rows="onRows" @select="select($event, true)" />
      <EquipmentBrowser v-else :game="game" :layer="activeLayer" :mode="profile?.mode ?? mode ?? 'normal'" :active="active" :selected="detailOpen ? selected : ''" @rows="onRows" @select="select($event, true)" />
    </aside>
    <PointDetail
      v-model:open="detailOpen" :game="game" :row="current" :profile-id="profile?.id" :children="children"
      :show-completion="Boolean(current && !current.point.equipmentSource && !current.point.material && current.point.category !== 'landmark')"
      :busy="creatingProfile || saving.size > 0" @toggle-complete="toggleCompletion" @set-shrine-state="setShrineState"
    />
  </div>
</template>
