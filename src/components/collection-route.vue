<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint, GameId, GameMode, MapLayer } from '@/domain/game'
import type { SaveProfile } from '@/storage/profiles'
import { useLocalStorage, useMediaQuery } from '@vueuse/core'
import * as L from 'leaflet'
import { SwitchRoot, SwitchThumb } from 'reka-ui'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import HeroPathPlayer from '@/components/hero-path-player.vue'
import MapLandmarkMenu from '@/components/map-landmark-menu.vue'
import MapLayerSwitch from '@/components/map-layer-switch.vue'
import PointDetail from '@/components/point-detail.vue'
import { useHeroPathPlayback } from '@/composables/hero-path-playback'
import { useMapCanvas } from '@/composables/map-canvas'
import { useMapCatalog } from '@/composables/map-catalog'
import { useRouteList } from '@/composables/route-list'
import { useStorageProtection } from '@/composables/storage-protection'
import { worldToMap } from '@/domain/coordinates'
import { shrineState } from '@/domain/exploration'
import { explorationIcons, pointIconName } from '@/games/category-icons'
import { routeApproachGeometry } from '@/games/collection-route/geometry'
import { defaultRouteLandmarkCategories, routeLandmarkCategories, routeLandmarks } from '@/games/collection-route/landmarks'
import { routeLayerIndices, routeLayerLegs } from '@/games/collection-route/layers'
import { RouteLineLayer } from '@/games/collection-route/line-layer'
import { firstIncompleteIndex, routeDirectory, routeObjectives, routeResumeIndex } from '@/games/collection-route/objectives'
import { routeSearchIndex, searchRoute } from '@/games/collection-route/search'
import { taksaruApproach, taksaruCatalog, taksaruRouteItems, taksaruRows } from '@/games/collection-route/taksaru'
import { totkRoute, totkRouteCatalog } from '@/games/collection-route/totk'
import { routeBadgeLayout, routeMarkerGroups } from '@/games/collection-route/viewport'
import { HeroPathLayer } from '@/games/hero-path-layer'
import { KorokPathLayer } from '@/games/korok-path-layer'
import { LandmarkLayer } from '@/games/landmark-layer'
import { centerMapPoint, mapFocusPadding } from '@/games/map-focus'
import { mapMarkerSvg } from '@/games/map-marker'
import { tr as t } from '@/modules/i18n'
import { db, updateProfileView } from '@/storage/profiles'

