<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { GameMode } from '@/domain/game'
import type { SaveProfile } from '@/storage/profiles'
import { useLocalStorage, useMediaQuery } from '@vueuse/core'
import EquipmentBrowser from '@/components/equipment-browser.vue'
import MapLandmarkMenu from '@/components/map-landmark-menu.vue'
import PointDetail from '@/components/point-detail.vue'
import { useAtlasCatalog } from '@/composables/atlas-catalog'
import { useMapCanvas } from '@/composables/map-canvas'
import { LandmarkLayer } from '@/games/landmark-layer'
import { mapFocusPadding } from '@/games/map-focus'
import { defaultMaterialLandmarkCategories, surfaceLandmarkCategories, surfaceLandmarks } from '@/games/map-landmarks'
import { PointLayer } from '@/games/point-layer'
import { tr as t } from '@/modules/i18n'

const props = defineProps<{ profile?: SaveProfile, mode?: GameMode, active: boolean }>()
const panelOpen = defineModel<boolean>('panelOpen', { default: true })
const compact = useMediaQuery('(max-width: 760px)')
const mapCanvas = useMapCanvas()
const { points, rows: catalogRows, saving, creatingProfile, toggleCompletion, setShrineState } = useAtlasCatalog()
const equipmentRows = shallowRef<ProgressRow[]>([])
const landmarkCategories = useLocalStorage<string[]>('wilds-atlas:equipment-landmarks', [...defaultMaterialLandmarkCategories])
const landmarkMenuOpen = ref(false)
const selected = ref('')
const detailOpen = ref(false)
const focus = ref<[number, number]>()
const focusFromList = ref(false)
let pointLayer: PointLayer | undefined
let landmarkLayer: LandmarkLayer | undefined

const availableLandmarkCategories = computed(() => surfaceLandmarkCategories(catalogRows.value))
const landmarks = computed(() => surfaceLandmarks(catalogRows.value, landmarkCategories.value))
const current = computed(() => equipmentRows.value.find(row => row.point.id === selected.value) ?? catalogRows.value.find(row => row.point.id === selected.value))
const children = computed(() => current.value && !current.value.point.equipmentSource ? catalogRows.value.filter(row => row.point.parentId === selected.value) : [])

function drawLandmarks() {
  if (!props.active || !landmarkLayer)
    return
  landmarkLayer.draw(landmarks.value, detailOpen.value ? selected.value : undefined)
}

function focusPadding() {
  const host = mapCanvas.host.value
  if (!host)
    return undefined
  const panel = host.closest('.map-shell')?.querySelector('.equipment-panel')
  const detail = document.querySelector('.point-detail:not(.point-detail-embedded)')
  return mapFocusPadding(host.getBoundingClientRect(), {
    left: !compact.value && panelOpen.value ? panel?.getBoundingClientRect() : undefined,
    right: compact.value ? undefined : detail?.getBoundingClientRect(),
    top: document.querySelector('.atlas-header')?.getBoundingClientRect(),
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
    pointLayer.setData(equipmentRows.value, 'botw', detailOpen.value ? selected.value : undefined)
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
  landmarkLayer = new LandmarkLayer(map, { game: 'botw', pane: 'map-landmarks', zIndex: 480, onSelect: id => select(id) })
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
  pointLayer?.setData(equipmentRows.value, 'botw', open ? selected.value : undefined)
  syncFocus()
  drawLandmarks()
})

watch([equipmentRows, selected], () => {
  pointLayer?.setData(equipmentRows.value, 'botw', detailOpen.value ? selected.value : undefined)
  drawLandmarks()
})

watch(landmarks, drawLandmarks)
watch(focus, () => nextTick(syncFocus), { flush: 'post' })

function onEquipmentRows(rows: ProgressRow[]) {
  const previousSelected = selected.value
  equipmentRows.value = rows
  if (previousSelected && previousSelected.startsWith('equipment:') && !rows.some(row => row.point.id === previousSelected)) {
    selected.value = ''
    detailOpen.value = false
    focus.value = undefined
  }
}

function select(id: string, fromList = false) {
  selected.value = id
  detailOpen.value = true
  landmarkMenuOpen.value = false
  const point = equipmentRows.value.find(row => row.point.id === id)?.point ?? points.value.find(item => item.id === id)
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
  <div v-show="active" class="explorer material-atlas equipment-atlas">
    <aside v-show="compact || panelOpen" class="exploration-panel material-panel equipment-panel" :aria-label="t('gear.tab')">
      <slot v-if="!compact" name="drawer-top" />
      <header class="material-panel-heading">
        <h2>{{ t('gear.tab') }}</h2>
        <MapLandmarkMenu
          v-model="landmarkCategories" v-model:open="landmarkMenuOpen" game="botw"
          :categories="availableLandmarkCategories" :compact="compact"
        />
      </header>
      <EquipmentBrowser :mode="profile?.mode ?? mode ?? 'normal'" :active="active" :selected="detailOpen ? selected : ''" @rows="onEquipmentRows" @select="select($event, true)" />
    </aside>
    <PointDetail
      v-model:open="detailOpen" game="botw" :row="current" :profile-id="profile?.id" :children="children"
      :show-completion="Boolean(current && !current.point.equipmentSource && current.point.category !== 'landmark')"
      :busy="creatingProfile || saving.size > 0" @toggle-complete="toggleCompletion" @set-shrine-state="setShrineState"
    />
  </div>
</template>
