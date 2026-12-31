<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint, GameId, GameMode, MapLayer } from '@/domain/game'
import type { SaveProfile } from '@/storage/profiles'
import { useEventListener, useLocalStorage, useMediaQuery, useTimeoutFn } from '@vueuse/core'
import * as L from 'leaflet'
import { PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger, SwitchRoot, SwitchThumb } from 'reka-ui'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import HeroPathPlayer from '@/components/hero-path-player.vue'
import MapLandmarkMenu from '@/components/map-landmark-menu.vue'
import MapLayerSwitch from '@/components/map-layer-switch.vue'
import PointDetail from '@/components/point-detail.vue'
import { compactLayout, sidePanelLayout } from '@/composables/compact-layout'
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
import { centerMapPoint, drawerFocusPadding, mapFocusCenter, mapFocusPadding } from '@/games/map-focus'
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
const searchOpen = ref(false)
const searchInput = ref<HTMLInputElement>()
const searchToggle = ref<HTMLButtonElement>()

function expandSearch(open: boolean) {
  searchOpen.value = open
  if (!open)
    search.value = ''
  nextTick(() => (open ? searchInput : searchToggle).value?.focus())
}
const lastMark = ref<{ profileId: string, index: number, id: string, follow: boolean }>()
const selected = ref(0)
const detailOpen = ref(false)
const inspectedId = ref<string>()
const landmarkMenuOpen = ref(false)
const landmarkCategories = useLocalStorage<string[]>('zelda-notes:route-landmarks', [...defaultRouteLandmarkCategories])
const compact = useMediaQuery(compactLayout)
const sidePanel = useMediaQuery(sidePanelLayout)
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
  if (compact.value)
    return drawerFocusPadding(host, panel.value, sidePanel.value)
  return mapFocusPadding(host.getBoundingClientRect(), {
    left: panelCollapsed.value ? undefined : panel.value?.getBoundingClientRect(),
    right: document.querySelector('.point-detail:not(.point-detail-embedded)')?.getBoundingClientRect(),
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

function choose(index: number, source: 'navigation' | 'list' | 'map' | 'progress' = 'navigation') {
  if (!directory.value.positions.has(index))
    return
  if (lastMark.value && source !== 'progress')
    lastMark.value.follow = false
  inspectedId.value = undefined
  selected.value = index
  layer.value = points.value[index]?.layer ?? 'surface'
  if (showControls.value)
    beforePlayback = index
  void rememberPosition()
  if (source === 'map' || source === 'list')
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
    if (compact.value)
      expandSearch(false)
    else
      search.value = ''
  }
}

// Keep arrow keys available for the map, menus, sliders and text editing.
useEventListener(window, 'keydown', (event) => {
  if (!props.active || compact.value || showControls.value || inspectedId.value || busy.value || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    return
  const target = event.target
  if (!(target instanceof HTMLElement) || target.closest('input, textarea, select, [contenteditable], [role="menu"], [role="listbox"], [role="slider"], [role="switch"], .leaflet-container') || document.querySelector('[role="dialog"]:not(.point-detail), [role="menu"], [role="listbox"]'))
    return
  if (event.key === '/') {
    event.preventDefault()
    panelOpen.value = true
    nextTick(() => searchInput.value?.select())
    return
  }
  if (panelCollapsed.value || (target !== document.body && !target.closest('.ordered-stops, .route-navigation, .point-detail')))
    return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    moveStep(event.key === 'ArrowDown' ? 1 : -1)
    if (target.closest('.ordered-stops'))
      nextTick(() => stops.value?.querySelector<HTMLButtonElement>('.selected .ordered-point')?.focus({ preventScroll: true }))
  }
  else if (event.code === 'Space' && !target.closest('button, a, [role="button"]')) {
    event.preventDefault()
    if (!event.repeat)
      void completeAndNext()
  }
})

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

const undoRow = computed(() => {
  const mark = lastMark.value
  if (!mark || mark.profileId !== profile.value?.id || includeCompleted.value)
    return undefined
  const row = rows.value[mark.index]
  return row?.point.id === mark.id && row.status === 'complete' ? row : undefined
})
const undoTimer = useTimeoutFn(() => lastMark.value = undefined, 5000, { immediate: false })
watch([() => props.active, includeCompleted], () => lastMark.value = undefined)

async function undoMark() {
  const mark = lastMark.value
  const row = undoRow.value
  if (!mark || !row || busy.value)
    return
  const previous = selected.value
  if (await toggleCompletion(row)) {
    lastMark.value = undefined
    if (mark.follow && previous === selected.value && !inspectedId.value && props.active)
      choose(mark.index)
  }
}

async function toggle(row: ProgressRow | undefined) {
  if (!row || busy.value)
    return
  const index = rows.value.indexOf(row)
  const follow = index === selected.value
  const profileId = await toggleCompletion(row)
  if (profileId && index >= 0 && props.active && !includeCompleted.value && row.status !== 'complete') {
    lastMark.value = { profileId, index, id: row.point.id, follow }
    undoTimer.start()
  }
  return profileId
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
  const compactLabel = digits.length > 2 && contiguous
    ? `${digits[0]}–${digits.at(-1)}`
    : digits.length > 3 ? `${index + 1} +${digits.length - 1}` : digits.join('/')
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
    choose(index, 'progress')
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
  }, true)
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
watch([compact, sidePanel, detailOpen], () => nextTick(() => {
  const map = mapCanvas.map.value
  const point = points.value[selected.value]
  if (props.active && !inspectedId.value && map && point && mapCanvas.host.value)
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

  // Keep the same map location in view as the player opens and closes.
  const map = mapCanvas.map.value
  if (!compact.value || !props.active || !map || !mapCanvas.host.value)
    return
  const visibleCenter = () => {
    const size = map.getSize()
    return mapFocusCenter([size.x, size.y], padding())
  }
  const [x, y] = visibleCenter()
  nextTick(() => {
    if (!props.active || !mapCanvas.host.value || map !== mapCanvas.map.value)
      return
    const [nextX, nextY] = visibleCenter()
    map.panBy([Math.round(x - nextX), Math.round(y - nextY)], { animate: false })
  })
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
  <section v-show="active" class="collection-route" :class="{ 'route-collapsed': panelCollapsed, 'route-reading': active && compact && detailOpen }" :aria-label="t('route.title')">
    <MapLayerSwitch v-if="active && game === 'totk'" v-model="layer" />
    <p v-if="loading || !positionReady" class="map-loading" role="status">
      {{ t('common.loading') }}
    </p>
    <div v-if="undoRow && lastMark" class="route-undo" role="status">
      <span>{{ lastMark.index + 1 }} · {{ t('route.done') }}</span>
      <button :disabled="busy" @click="undoMark">
        <span class="i-lucide:undo-2" aria-hidden="true" />{{ t('route.undo') }}
      </button>
    </div>
    <aside v-if="!loading && positionReady" v-show="compact || panelOpen" ref="panel" class="route-panel" :class="{ 'route-panel-detail': compact && detailOpen }">
      <slot v-if="!compact" name="drawer-top" />
      <header v-if="!compact || !detailOpen" class="route-heading">
        <div v-if="!compact || !searchOpen" class="route-heading-row">
          <h2 v-if="!compact">
            {{ t('route.title') }}
          </h2>
          <div v-else class="route-count" role="status">
            <b>{{ completed.size }} / {{ rows.length }}</b>
            <span>{{ t('route.done') }}</span>
          </div>
          <div class="route-tools">
            <button v-if="compact" ref="searchToggle" class="icon-button" :aria-label="t('route.search')" @click="expandSearch(true)">
              <span class="i-lucide:search" aria-hidden="true" />
            </button>
            <PopoverRoot v-if="compact">
              <PopoverTrigger class="icon-button route-more" :aria-label="t('mobile.more')">
                <span class="i-lucide:ellipsis" aria-hidden="true" />
              </PopoverTrigger>
              <PopoverPortal>
                <PopoverContent class="route-options" align="end" :side-offset="4" :collision-padding="10" :aria-label="t('route.title')">
                  <label v-if="!showControls" class="filter-completed">
                    <span>{{ t('explore.show-completed') }}</span>
                    <SwitchRoot v-model="showCompleted" class="filter-completed-switch"><SwitchThumb class="filter-completed-thumb" /></SwitchRoot>
                  </label>
                  <PopoverClose :aria-label="t('route.first-incomplete')" :disabled="firstIncomplete < 0 || busy" @click="choose(firstIncomplete)">
                    <span class="i-lucide:list-start" aria-hidden="true" />{{ t('route.first-incomplete-short') }}
                  </PopoverClose>
                  <PopoverClose @click="landmarkMenuOpen = true">
                    <span class="i-lucide:layers" aria-hidden="true" />{{ t('route.landmarks') }}
                  </PopoverClose>
                  <PopoverClose @click="playRoute">
                    <span class="i-lucide:play" aria-hidden="true" />{{ t('route.play') }}
                  </PopoverClose>
                </PopoverContent>
              </PopoverPortal>
            </PopoverRoot>
            <button v-else class="icon-button route-first-incomplete" :disabled="firstIncomplete < 0 || busy" :aria-label="t('route.first-incomplete')" :title="t('route.first-incomplete')" @click="choose(firstIncomplete)">
              <span class="i-lucide:list-start" aria-hidden="true" />
            </button>
            <MapLandmarkMenu v-model="landmarkCategories" v-model:open="landmarkMenuOpen" :game="game" :categories="availableLandmarkCategories" :compact="compact" :hide-trigger="compact" :close-label="t('route.return')" />
            <button v-if="!compact" class="icon-button" :aria-label="t('route.play')" :title="t('route.play')" @click="playRoute">
              <span class="i-lucide:play" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div v-if="!compact" class="route-summary" role="status">
          <span><b>{{ completed.size }} / {{ rows.length }}</b> {{ t('route.done') }}</span>
          <span v-if="current">{{ t('route.step', { current: selected + 1, total: rows.length }) }}</span>
        </div>
        <div class="route-progress">
          <i :style="{ width: `${completed.size / Math.max(1, rows.length) * 100}%` }" />
        </div>
        <div v-if="!compact || searchOpen" class="route-filters">
          <label class="app-search route-search">
            <span class="i-lucide:search" aria-hidden="true" />
            <input ref="searchInput" v-model="search" aria-keyshortcuts="/" name="route-search" autocomplete="off" spellcheck="false" :aria-label="t('route.search')" :placeholder="t('route.search-placeholder')" @keydown="searchKeydown">
            <button v-if="search || compact" type="button" class="icon-button" :aria-label="t(search ? 'explore.clear-search' : 'point.close')" @click="search ? search = '' : expandSearch(false)">
              <span class="i-lucide:x" aria-hidden="true" />
            </button>
          </label>
          <label v-if="!compact && !showControls" class="filter-completed">
            <span>{{ t('explore.show-completed') }}</span>
            <SwitchRoot v-model="showCompleted" class="filter-completed-switch"><SwitchThumb class="filter-completed-thumb" /></SwitchRoot>
          </label>
        </div>
        <div v-if="searching && searchMatches.length > 1" class="route-matches">
          <output>{{ matchPosition + 1 }} / {{ searchMatches.length }}</output>
          <button class="icon-button" :aria-label="t('route.previous')" @click="locateMatch(-1)">
            <span class="i-lucide:chevron-up" aria-hidden="true" />
          </button>
          <button class="icon-button" :aria-label="t('route.next')" @click="locateMatch(1)">
            <span class="i-lucide:chevron-down" aria-hidden="true" />
          </button>
        </div>
        <p v-if="searching && !searchMatches.length" class="route-search-empty" role="status">
          {{ t('route.search-no-results') }}
        </p>
      </header>
      <p v-if="error && !panelCollapsed" role="alert" class="error-message">
        {{ t('route.failure') }}
      </p>
      <PointDetail v-if="compact && detailOpen" v-model:open="detailOpen" :game="game" :row="detailRow" :profile-id="profile?.id" :children="children" :show-completion="false" :busy="busy" :video-guide="videoGuide" embedded @toggle-complete="toggle" @set-shrine-state="setShrineState">
        <template #navigation>
          <button class="route-detail-back" :aria-label="t('mobile.back-to-list')" @click="detailOpen = false">
            <span class="i-lucide:arrow-left" aria-hidden="true" />{{ t('route.tab') }}
          </button>
          <span v-if="!inspectedId" :aria-label="t('route.step', { current: selected + 1, total: rows.length })">{{ selected + 1 }} / {{ rows.length }}</span>
        </template>
      </PointDetail>
      <ol v-show="!panelCollapsed && (!compact || !detailOpen)" ref="stops" class="ordered-stops">
        <li v-if="!listPoints.length && rows.length" class="empty-results">
          {{ t('progress.all-complete') }}
        </li>
        <li role="presentation" aria-hidden="true" :style="{ height: `${routeList.window.value.top}px` }" />
        <li v-for="{ row, index, position } in visibleRows" :key="row.point.id" class="ordered-row" :class="{ selected: selected === index, completed: row.status === 'complete' }" :data-virtual-index="position" :data-point-id="row.point.id" :data-status="row.status" :aria-posinset="position + 1" :aria-setsize="listPoints.length" :aria-current="selected === index ? 'step' : undefined">
          <button class="ordered-point" @click="choose(index, 'list')">
            <span class="step-number">{{ index + 1 }}</span>
            <svg class="ordered-point-icon" :data-shrine-state="shrineState(row)" viewBox="0 0 24 24" aria-hidden="true" v-html="explorationIcons.icons[pointIconName(game, row.point)].body" />
            <span class="step-copy">
              <strong>{{ row.point.name }}</strong>
              <small v-if="row.point.interior">{{ t(row.point.parentId === 'temple:FinalTrial' ? 'route.final-trial-chest' : row.point.parentId?.startsWith('temple:') ? 'route.divine-beast-chest' : 'route.shrine-chest') }}</small>
              <small v-else-if="row.point.category === 'korok' && row.point.detail">{{ row.point.detail }}</small>
            </span>
          </button>
          <button class="icon-button ordered-toggle completion-toggle" :aria-pressed="row.status === 'complete'" :data-complete="row.status === 'complete'" :disabled="busy" :title="row.status === 'complete' ? t('point.mark-incomplete') : t('point.mark-complete')" :aria-label="`${row.status === 'complete' ? t('point.mark-incomplete') : t('point.mark-complete')} · ${row.point.name}`" @click="toggle(row)">
            <span v-if="row.status === 'complete'" class="i-lucide:check" aria-hidden="true" />
          </button>
        </li>
        <li role="presentation" aria-hidden="true" :style="{ height: `${routeList.window.value.bottom}px` }" />
      </ol>
      <footer v-if="!panelCollapsed && (!compact || detailOpen)" class="route-navigation" :class="{ 'route-landmark-navigation': compact && detailOpen && inspectedId }">
        <template v-if="compact && detailOpen && inspectedId">
          <button class="button completion-toggle" :class="detailRow?.status === 'complete' ? 'secondary' : 'primary'" :data-complete="detailRow?.status === 'complete'" :disabled="busy" @click="toggle(detailRow)">
            <span :class="detailRow?.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
            {{ t(detailRow?.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete') }}
          </button>
        </template>
        <template v-else>
          <button class="button secondary route-previous" :aria-label="t('route.previous')" :disabled="busy || listPosition <= 0" @click="moveStep(-1)">
            <span class="i-lucide:arrow-left" aria-hidden="true" /><span class="previous-label">{{ t('route.previous') }}</span>
          </button>
          <div class="route-step-actions">
            <button v-if="compact && detailOpen && includeCompleted" class="icon-button ordered-toggle completion-toggle" :aria-pressed="current?.status === 'complete'" :data-complete="current?.status === 'complete'" :disabled="busy" :aria-label="t(current?.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')" :title="t(current?.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')" @click="toggle(current)">
              <span v-if="current?.status === 'complete'" class="i-lucide:check" aria-hidden="true" />
            </button>
            <button class="button primary route-next" aria-keyshortcuts="Space" :disabled="busy || !current || (lastStep && current.status === 'complete')" @click="completeAndNext">
              {{ nextLabel }}<span class="i-lucide:arrow-right" aria-hidden="true" />
            </button>
          </div>
        </template>
      </footer>
    </aside>
    <PointDetail v-if="!compact" v-model:open="detailOpen" :game="game" :row="detailRow" :profile-id="profile?.id" :children="children" :show-completion="!!inspectedId || !panelOpen" :busy="busy" :video-guide="videoGuide" @toggle-complete="toggle" @set-shrine-state="setShrineState" />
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
  padding: 10px 16px;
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
  margin-top: 10px;
}
.route-filters .filter-completed {
  flex: none;
  max-width: none;
  white-space: nowrap;
}
.route-search {
  min-width: 0;
  flex: 1;
  margin: 0;
}
.route-matches {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.route-matches output {
  margin-right: auto;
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
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.route-summary b {
  color: var(--ink);
  font-weight: 500;
}
.route-progress {
  height: 3px;
  margin-top: 10px;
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
  padding: 3px 6px;
  margin-bottom: 3px;
  border: 1px solid transparent;
  border-radius: 7px;
}
.ordered-row:not(.selected):hover {
  background: #ffffff08;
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
  padding: 0 4px;
  border: 1px solid #626b6680;
  border-radius: 14px;
  color: var(--muted);
  font-size: 11px;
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
  font-size: 13px;
  line-height: 18px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.collection-route .step-copy small {
  display: block;
  color: var(--muted);
  font-size: 11px;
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
  width: 32px;
  min-width: 32px;
  height: 32px;
}
.ordered-row.completed .ordered-point {
  opacity: 0.5;
}
.route-navigation {
  padding: 10px 12px;
  border-top: 1px solid var(--line);
}
.route-navigation .button {
  min-height: 36px;
  padding: 5px 12px;
  font-size: 13px;
}
.route-step-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.route-navigation .button {
  white-space: nowrap;
}
.route-panel {
  container-type: inline-size;
}
@container (min-width: 300px) {
  .route-step-actions {
    flex: 1;
    justify-content: flex-end;
  }
  .route-next {
    flex: 1;
    justify-content: center;
  }
}
@container (max-width: 290px) {
  .route-navigation {
    padding-inline: 8px;
  }
  .route-navigation .button {
    padding-inline: 6px;
    font-size: 12px;
  }
  .route-filters {
    flex-wrap: wrap;
    gap: 6px;
  }
  .route-filters .route-search {
    flex-basis: 100%;
  }
  .route-filters .filter-completed {
    width: 100%;
    justify-content: space-between;
  }
  .route-summary {
    font-size: 11px;
  }
  .route-heading {
    padding-inline: 10px;
  }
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
.route-undo {
  position: absolute;
  z-index: 28;
  bottom: 16px;
  left: calc(var(--panel-width, 336px) + 16px);
  display: flex;
  align-items: center;
  padding-left: 14px;
  gap: 8px;
  background: #202327fa;
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: 0 4px 16px #0004;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  pointer-events: auto;
}
.route-collapsed .route-undo {
  left: 16px;
}
.route-undo button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  background: transparent;
  color: var(--gold);
  padding: 0 12px;
}
@media (max-width: 760px), (pointer: coarse) and (max-height: 499px) {
  .route-undo {
    top: 10px;
    bottom: auto;
    left: 10px;
  }
  .route-count {
    display: flex;
    align-items: baseline;
    gap: 8px;
    color: var(--muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .route-count b {
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
  }
  .collection-route .step-copy {
    flex-flow: row wrap;
    align-items: baseline;
    justify-content: flex-start;
    column-gap: 8px;
  }
  .route-tools {
    gap: 0;
  }
  .route-filters {
    margin: 0;
  }
  .route-options {
    z-index: 80;
    width: max-content;
    min-width: min(200px, calc(100vw - 24px));
    max-width: calc(100vw - 24px);
    max-height: var(--reka-popover-content-available-height);
    overflow-y: auto;
    padding: 6px;
    background: #262a30;
    border: 1px solid var(--line);
    border-radius: 12px;
    box-shadow: 0 8px 32px #0006;
  }
  .route-options > button,
  .route-options .filter-completed {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 6px 10px;
    font-size: 14px;
    line-height: var(--icon-label-line-height);
    color: var(--ink);
    text-align: start;
    background: transparent;
  }
  .route-options .filter-completed {
    justify-content: space-between;
    border-bottom: 1px solid var(--line);
  }
  .route-options > button > span {
    flex: none;
    color: var(--gold);
    font-size: 17px;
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
    height: var(--sheet-height);
    border-radius: 14px 14px 0 0;
    border: 0;
    border-top: 1px solid var(--line);
    box-shadow: 0 -4px 20px #0003;
    background: #202327;
  }
  .route-heading {
    position: relative;
    padding: 3px 6px 6px 16px;
    border: 0;
  }
  .route-tools .icon-button,
  .route-matches .icon-button,
  .ordered-toggle {
    width: 44px;
    min-width: 44px;
    height: 44px;
  }
  .route-progress {
    position: absolute;
    inset: auto 0 0;
    margin: 0;
    border-radius: 0;
  }
  .ordered-point {
    min-height: 44px;
  }
  .ordered-row {
    padding-block: 2px;
  }
  .collection-route .step-copy strong {
    font-size: 14px;
    line-height: 20px;
  }
  .collection-route .step-copy small {
    font-size: 12px;
    line-height: 16px;
  }
  .route-panel.route-panel-detail {
    height: auto;
    max-height: var(--sheet-height);
  }
  .route-panel-detail .route-navigation {
    flex: none;
    padding: 4px 12px;
  }
  .route-navigation .button {
    min-height: 44px;
    font-size: 14px;
  }
  .route-next {
    justify-content: center;
    min-width: min(45vw, 176px);
  }
  .route-detail-heading {
    white-space: nowrap;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex: none;
    padding: 0 14px;
    border-bottom: 1px solid var(--line);
    color: var(--muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .route-detail-back {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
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
  .route-panel.route-panel-detail .point-detail-embedded {
    flex: 1 1 auto;
    padding-bottom: 8px;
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
  .route-detail-heading .detail-guide {
    margin: 0;
  }
  .route-panel .point-detail-embedded .shrine-chests {
    margin-top: 12px;
  }
  .collection-route .hero-path-player {
    inset-inline: 0;
    margin-inline: auto;
    transform: none;
    bottom: calc(var(--sheet-height) + 12px);
    width: min(420px, calc(100% - 24px));
  }
}
@media (max-width: 359px), (min-width: 560px) and (max-width: 680px) and (max-height: 499px) {
  .route-navigation .button {
    font-size: 13px;
    padding-inline: 8px;
  }
  .route-panel-detail .route-navigation {
    padding-inline: 8px;
    gap: 4px;
  }
  .route-panel-detail .route-previous {
    min-width: 44px;
    justify-content: center;
  }
  .route-previous .previous-label,
  .route-next > span {
    display: none;
  }
  .route-detail-heading {
    gap: 4px;
    padding-inline: 10px;
    white-space: nowrap;
  }
}
@media (min-width: 560px) and (max-height: 499px) and ((max-width: 760px) or (pointer: coarse)) {
  .collection-route .route-panel {
    max-height: none;
    width: var(--side-width);
    height: 100%;
    border-radius: 0;
  }
  .collection-route .hero-path-player,
  .route-undo {
    top: auto;
    left: calc(var(--side-width) + 8px);
    bottom: 8px;
  }
  .collection-route .hero-path-player {
    right: 8px;
    width: auto;
  }
  .route-next {
    min-width: 0;
  }
}
@media (min-width: 560px) and (max-width: 660px) and (max-height: 499px) {
  .collection-route .hero-path-player {
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0;
    padding: 2px 4px;
  }
  .collection-route .hero-path-timeline {
    order: -1;
    flex-basis: 100%;
    margin-block: -6px;
    z-index: 1;
  }
}
</style>