const props = defineProps<{ profile?: SaveProfile, game?: GameId, mode?: GameMode, active: boolean }>()
const game = computed(() => props.game ?? 'botw')
const layer = defineModel<MapLayer>('layer', { default: 'surface' })
const activeLayer = computed(() => game.value === 'totk' ? layer.value : 'surface')
const mapCanvas = useMapCanvas()
const { catalog, points: catalogPoints, rows: catalogRows, localize, loading, error: catalogError, saving, creatingProfile, toggleCompletion, setShrineState } = useMapCatalog()
const profile = computed(() => props.profile)
const panel = ref<HTMLElement>()
const stops = ref<HTMLElement>()
const search = ref('')
const selected = ref(0)
const detailOpen = ref(false)
const inspectedId = ref<string>()
const landmarkMenuOpen = ref(false)
const landmarkCategories = useLocalStorage<string[]>('zelda-notes:route-landmarks', [...defaultRouteLandmarkCategories])
const compact = useMediaQuery('(max-width: 760px)')
const panelOpen = defineModel<boolean>('panelOpen', { default: true })
const panelCollapsed = computed(() => !compact.value && !panelOpen.value)
const showControls = ref(false)
const lineVisible = ref(true)
const showCompleted = useLocalStorage('zelda-notes:route-show-completed', false)
// Playback follows the full walkthrough without changing the saved filter.
const includeCompleted = computed(() => showControls.value || showCompleted.value)
const busy = computed(() => creatingProfile.value || saving.size > 0)
const positionError = ref(false)
const protection = useStorageProtection()
const positionReady = ref(!props.profile)
const error = computed(() => Boolean(catalogError.value) || positionError.value)
const byId = computed(() => new Map(catalog.value.map(point => [point.id, point])))
const localizedById = computed(() => new Map(catalogPoints.value.map(point => [point.id, point])))
const activeCatalog = computed(() => catalog.value.filter(point => !point.mode || point.mode === (profile.value?.mode ?? props.mode)))
const objectives = computed(() => routeObjectives(game.value === 'totk' ? totkRoute.items : taksaruRouteItems(), game.value === 'totk' ? totkRouteCatalog(activeCatalog.value) : taksaruCatalog(activeCatalog.value), profile.value?.mode ?? props.mode))
const points = computed(() => objectives.value.map(({ point }) => {
  const base = localizedById.value.get(point.id)
  if (!base)
    return localize(point)
  if (point.region !== base.region)
    return localize(point)
  if (point.layer !== base.layer)
    return { ...base, guide: point.guide, layer: point.layer }
  return point.guide !== base.guide ? { ...base, guide: point.guide } : base
}))
const routePointIds = computed(() => new Set(points.value.map(point => point.id)))
const searchIndex = computed(() => routeSearchIndex(points.value))
const searching = computed(() => !!search.value.trim())
const rows = computed(() => taksaruRows(points.value, catalogRows.value))
const directory = computed(() => routeDirectory(rows.value, includeCompleted.value))
const listPoints = computed(() => directory.value.indices.map(i => points.value[i]))
const listPosition = computed(() => directory.value.positions.get(selected.value) ?? -1)
const searchMatches = computed(() => searching.value ? searchRoute(searchIndex.value, search.value).filter(i => directory.value.positions.has(i)) : [])
const matchPosition = computed(() => searchMatches.value.indexOf(selected.value))
const routeList = useRouteList(stops, () => listPoints.value, () => compact.value)
const firstIncomplete = computed(() => firstIncompleteIndex(rows.value))
const visibleRows = computed(() => routeList.indices.value.map((position) => {
  const index = directory.value.indices[position]
  return { row: rows.value[index], position, index }
}))
const current = computed(() => listPosition.value < 0 ? undefined : rows.value[selected.value])
const detailRow = computed(() => inspectedId.value ? catalogRows.value.find(row => row.point.id === inspectedId.value) : current.value)
const videoGuide = computed(() => undefined)
const availableLandmarkCategories = computed(() => routeLandmarkCategories(catalogRows.value, routePointIds.value, activeLayer.value))
const landmarks = computed(() => routeLandmarks(catalogRows.value, landmarkCategories.value, routePointIds.value, activeLayer.value))
const lastStep = computed(() => listPosition.value === listPoints.value.length - 1)
const nextLabel = computed(() => t(current.value?.status === 'complete' ? 'route.next' : lastStep.value ? 'point.mark-complete' : 'route.complete-next'))
const children = computed(() => detailRow.value ? catalogRows.value.filter(row => row.point.parentId === detailRow.value?.point.id) : [])
const completed = computed(() => directory.value.completed)
const pointPosition = (point: CatalogPoint): [number, number] => (point.at ?? byId.value.get(point.parentId ?? '')?.at ?? [0, 0]) as [number, number]
const anchors = computed(() => objectives.value.map(({ point }) => point.korokPath?.points.at(-1) ?? pointPosition(point)))
const approaches = computed(() => new Map(objectives.value.flatMap(({ point }, index) => {
  const path = point.korokPath?.points.slice(0, -1) ?? []
  return path.length ? [[index, path] as const] : []
})))
const warps = computed(() => new Map(objectives.value.flatMap(({ point }, index) => {
  const [origin] = game.value === 'botw' ? taksaruApproach(point.id, byId.value) : []
  return origin ? [[index, origin] as const] : []
})))
const pixelsPerUnit = ref(1)
const mapIndices = computed(() => routeLayerIndices(points.value, directory.value.indices, activeLayer.value))
const markerGroups = computed(() => routeMarkerGroups(anchors.value, mapIndices.value, pixelsPerUnit.value < 1 ? selected.value : -1, pixelsPerUnit.value))
const puzzleRows = computed(() => mapIndices.value.filter(i => points.value[i].korokPath).map(i => rows.value[i]))
const jumps = computed(() => new Set(objectives.value.flatMap((item, index) => item.jumpBefore || (index > 0 && item.point.layer !== objectives.value[index - 1].point.layer) ? [index] : [])))
const geometryData = computed(() => routeApproachGeometry(anchors.value, jumps.value, approaches.value, warps.value))
const geometry = computed(() => geometryData.value.legs)
const layerGeometry = computed(() => routeLayerLegs(points.value, geometry.value, activeLayer.value))
const playbackData = computed(() => geometryData.value.playback())
const path = computed(() => showControls.value ? { segments: playbackData.value.segments } : undefined)
const offsets = computed(() => showControls.value ? playbackData.value.offsets : [])
const playback = useHeroPathPlayback(() => path.value, () => props.active && showControls.value)
const { progress, playing, direction, speed } = playback
let trail: HeroPathLayer | undefined
let korokPathLayer: KorokPathLayer | undefined
const outline = new RouteLineLayer()
const markers = L.layerGroup()
const markerCache = new Map<number, { marker: L.Marker, content: string }>()
let landmarkLayer: LandmarkLayer | undefined
let initializedCamera = false

