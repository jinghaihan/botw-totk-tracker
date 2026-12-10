<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { GameId, MapLayer } from '@/domain/game'
import type { HeroPath } from '@/games/hero-path'
import * as L from 'leaflet'
import { useHeroPathPlayback } from '@/composables/hero-path-playback'
import { coordinateLabel, mapToWorld, tileUrl, worldToMap } from '@/domain/coordinates'
import { materialTimeRanges } from '@/domain/material'
import { pointCategoryLabel } from '@/games/catalog'
import { isExChest } from '@/games/chests'
import { HeroPathLayer } from '@/games/hero-path-layer'
import { KorokPathLayer } from '@/games/korok-path-layer'
import { LandmarkLayer } from '@/games/landmark-layer'
import { centerMapPoint, mapFocusPadding } from '@/games/map-focus'
import { mapMarkerSvg } from '@/games/map-marker'
import { attachMapWheelZoom } from '@/games/map-wheel-zoom'
import { materialMarkerSpec } from '@/games/material-marker'
import { tr as t } from '@/modules/i18n'
import HeroPathPlayer from './hero-path-player.vue'
import '@/assets/hero-path.css'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.css'

const props = defineProps<{ game: GameId, layer: MapLayer, rows: ProgressRow[], landmarks?: ProgressRow[], selectedId?: string, focus?: [number, number], focusFromList?: boolean, heroPath?: HeroPath, heroPathVisible?: boolean, active: boolean, panelOpen: boolean }>()
const emit = defineEmits<{ select: [id: string], playbackLayer: [layer: MapLayer] }>()
const host = ref<HTMLElement>()
const zoomHost = ref<HTMLElement>()
const tileError = ref(false)
const pointer = ref('')
let map: L.Map | undefined
let tiles: L.TileLayer | undefined
let backdrop: L.ImageOverlay | undefined
let marks: L.MarkerClusterGroup | undefined
const villageMarkers = L.layerGroup()
let landmarkLayer: LandmarkLayer | undefined
let observer: ResizeObserver | undefined
let alive = true
let focusMarker: L.CircleMarker | undefined
let trail: HeroPathLayer | undefined
let korokPathLayer: KorokPathLayer | undefined
let detachWheelZoom: (() => void) | undefined
const compact = useMediaQuery('(max-width: 760px)')
const pointsVisible = ref(true)
const controlsOpen = ref(false)
defineExpose({
  openControls() {
    controlsOpen.value = true
  },
})
const playback = useHeroPathPlayback(() => props.heroPath, () => props.active && !!props.heroPathVisible)
const { progress, playing, direction, speed } = playback

function drawHeroPath() {
  trail?.remove()
  if (!map || !props.heroPathVisible || !props.heroPath)
    return
  trail = new HeroPathLayer(playback.index.value).addTo(map)
  trail.setLayer(props.layer)
  trail.setPosition(playback.position.value)
}

function followPath(force = false) {
  const frame = playback.frame.value
  if (!map || !frame)
    return
  if (frame.layer !== props.layer)
    emit('playbackLayer', frame.layer)
  const at = map.latLngToContainerPoint(worldToMap(frame.at))
  const size = map.getSize()
  const left = compact.value || !props.panelOpen ? 24 : 365
  const right = size.x - 70
  const top = compact.value ? 85 : 90
  const bottom = size.y - (controlsOpen.value ? 100 : 50)
  if (force || at.x < left || at.x > right || at.y < top || at.y > bottom)
    map.panBy([at.x - (left + right) / 2, at.y - (top + bottom) / 2], { animate: false })
}
function play(direction: 1 | -1) {
  playback.play(direction)
  followPath(true)
}
function seek(percent: number) {
  playback.seek(percent)
  followPath(true)
}
function togglePathPoints() {
  pointsVisible.value = !pointsVisible.value
}