function padding() {
  const host = mapCanvas.host.value!
  const viewport = host.getBoundingClientRect()
  return mapFocusPadding(viewport, {
    left: compact.value || panelCollapsed.value ? undefined : panel.value?.getBoundingClientRect(),
    right: compact.value ? undefined : document.querySelector('.point-detail:not(.point-detail-embedded)')?.getBoundingClientRect(),
    top: document.querySelector('.app-header')?.getBoundingClientRect(),
    bottom: compact.value ? panel.value?.getBoundingClientRect() : undefined,
  })
}

let savedPointId: string | undefined
let pendingScroll = false
let beforePlayback = 0

// The panel is keyed by profile, except when the first manual mark creates one.
async function loadPosition(profileId: string) {
  try {
    savedPointId = (await db.views.get(profileId))?.routePointId
  }
  catch {
    positionError.value = true
    protection.failed()
  }
  finally {
    positionReady.value = true
  }
}
if (props.profile)
  void loadPosition(props.profile.id)

async function rememberPosition() {
  const profileId = profile.value?.id
  const routePointId = current.value?.point.id
  if (!profileId || !routePointId)
    return
  try {
    await updateProfileView(profileId, { routePointId })
    positionError.value = false
  }
  catch {
    positionError.value = true
    protection.failed()
  }
}

function scrollToSelection() {
  pendingScroll = !stops.value?.clientHeight
  if (!pendingScroll)
    routeList.scrollTo(listPosition.value, 'start')
}

function choose(index: number, source: 'navigation' | 'list' | 'map' = 'navigation') {
  if (!directory.value.positions.has(index))
    return
  inspectedId.value = undefined
  selected.value = index
  layer.value = points.value[index]?.layer ?? 'surface'
  if (showControls.value)
    beforePlayback = index
  void rememberPosition()
  if (source !== 'navigation')
    detailOpen.value = true
  playback.pause()
  drawPoints()
  nextTick(() => {
    const point = points.value[index]
    const map = mapCanvas.map.value
    if (props.active && point && map && mapCanvas.host.value && (source !== 'map' || point.korokPath))
      centerMapPoint(map, anchors.value[index], padding(), point.korokPath)
    if (source !== 'list')
      scrollToSelection()
  })
}

function moveStep(delta: number) {
  choose(directory.value.indices[listPosition.value + delta])
}

function locateMatch(direction: number) {
  const matches = searchMatches.value
  if (!matches.length)
    return
  const index = matchPosition.value < 0 ? direction > 0 ? 0 : matches.length - 1 : (matchPosition.value + direction + matches.length) % matches.length
  choose(matches[index])
}

function searchKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229)
    return
  if (event.key === 'Enter') {
    event.preventDefault()
    locateMatch(event.shiftKey ? -1 : 1)
  }
  else if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    search.value = ''
  }
}

watch([search, showCompleted], () => {
  const matches = searchMatches.value
  if (matches.length && props.active)
    choose(matches[0])
})

function inspectLandmark(id: string) {
  inspectedId.value = id
  detailOpen.value = true
  landmarkMenuOpen.value = false
  playback.pause()
  drawLandmarks()
}

async function toggle(row: ProgressRow | undefined) {
  if (!row || busy.value)
    return
  return await toggleCompletion(row)
}

async function completeAndNext() {
  const index = selected.value
  const row = current.value
  if (!row || busy.value)
    return
  const profileId = row.status !== 'complete' ? await toggle(row) : profile.value?.id
  if (!profileId)
    return
  // In filtered mode the saved progress itself moves the selection.
  if (includeCompleted.value && selected.value === index && profile.value?.id === profileId && !lastStep.value)
    moveStep(1)
}

function drawMarkers() {
  const map = mapCanvas.map.value
  if (!map || !props.active)
    return
  const bounds = map.getBounds().pad(0.15)
  pixelsPerUnit.value = map.getZoomScale(map.getZoom(), 6)
  const visible = new Set<number>()
  const pins = markerGroups.value.flatMap(({ at, indices, cluster }) => {
    const active = indices.includes(selected.value)
    const position = worldToMap(at)
    if (!active && !bounds.contains(position))
      return []
    const { x, y } = map.latLngToContainerPoint(position)
    return [{ indices, cluster, active, position, center: [x, y] as [number, number] }]
  })
  pins.sort((a, b) => Number(b.active) - Number(a.active))
  const place = routeBadgeLayout(pins.map(pin => pin.center))
  for (const [pinIndex, { indices, cluster, active, position }] of pins.entries()) {
    const id = indices[0]
    visible.add(id)
    const cached = markerCache.get(id)
    const index = active ? selected.value : indices.find(i => !completed.value.has(i)) ?? id
    const complete = completed.value.has(index)
    const title = cluster ? t('route.cluster', { count: indices.length }) : indices.map(i => points.value[i].name).join(' · ')
    const label = cluster ? '' : stepLabel(indices, index, active, complete)
    const offset = cluster ? [0, 0] : place(pinIndex, 13 + label.length * 7)
    const content = [indices.join(','), index, title, active, complete, offset, shrineState(rows.value[index])].join('|')
    if (cached?.content === content) {
      if (!cached.marker.getLatLng().equals(position))
        cached.marker.setLatLng(position)
      continue
    }
    const icon = cluster
      ? L.divIcon({ className: 'map-cluster route-cluster', html: `<span>${indices.length}</span>`, iconSize: [30, 30] })
      : stepIcon(index, active, complete, label, offset)
    const marker = cached?.marker ?? L.marker(position)
    marker.options.title = title
    marker.setLatLng(position).setIcon(icon).setZIndexOffset(active ? 2000 : 0)
    marker.off('click').on('click', (event) => {
      L.DomEvent.stopPropagation(event)
      if (cluster) {
        const locations = indices.map(i => worldToMap(anchors.value[i]))
        map.fitBounds(locations, { ...padding(), maxZoom: Math.max(6, map.getZoom() + 2), animate: false })
      }
      else {
        choose(index, 'map')
      }
    })
    markerCache.set(id, { marker, content })
    if (!cached)
      marker.addTo(markers)
  }
  for (const [id, { marker }] of markerCache) {
    if (!visible.has(id)) {
      markers.removeLayer(marker)
      markerCache.delete(id)
    }
  }
}

function stepLabel(indices: number[], index: number, active: boolean, complete: boolean) {
  const digits = indices.map(i => i + 1)
  const contiguous = digits.at(-1)! - digits[0] === digits.length - 1
  const compactLabel = digits.length > 2 && contiguous ? `${digits[0]}–${digits.at(-1)}` : digits.join('/')
  return `${active ? index + 1 : compactLabel}${complete ? ' ✓' : ''}`
}

function stepIcon(index: number, active: boolean, complete: boolean, label: string, offset: number[]) {
  const point = points.value[index]
  const symbol = mapMarkerSvg(game.value, point, rows.value[index].status, rows.value[index].annotation?.discovered)
  const html = `<span class="ordered-marker-icon" data-shrine-state="${shrineState(rows.value[index]) ?? ''}">${symbol}</span><b class="ordered-marker-order" style="transform:translate(${offset[0]}px,${offset[1]}px)">${label}</b>`
  const className = `ordered-marker ${active ? 'active' : ''}  ${complete ? 'complete' : ''}`
  return L.divIcon({ className, html, iconSize: [30, 34], iconAnchor: [15, 17] })
}

function drawLandmarks() {
  if (!props.active)
    return
  landmarkLayer?.draw(landmarks.value, detailOpen.value ? inspectedId.value : undefined)
}

function drawPoints() {
  if (!props.active)
    return
  drawMarkers()
  drawLandmarks()
  korokPathLayer?.draw(puzzleRows.value, inspectedId.value ? undefined : current.value?.point.id)
}

function resetRoute() {
  trail?.remove()
  trail = undefined
  markers.clearLayers()
  markerCache.clear()
  outline.setRoute(layerGeometry.value)
}

function syncSelection() {
  if (!initializedCamera || loading.value || !props.active)
    return
  const index = directory.value.resolve(selected.value)
  if (index < 0) {
    if (!inspectedId.value)
      detailOpen.value = false
    return
  }
  if (index !== selected.value)
    choose(index)
}

function drawPlayback() {
  const map = mapCanvas.map.value
  if (!map || !props.active || !showControls.value) {
    trail?.remove()
    return
  }
  if (!trail)
    trail = new HeroPathLayer(playback.index.value)
  if (!map.hasLayer(trail))
    trail.addTo(map)
  trail.setPosition(playback.position.value)
}

function closePlayback() {
  playback.pause()
  showControls.value = false
  lineVisible.value = true
  selected.value = beforePlayback
  layer.value = points.value[selected.value]?.layer ?? 'surface'
  drawPoints()
  nextTick(scrollToSelection)
}

async function playRoute() {
  if (!showControls.value)
    beforePlayback = selected.value
  detailOpen.value = false
  showControls.value = true
  await nextTick()
  playback.seek(0)
  playback.play(1)
}

function initializeCameraIfNeeded() {
  const map = mapCanvas.map.value
  if (initializedCamera || loading.value || !positionReady.value || !props.active || !map || !rows.value.length)
    return false
  initializedCamera = true
  const resume = routeResumeIndex(rows.value, savedPointId)
  const index = directory.value.resolve(resume)
  selected.value = index < 0 ? resume : index
  layer.value = points.value[selected.value]?.layer ?? 'surface'
  const anchor = anchors.value[selected.value]
  if (anchor)
    map.setView(worldToMap(anchor), 6, { animate: false })
  nextTick(() => {
    const point = points.value[selected.value]
    if (props.active && point && mapCanvas.map.value && mapCanvas.host.value)
      centerMapPoint(mapCanvas.map.value, anchors.value[selected.value], padding(), point.korokPath)
    scrollToSelection()
    playback.seek(0)
  })
  return true
}