function base() {
  if (!map)
    return
  tileError.value = false
  tiles?.remove()
  backdrop?.remove()
  if (props.game === 'botw')
    backdrop = L.imageOverlay('https://objmap.zeldamods.org/game_files/maptex/base.png', [[-5000, -6000], [5000, 6000]], { pane: 'atlas-background', interactive: false }).addTo(map)
  tiles = L.tileLayer(tileUrl(props.game, props.layer), {
    minZoom: 2,
    maxZoom: 9,
    maxNativeZoom: 7,
    noWrap: true,
    bounds: [[-5000, -6000], [5000, 6000]],
    attribution: 'Map imagery © Nintendo · <a href="https://objmap.zeldamods.org/" target="_blank" rel="noopener">ZeldaMods</a>',
  }).on('tileerror', () => { tileError.value = true }).addTo(map)
}
function materialTooltip(row: ProgressRow) {
  const details = row.point.material!
  const place = row.point.regionLabel ? t('material.nearby', { name: row.point.regionLabel }) : row.point.name
  const parts = [place, t(`material.${details.location.kind}`)]
  const stock = details.location.stock?.[details.materialId]?.stock ?? 0
  if (stock > 0)
    parts.push(`${t('material.stock')} ${stock}`)
  else if (details.conditions?.invalidTimes.length)
    parts.push(materialTimeRanges(details.conditions.invalidTimes))
  return parts.join(' · ')
}
function drawLandmarks() {
  if (!landmarkLayer)
    return
  if (props.heroPathVisible && !pointsVisible.value) {
    landmarkLayer.clear()
    return
  }
  landmarkLayer.draw(props.landmarks ?? [], props.selectedId)
}
function markers() {
  if (!map || !marks)
    return
  marks.clearLayers()
  villageMarkers.clearLayers()
  const markers: L.Marker[] = []
  for (const row of props.rows) {
    if (!row.point.at)
      continue
    const material = row.point.material
    const title = material
      ? materialTooltip(row)
      : isExChest(props.game, row.point)
        ? `${row.point.name} · ${pointCategoryLabel(props.game, row.point)}`
        : row.point.name
    const village = row.point.category === 'village'
    const icon = document.createElement('span')
    const spec = material ? materialMarkerSpec(material.location.kind) : undefined
    if (spec)
      icon.innerHTML = spec.html
    else
      icon.innerHTML = mapMarkerSvg(props.game, row.point, row.status)
    const label = document.createElement('span')
    label.textContent = title
    if (village) {
      label.className = 'village-name'
      icon.append(label)
    }
    const selectedMaterial = Boolean(material && (props.selectedId ? props.selectedId === row.point.id : props.focus?.every((value, index) => value === row.point.at![index])))
    const marker = L.marker(worldToMap(row.point.at), {
      title,
      icon: L.divIcon({
        className: material ? `atlas-marker material-map-marker material-kind-${material.location.kind}${selectedMaterial ? ' selected' : ''}` : `atlas-marker ${row.status}`,
        html: icon,
        iconSize: spec ? spec.size : [24, 28],
        iconAnchor: spec ? spec.anchor : [12, 14],
        tooltipAnchor: [0, spec ? spec.tooltipOffset : -18],
      }),
    })
    if (!village)
      marker.bindTooltip(label, { direction: 'top' })
    marker.on('click', (event) => {
      L.DomEvent.stopPropagation(event)
      emit('select', row.point.id)
    })
    if (village || selectedMaterial)
      marker.setZIndexOffset(10000).addTo(villageMarkers)
    else
      markers.push(marker)
  }
  marks.addLayers(markers)
  updatePointVisibility()
  drawLandmarks()
}
function updatePointVisibility() {
  if (!map || !marks)
    return
  for (const layer of [marks, villageMarkers]) {
    if (props.heroPathVisible && !pointsVisible.value)
      layer.remove()
    else if (!map.hasLayer(layer))
      layer.addTo(map)
  }
}
function drawKorokPaths() {
  const selected = props.rows.find(row => row.point.at && props.focus && row.point.at.every((value, index) => value === props.focus![index]))
  korokPathLayer?.draw(props.heroPathVisible && !pointsVisible.value ? [] : props.rows, selected?.point.id)
}
function resetView() {
  map?.setView([0, 0], 3.5)
}
function updatePanBounds() {
  if (!map || !host.value)
    return
  const viewport = host.value.getBoundingClientRect()
  const panel = !compact.value && props.panelOpen
    ? host.value.closest('.map-page')?.querySelector('.exploration-panel')?.getBoundingClientRect()
    : undefined
  const left = panel ? Math.max(24, panel.right - viewport.left + 24) : 24
  // Convert screen-space clearance at the current zoom so map edges can clear the sidebar.
  const northWest = map.project([5000, -6000]).subtract([left, 24])
  const southEast = map.project([-5000, 6000]).add([24, 24])
  map.setMaxBounds(L.latLngBounds(map.unproject(northWest), map.unproject(southEast)))
}
function locate() {
  focusMarker?.remove()
  if (!map || !props.focus || !host.value)
    return
  if (props.focusFromList) {
    const panel = host.value.closest('.map-page')?.querySelector('.exploration-panel')
    const detail = document.querySelector('.point-detail:not(.point-detail-embedded)')
    const padding = mapFocusPadding(host.value.getBoundingClientRect(), {
      left: !compact.value && props.panelOpen ? panel?.getBoundingClientRect() : undefined,
      right: compact.value ? undefined : detail?.getBoundingClientRect(),
      top: document.querySelector('.atlas-header')?.getBoundingClientRect(),
      bottom: compact.value ? detail?.getBoundingClientRect() : undefined,
    })
    const selected = props.rows.find(row => props.selectedId ? row.point.id === props.selectedId : row.point.at?.every((value, index) => value === props.focus![index]))
    if (selected?.point.material && map.getZoom() < 7)
      map.setZoom(7, { animate: false })
    centerMapPoint(map, props.focus, padding, selected?.point.korokPath?.points)
  }
  const selectedRow = props.rows.find(row => props.selectedId ? row.point.id === props.selectedId : row.point.at?.every((value, index) => value === props.focus![index]))
  const isLandmark = Boolean(props.selectedId && props.landmarks?.some(row => row.point.id === props.selectedId))
  if (!isLandmark) {
    const radius = selectedRow?.point.material?.location.kind === 'area' ? 21 : selectedRow?.point.material ? 14 : 15
    focusMarker = L.circleMarker(worldToMap(props.focus), { radius, color: '#e2cb8e', fillOpacity: 0, weight: 2, interactive: false }).addTo(map)
  }
  drawKorokPaths()
  drawLandmarks()
}
watch(() => [props.game, props.layer], base)
watch(() => props.rows, markers)
watch(() => props.rows, drawKorokPaths)
watch(() => [props.landmarks, props.selectedId], () => {
  if (props.rows.some(row => row.point.material))
    markers()
  else
    drawLandmarks()
})
watch(() => [props.heroPath, props.heroPathVisible], () => {
  if (!props.heroPathVisible)
    controlsOpen.value = false
  drawHeroPath()
  updatePointVisibility()
  drawKorokPaths()
})
watch(() => props.layer, layer => trail?.setLayer(layer))
watch(pointsVisible, () => {
  updatePointVisibility()
  drawKorokPaths()
})
watch(playback.position, (position) => {
  trail?.setPosition(position)
  if (props.active && props.heroPathVisible)
    followPath()
})
watch(playback.warp, warp => trail?.setWarp(warp))
watch(() => props.focus, () => nextTick(() => {
  if (props.rows.some(row => row.point.material))
    markers()
  locate()
}), { flush: 'post' })
watch(() => [props.panelOpen, compact.value], () => nextTick(updatePanBounds), { flush: 'post' })
onMounted(async () => {
  if (!host.value)
    return
  const global = window as unknown as { L: typeof L }
  if (!global.L?.markerClusterGroup) {
    global.L = { ...L }
    await import('leaflet.markercluster')
  }
  if (!alive)
    return
  const crs = { ...L.CRS.Simple, transformation: new L.Transformation(1 / 64, 93.75, -1 / 64, 78.125) }
  map = L.map(host.value, { crs, center: [0, 0], zoom: 3.5, zoomSnap: 0, zoomDelta: 1, zoomAnimation: false, scrollWheelZoom: false, minZoom: 2, maxZoom: 9, preferCanvas: true, zoomControl: false, maxBoundsViscosity: 0.8 })
  updatePanBounds()
  map.on('zoomend', updatePanBounds)
  map.on('moveend zoomend', drawKorokPaths)
  map.on('moveend zoomend', drawLandmarks)
  landmarkLayer = new LandmarkLayer(map, { game: props.game, pane: 'map-landmarks', zIndex: 480, onSelect: id => emit('select', id) })
  korokPathLayer = new KorokPathLayer(map, id => emit('select', id))
  detachWheelZoom = attachMapWheelZoom(map)
  map.createPane('atlas-background').style.zIndex = '150'
  const pathPane = map.createPane('hero-path')
  pathPane.style.zIndex = '350'
  pathPane.style.pointerEvents = 'none'
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>')
  const zoom = L.control.zoom({ position: 'bottomright' }).addTo(map).getContainer()
  if (zoom)
    zoomHost.value?.append(zoom)
  map.on('mousemove', (event) => {
    pointer.value = coordinateLabel(mapToWorld(event.latlng.lat, event.latlng.lng))
  })
  marks = global.L.markerClusterGroup({
    showCoverageOnHover: false,
    maxClusterRadius: 52,
    disableClusteringAtZoom: 7,
    animate: false,
    spiderfyOnMaxZoom: true,
    iconCreateFunction: cluster => L.divIcon({ className: 'atlas-cluster', html: `<span>${cluster.getChildCount()}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
  }).addTo(map)
  base()
  markers()
  drawKorokPaths()
  drawHeroPath()
  locate()
  observer = new ResizeObserver(() => {
    map?.invalidateSize()
    updatePanBounds()
  })
  observer.observe(host.value)
})
onBeforeUnmount(() => {
  alive = false
  observer?.disconnect()
  detachWheelZoom?.()
  landmarkLayer?.destroy()
  map?.remove()
})
</script>

<template>
  <div class="map-shell" :class="{ 'has-path-controls': controlsOpen && heroPathVisible && active, 'path-panel-open': panelOpen }">
    <div ref="host" class="world-map" role="region" :aria-label="t('map.accessible-name')" />
    <div v-if="tileError" class="map-banner tile-warning" role="status">
      {{ t('map.tiles-unavailable') }}<button @click="base">
        {{ t('map.retry-tiles') }}
      </button>
    </div>
    <div class="map-controls" role="group" :aria-label="t('map.title')">
      <div class="map-control-stack">
        <button class="map-reset icon-button" :aria-label="t('map.reset-view')" :title="t('map.reset-view')" @click="resetView">
          <span class="i-lucide:scan" aria-hidden="true" />
        </button>
        <div ref="zoomHost" class="map-zoom" />
      </div>
      <div v-if="pointer" class="map-coordinates" translate="no">
        {{ pointer }}
      </div>
    </div>
    <HeroPathPlayer
      v-if="controlsOpen && heroPathVisible && heroPath?.segments.length && active"
      :progress="progress" :playing="playing" :direction="direction" :speed="speed" :points-visible="pointsVisible"
      @play="play" @pause="playback.pause" @seek="seek" @speed="speed = (speed + 1) % 3" @points="togglePathPoints" @close="controlsOpen = false"
    />
  </div>
</template>