function syncActiveLayers() {
  const map = mapCanvas.map.value
  if (!map)
    return
  if (props.active) {
    const justInitialized = initializeCameraIfNeeded()
    syncSelection()
    map.on('moveend', drawPoints)
    outline.setProgress(completed.value, includeCompleted.value)
    if (lineVisible.value)
      outline.addTo(map)
    markers.addTo(map)
    landmarkLayer?.attach()
    drawPoints()
    drawPlayback()
    if (!justInitialized)
      nextTick(scrollToSelection)
  }
  else {
    map.off('moveend', drawPoints)
    outline.remove()
    markers.remove()
    landmarkLayer?.detach()
    korokPathLayer?.draw([])
    trail?.remove()
    playback.pause()
    detailOpen.value = false
    landmarkMenuOpen.value = false
  }
  mapCanvas.setHasPathControls(props.active && showControls.value)
}

watch(mapCanvas.map, (map, previous) => {
  previous?.off('moveend', drawPoints)
  outline.remove()
  markers.remove()
  trail?.remove()
  landmarkLayer?.destroy()
  korokPathLayer?.destroy()
  landmarkLayer = undefined
  korokPathLayer = undefined
  if (!map)
    return
  landmarkLayer = new LandmarkLayer(map, { game: game.value, pane: 'map-landmarks', zIndex: 480, onSelect: inspectLandmark })
  korokPathLayer = new KorokPathLayer(map, (id) => {
    const index = points.value.findIndex(point => point.id === id)
    if (index >= 0)
      choose(index, 'map')
  })
  resetRoute()
  syncActiveLayers()
}, { immediate: true })

watch(() => props.active, syncActiveLayers)
watch(() => props.profile?.id, (id, previous) => {
  if (id && !previous && props.active)
    void rememberPosition()
})
watch(geometry, resetRoute)
watch(layerGeometry, () => {
  outline.setRoute(layerGeometry.value)
  drawPoints()
})
watch(activeLayer, (value) => {
  if (detailOpen.value && detailRow.value && (detailRow.value.point.layer ?? 'surface') !== value)
    detailOpen.value = false
})
watch(landmarkCategories, drawPoints, { deep: true })
watch(panelOpen, (open) => {
  if (open && props.active && !compact.value)
    nextTick(scrollToSelection)
})
watch([stops, detailOpen, compact], () => {
  if (pendingScroll || props.active)
    nextTick(scrollToSelection)
})
watch(compact, () => nextTick(() => {
  const map = mapCanvas.map.value
  const point = points.value[selected.value]
  if (props.active && map && point && mapCanvas.host.value)
    centerMapPoint(map, anchors.value[selected.value], padding(), point.korokPath)
}))
watch(detailOpen, (open) => {
  if (!open)
    inspectedId.value = undefined
  drawLandmarks()
})
watch([rows, loading, positionReady, includeCompleted], () => {
  initializeCameraIfNeeded()
  syncSelection()
  outline.setProgress(completed.value, includeCompleted.value)
  drawPoints()
})
watch(includeCompleted, () => nextTick(scrollToSelection))
watch(lineVisible, (value) => {
  const map = mapCanvas.map.value
  if (map && props.active && value)
    outline.addTo(map)
  else
    outline.remove()
})
watch(showControls, () => {
  drawPlayback()
  mapCanvas.setHasPathControls(props.active && showControls.value)
})
watch(playback.position, () => {
  drawPlayback()
  if (!props.active || !showControls.value)
    return
  const next = offsets.value.findIndex(offset => offset >= playback.position.value)
  const index = next < 0 ? points.value.length - 1 : next
  if (selected.value !== index) {
    selected.value = index
    layer.value = points.value[index]?.layer ?? 'surface'
    drawPoints()
    nextTick(scrollToSelection)
  }
})
watch(playback.warp, value => trail?.setWarp(value))

onBeforeUnmount(() => {
  mapCanvas.map.value?.off('moveend', drawPoints)
  outline.remove()
  markers.remove()
  trail?.remove()
  korokPathLayer?.destroy()
  landmarkLayer?.destroy()
  mapCanvas.setHasPathControls(false)
})
</script>

<template>
  <section v-show="active" class="collection-route" :class="{ 'route-collapsed': panelCollapsed, 'route-searching': searching }" :aria-label="t('route.title')">
    <MapLayerSwitch v-if="active && game === 'totk'" v-model="layer" />
    <p v-if="loading || !positionReady" class="map-loading" role="status">
      {{ t('common.loading') }}
    </p>
    <aside v-else v-show="compact || panelOpen" ref="panel" class="route-panel" :class="{ 'route-panel-detail': compact && detailOpen }">
      <slot v-if="!compact" name="drawer-top" />
      <header v-if="compact && detailOpen" class="route-detail-heading">
        <button class="route-detail-back" :aria-label="t('mobile.back-to-list')" @click="detailOpen = false">
          <span class="i-lucide:arrow-left" aria-hidden="true" />{{ t('route.title') }}
        </button>
        <span>{{ inspectedId ? t('route.landmarks') : t('route.step', { current: selected + 1, total: rows.length }) }}</span>
      </header>
      <header v-else class="route-heading">
        <div class="route-heading-row">
          <h2>{{ t('route.title') }}</h2>
          <div class="route-tools">
            <button class="icon-button route-first-incomplete" :disabled="firstIncomplete < 0 || busy" :aria-label="t('route.first-incomplete')" :title="t('route.first-incomplete')" @click="choose(firstIncomplete)">
              <span class="i-lucide:list-start" aria-hidden="true" />
            </button>
            <MapLandmarkMenu v-model="landmarkCategories" v-model:open="landmarkMenuOpen" :game="game" :categories="availableLandmarkCategories" :compact="compact" :close-label="t('route.return')" />
            <button class="icon-button" :aria-label="t('route.play')" :title="t('route.play')" @click="playRoute">
              <span class="i-lucide:play" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div class="route-summary" role="status">
          <span><b>{{ completed.size }} / {{ rows.length }}</b> {{ t('route.done') }}</span>
          <span v-if="current">{{ t('route.step', { current: selected + 1, total: rows.length }) }}</span>
        </div>
        <div class="route-progress">
          <i :style="{ width: `${completed.size / Math.max(1, rows.length) * 100}%` }" />
        </div>
        <div class="route-filters">
          <label class="app-search route-search">
            <span class="i-lucide:search" aria-hidden="true" />
            <input v-model="search" name="route-search" autocomplete="off" spellcheck="false" :aria-label="t('route.search')" :placeholder="t('route.search-placeholder')" @keydown="searchKeydown">
            <button v-if="search" type="button" class="icon-button" :aria-label="t('explore.clear-search')" @click="search = ''">
              <span class="i-lucide:x" aria-hidden="true" />
            </button>
          </label>
          <label v-if="!showControls" class="filter-completed">
            <span>{{ t('explore.show-completed') }}</span>
            <SwitchRoot v-model="showCompleted" class="filter-completed-switch"><SwitchThumb class="filter-completed-thumb" /></SwitchRoot>
          </label>
        </div>
        <p v-if="searching && !searchMatches.length" class="route-search-empty" role="status">
          {{ t('route.search-no-results') }}
        </p>
      </header>
      <p v-if="error && !panelCollapsed" role="alert" class="error-message">
        {{ t('route.failure') }}
      </p>
      <PointDetail v-if="compact && detailOpen" v-model:open="detailOpen" :game="game" :row="detailRow" :profile-id="profile?.id" :children="children" :show-completion="false" :busy="busy" :video-guide="videoGuide" embedded @toggle-complete="toggle" @set-shrine-state="setShrineState" />
      <ol v-show="!panelCollapsed && (!compact || !detailOpen)" ref="stops" class="ordered-stops">
        <li v-if="!listPoints.length && rows.length" class="empty-results">
          {{ t('progress.all-complete') }}
        </li>
        <li role="presentation" aria-hidden="true" :style="{ height: `${routeList.window.value.top}px` }" />
        <li v-for="{ row, index, position } in visibleRows" :key="row.point.id" class="ordered-row" :class="{ selected: selected === index, completed: row.status === 'complete' }" :data-virtual-index="position" :data-point-id="row.point.id" :data-status="row.status" :aria-posinset="position + 1" :aria-setsize="listPoints.length" :aria-current="selected === index ? 'step' : undefined">
          <button class="ordered-point" @click="choose(index, 'list')">
            <span class="step-number">{{ index + 1 }}</span>
            <svg class="ordered-point-icon" :data-shrine-state="shrineState(row)" viewBox="0 0 24 24" aria-hidden="true" v-html="explorationIcons.icons[pointIconName(game, row.point)].body" />
            <span class="step-copy"><strong>{{ row.point.name }}</strong><small v-if="row.point.interior">{{ t(row.point.parentId === 'temple:FinalTrial' ? 'route.final-trial-chest' : row.point.parentId?.startsWith('temple:') ? 'route.divine-beast-chest' : 'route.shrine-chest') }}</small></span>
          </button>
          <button class="icon-button ordered-toggle completion-toggle" :data-complete="row.status === 'complete'" :disabled="busy" :title="row.status === 'complete' ? t('point.mark-incomplete') : t('point.mark-complete')" :aria-label="`${row.status === 'complete' ? t('point.mark-incomplete') : t('point.mark-complete')} · ${row.point.name}`" @click="toggle(row)">
            <span :class="row.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
          </button>
        </li>
        <li role="presentation" aria-hidden="true" :style="{ height: `${routeList.window.value.bottom}px` }" />
      </ol>
      <footer v-if="!panelCollapsed" class="route-navigation" :class="{ 'route-landmark-navigation': compact && detailOpen && inspectedId }">
        <template v-if="compact && detailOpen && inspectedId">
          <button class="button completion-toggle" :class="detailRow?.status === 'complete' ? 'secondary' : 'primary'" :data-complete="detailRow?.status === 'complete'" :disabled="busy" @click="toggle(detailRow)">
            <span :class="detailRow?.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
            {{ t(detailRow?.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete') }}
          </button>
        </template>
        <template v-else>
          <button class="button secondary" :disabled="busy || listPosition <= 0" @click="moveStep(-1)">
            <span class="i-lucide:arrow-left" aria-hidden="true" />{{ t('route.previous') }}
          </button>
          <div class="route-step-actions">
            <button v-if="compact && detailOpen" class="icon-button ordered-toggle completion-toggle" :data-complete="current?.status === 'complete'" :disabled="busy" :aria-label="t(current?.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')" :title="t(current?.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')" @click="toggle(current)">
              <span :class="current?.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
            </button>
            <button class="button primary route-next" :disabled="busy || !current || (lastStep && current.status === 'complete')" @click="completeAndNext">
              {{ nextLabel }}<span class="i-lucide:arrow-right" aria-hidden="true" />
            </button>
          </div>
        </template>
      </footer>
    </aside>
    <PointDetail v-if="!compact" v-model:open="detailOpen" :game="game" :row="detailRow" :profile-id="profile?.id" :children="children" show-completion :busy="busy" :video-guide="videoGuide" @toggle-complete="toggle" @set-shrine-state="setShrineState" />
    <HeroPathPlayer v-if="showControls && active" :progress="progress" :playing="playing" :direction="direction" :speed="speed" :points-visible="lineVisible" @play="playback.play($event)" @pause="playback.pause()" @seek="playback.seek($event)" @speed="speed = (speed + 1) % 3" @points="lineVisible = !lineVisible" @close="closePlayback" />
  </section>
</template>

<style>
.collection-route {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  color: var(--ink);
}
.route-panel,
.collection-route .hero-path-player,
.collection-route .map-loading {
  pointer-events: auto;
}
.route-panel {
  position: absolute;
  z-index: 25;
  top: 0;
  left: 0;
  bottom: 0;
  width: var(--panel-width, 336px);
  display: flex;
  flex-direction: column;
  border-right: 1px solid #c0b4832b;
  background: #1e2125f2;
  box-shadow: 4px 0 24px #080a0d55;
  backdrop-filter: blur(16px);
  overflow: hidden;
}
.route-heading {
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
}
.route-heading-row,
.route-summary,
.route-tools,
.route-navigation {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.route-heading h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
}
.route-tools {
  flex: none;
  gap: 4px;
}
.route-filters {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
}
.route-filters .filter-completed {
  flex: none;
  max-width: 44%;
}
.route-search {
  min-width: 0;
  flex: 1;
  margin: 0;
}
.route-search-empty {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 11px;
}
.route-tools .icon-button {
  width: 30px;
  height: 30px;
  min-width: 30px;
}
.route-summary {
  margin-top: 8px;
  color: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.route-summary b {
  color: var(--ink);
  font-weight: 500;
}
.route-progress {
  height: 3px;
  margin-top: 12px;
  border-radius: 2px;
  background: #5057506b;
  overflow: hidden;
}
.route-progress i {
  display: block;
  height: 100%;
  background: var(--gold);
}
.ordered-stops {
  flex: 1;
  min-height: 0;
  padding: 8px;
  margin: 0;
  list-style: none;
  overflow-y: auto;
  overflow-anchor: none;
}
.ordered-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 4px;
  margin-bottom: 3px;
  border: 1px solid transparent;
  border-radius: 7px;
}
.ordered-row.selected {
  border-color: #d2bd8a55;
  background: #d2bd8a13;
}
.ordered-point {
  display: flex;
  align-items: center;
  gap: 9px;
  flex: 1;
  min-width: 0;
  padding: 8px 4px;
  text-align: left;
  color: var(--ink);
  background: transparent;
  border-radius: 5px;
}
.collection-route .step-number {
  display: grid;
  place-items: center;
  flex: none;
  min-width: 24px;
  height: 24px;
  padding: 0 3px;
  border: 1px solid #626b6680;
  border-radius: 50%;
  color: var(--muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.collection-route .selected .step-number {
  color: #282b29;
  border-color: var(--gold);
  background: var(--gold);
}
.collection-route .step-copy {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  flex: 1;
  min-width: 0;
}
.collection-route .step-copy strong {
  display: block;
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.collection-route .step-copy small {
  display: block;
  color: var(--muted);
  font-size: 10px;
  line-height: 14px;
}
.ordered-point-icon {
  flex: none;
  width: 20px;
  height: 20px;
  color: var(--gold);
}
.ordered-toggle {
  flex: none;
  width: 30px;
  min-width: 30px;
  height: 30px;
  border: 1px solid var(--line);
  border-radius: 5px;
}
.ordered-row.completed .ordered-point {
  opacity: 0.5;
}
.route-navigation {
  padding: 10px 12px;
  border-top: 1px solid var(--line);
}
.route-navigation .button {
  min-height: 32px;
  padding: 4px 10px;
  font-size: 12px;
}
.route-step-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.route-landmark-navigation {
  justify-content: flex-end;
}
.ordered-marker {
  color: #d8bd7f;
  background: transparent !important;
}
.ordered-marker-icon > svg {
  width: 30px;
  height: 34px;
  overflow: visible;
  filter: drop-shadow(0 2px 3px #0006);
}
.ordered-marker-order {
  position: absolute;
  left: 21px;
  top: -8px;
  padding: 1px 5px;
  border: 1px solid #d2bd8a99;
  border-radius: 12px;
  background: #24282b;
  color: #eee3c4;
  white-space: nowrap;
  font-family: inherit;
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
}
.ordered-marker.complete {
  opacity: 0.5;
}
.ordered-marker.complete:has([data-shrine-state='complete']) {
  opacity: 1;
}
.ordered-row.completed:has([data-shrine-state='complete']) .ordered-point {
  opacity: 1;
}
.ordered-marker.active .ordered-marker-icon {
  display: block;
  border-radius: 50%;
  outline: 2px solid #f3dca0;
  outline-offset: 4px;
}
.ordered-marker.active .ordered-marker-order {
  background: #d2bd8a;
  color: #262a29;
}
.collection-route .hero-path-player {
  z-index: 30;
  bottom: 20px;
  left: calc(50% + var(--panel-width, 336px) / 2);
  width: min(460px, calc(100% - var(--panel-width, 336px) - 60px));
}
.collection-route.route-collapsed .hero-path-player {
  left: 50%;
  width: min(460px, calc(100% - 120px));
}
@media (max-width: 760px) {
  .route-searching .route-summary,
  .route-searching .route-progress {
    display: none;
  }
  .route-searching .route-filters {
    margin-top: 8px;
  }
  .route-search {
    height: 44px;
  }
  .route-search input {
    font-size: 16px;
  }
  .route-search .icon-button {
    width: 44px;
    min-width: 44px;
    height: 44px;
  }
  .route-panel {
    inset: auto 0 0;
    width: 100%;
    height: 46%;
    border-radius: 14px 14px 0 0;
    border: 0;
    border-top: 1px solid var(--line);
    box-shadow: 0 -4px 20px #0003;
    background: #202327;
  }
  .route-heading {
    padding: 10px 14px;
  }
  .route-heading h2 {
    font-size: 16px;
  }
  .route-tools .icon-button,
  .ordered-toggle {
    width: 36px;
    min-width: 36px;
    height: 36px;
  }
  .route-summary {
    margin-top: 4px;
    font-size: 12px;
  }
  .route-progress {
    margin-top: 8px;
  }
  .ordered-point {
    min-height: 42px;
  }
  .collection-route .step-copy strong {
    font-size: 14px;
    line-height: 20px;
  }
  .collection-route .step-copy small {
    font-size: 12px;
    line-height: 16px;
  }
  .route-navigation {
    padding: 8px 12px;
  }
  .route-detail-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex: none;
    padding: 8px 14px;
    border-bottom: 1px solid var(--line);
    color: var(--muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .route-detail-back {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    padding: 0;
    color: var(--ink);
    font-size: 14px;
    background: transparent;
  }
  .route-panel .point-detail-embedded {
    --detail-heading-background: #202327;
    position: static;
    flex: 1;
    min-height: 0;
    width: 100%;
    max-height: none;
    padding: 0;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    background: transparent;
    backdrop-filter: none;
  }
  .route-panel .point-detail-embedded .detail-header {
    align-items: center;
    gap: 12px;
  }
  .route-panel .point-detail-embedded .detail-header h2 {
    font-size: 18px;
  }
  .route-panel .point-detail-embedded .detail-meta {
    margin-top: 6px;
  }
  .route-panel .point-detail-embedded .detail-copy {
    margin-top: 10px;
  }
  .route-panel .point-detail-embedded .detail-main-actions {
    margin-top: 0;
    padding-top: 12px;
  }
  .route-panel .point-detail-embedded .shrine-chests {
    margin-top: 12px;
  }
  .collection-route .hero-path-player {
    left: 50%;
    bottom: calc(46% + 12px);
    width: min(420px, calc(100% - 24px));
  }
}
</style>
