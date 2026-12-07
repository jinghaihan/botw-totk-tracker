<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint, GameMode, PointAnnotation } from '@/domain/game'
import type { RouteBounds } from '@/games/collection-route/viewport'
import type { SaveProfile } from '@/storage/profiles'
import { useLocalStorage, useMediaQuery } from '@vueuse/core'
import { liveQuery } from 'dexie'
import * as L from 'leaflet'
import { DialogClose, DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, DialogTrigger, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import HeroPathPlayer from '@/components/hero-path-player.vue'
import PointDetail from '@/components/point-detail.vue'
import { useGameLabels } from '@/composables/game-labels'
import { useHeroPathPlayback } from '@/composables/hero-path-playback'
import { useRouteList } from '@/composables/route-list'
import { tileUrl, worldToMap } from '@/domain/coordinates'
import { resolveRows } from '@/domain/exploration'
import { categoryLabel } from '@/games/catalog'
import { categoryIcon, explorationIcons, pointIconName } from '@/games/category-icons'
import { routeApproachGeometry } from '@/games/collection-route/geometry'
import { defaultRouteLandmarkCategories, routeLandmarkCategories, routeLandmarks } from '@/games/collection-route/landmarks'
import { routeObjectives, routeResumeIndex } from '@/games/collection-route/objectives'
import { routeSearchIndex, searchRoute } from '@/games/collection-route/search'
import { taksaruApproach, taksaruCatalog, taksaruRouteItems, taksaruRows } from '@/games/collection-route/taksaru'
import { intersectsRouteBounds, routeBounds } from '@/games/collection-route/viewport'
import { HeroPathLayer } from '@/games/hero-path-layer'
import { KorokPathLayer } from '@/games/korok-path-layer'
import { centerMapPoint, mapFocusPadding } from '@/games/map-focus'
import { mapMarkerSvg } from '@/games/map-marker'
import { attachMapWheelZoom } from '@/games/map-wheel-zoom'
import { tr as t } from '@/modules/i18n'
import { createProfile, db, listAnnotations, putAnnotation } from '@/storage/profiles'
import 'leaflet/dist/leaflet.css'

const props = defineProps<{ profile?: SaveProfile, mode?: GameMode }>()
const emit = defineEmits<{ profileCreated: [profile: SaveProfile] }>()
const profile = computed(() => props.profile)
const gameLabels = useGameLabels('botw')
const host = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const stops = ref<HTMLElement>()
const search = ref('')
const catalog = shallowRef<CatalogPoint[]>([])
const annotations = shallowRef<PointAnnotation[]>([])
const selected = ref(0)
const detailOpen = ref(false)
const inspectedId = ref<string>()
const landmarkMenuOpen = ref(false)
const landmarkCategories = useLocalStorage<string[]>('wilds-atlas:route-landmarks', [...defaultRouteLandmarkCategories])
const compact = useMediaQuery('(max-width: 760px)')
const panelOpen = defineModel<boolean>('panelOpen', { default: true })
const panelCollapsed = computed(() => !compact.value && !panelOpen.value)
const showControls = ref(false)
const lineVisible = ref(true)
const busy = ref(false)
const loading = ref(true)
const error = ref(false)
const byId = computed(() => new Map(catalog.value.map(point => [point.id, point])))
const activeCatalog = computed(() => catalog.value.filter(point => !point.mode || point.mode === (profile.value?.mode ?? props.mode)))
const objectives = computed(() => routeObjectives(taksaruRouteItems(), taksaruCatalog(activeCatalog.value.map(gameLabels.localize)), profile.value?.mode ?? props.mode))
const points = computed(() => objectives.value.map(objective => gameLabels.localize(objective.point)))
const routePointIds = computed(() => new Set(points.value.map(point => point.id)))
const searchIndex = computed(() => routeSearchIndex(points.value))
const searching = computed(() => !!search.value.trim())
const searchMatches = computed(() => searching.value ? searchRoute(searchIndex.value, search.value) : [])
const matchPosition = computed(() => searchMatches.value.indexOf(selected.value))
const routeList = useRouteList(stops, () => points.value, () => compact.value)
const catalogRows = computed(() => resolveRows(profile.value?.snapshot, activeCatalog.value.map(gameLabels.localize), annotations.value))
const rows = computed(() => taksaruRows(points.value, catalogRows.value))
const visibleRows = computed(() => routeList.indices.value.map(index => ({ row: rows.value[index], index })))
const current = computed(() => rows.value[selected.value])
const detailRow = computed(() => inspectedId.value ? catalogRows.value.find(row => row.point.id === inspectedId.value) : current.value)
const videoGuide = computed(() => undefined)
const availableLandmarkCategories = computed(() => routeLandmarkCategories(catalogRows.value, routePointIds.value))
const landmarks = computed(() => routeLandmarks(catalogRows.value, landmarkCategories.value, routePointIds.value))
const landmarksEnabled = computed(() => availableLandmarkCategories.value.some(category => landmarkCategories.value.includes(category)))
const lastStep = computed(() => selected.value >= rows.value.length - 1)
const nextLabel = computed(() => t(current.value?.status === 'complete' ? 'route.next' : lastStep.value ? 'point.mark-complete' : 'route.complete-next'))
const children = computed(() => catalogRows.value.filter(row => row.point.parentId === detailRow.value?.point.id))
const done = computed(() => rows.value.filter(row => row.status === 'complete').length)
const name = (point: CatalogPoint) => point.name
const position = (point: CatalogPoint): [number, number] => (point.at ?? byId.value.get(point.parentId ?? '')?.at ?? [0, 0]) as [number, number]
const anchors = computed(() => objectives.value.map(({ point }) => point.korokPath?.points.at(-1) ?? position(point)))
const approaches = computed(() => new Map(objectives.value.flatMap(({ point }, index) => {
  const via = taksaruApproach(point.id, byId.value)
  const path = [...via, ...point.korokPath?.points.slice(0, -1) ?? []]
  return path.length ? [[index, path] as const] : []
})))
const markerGroups = computed(() => {
  const groups: { at: [number, number], indices: number[] }[] = []
  anchors.value.forEach((at, index) => {
    const group = groups.find(group => Math.hypot(group.at[0] - at[0], group.at[1] - at[1]) < 35)
    if (group)
      group.indices.push(index)
    else groups.push({ at, indices: [index] })
  })
  return groups
})
const jumps = computed(() => new Set(objectives.value.flatMap((item, index) => item.jumpBefore ? [index] : [])))
const geometryData = computed(() => routeApproachGeometry(anchors.value, jumps.value, approaches.value))
const geometry = computed(() => geometryData.value.legs)
const playbackData = computed(() => geometryData.value.playback())
const path = computed(() => showControls.value ? { segments: playbackData.value.segments } : undefined)
const offsets = computed(() => showControls.value ? playbackData.value.offsets : [])
const playback = useHeroPathPlayback(() => path.value, () => showControls.value)
const { progress, playing, direction, speed } = playback
let disposed = false
let map: L.Map | undefined
let trail: HeroPathLayer | undefined
let korokPathLayer: KorokPathLayer | undefined
const outline = L.layerGroup()
const routeLegs: { line: L.Polyline, bounds: RouteBounds }[] = []
let routeRenderer: L.SVG | undefined
const routeCompletion: boolean[] = []
let detach: (() => void) | undefined
let unsubscribe: (() => void) | undefined
const markers = L.layerGroup()
const markerCache = new Map<number, { marker: L.Marker, content: string }>()
const landmarkLayer = L.layerGroup()
const landmarkCache = new Map<string, { marker: L.Marker, content: string }>()
function padding() {
  const viewport = host.value!.getBoundingClientRect()
  return mapFocusPadding(viewport, {
    left: compact.value || panelCollapsed.value ? undefined : panel.value?.getBoundingClientRect(),
    right: compact.value ? undefined : document.querySelector('.point-detail:not(.point-detail-embedded)')?.getBoundingClientRect(),
    top: document.querySelector('.atlas-header')?.getBoundingClientRect(),
    bottom: compact.value ? panel.value?.getBoundingClientRect() : undefined,
  })
}
function choose(index: number, showDetail = false, recenter = true) {
  inspectedId.value = undefined
  selected.value = index
  if (showDetail)
    detailOpen.value = true
  playback.pause()
  drawPoints()
  nextTick(() => {
    const point = points.value[index]
    if (recenter && point && map)
      centerMapPoint(map, anchors.value[index], padding(), point.korokPath?.points)
    routeList.scrollTo(index)
  })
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
watch(searchMatches, (matches) => {
  if (matches.length)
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
  const id = profile.value?.id
  if (!row || busy.value)
    return
  busy.value = true
  error.value = false
  try {
    if (!id) {
      const created = await db.transaction('rw', [db.profiles, db.annotations], async () => {
        const created = await createProfile('botw', t('game.botw'), props.mode)
        await putAnnotation({ profileId: created.id, pointId: row.point.id, status: 'complete', updatedAt: new Date().toISOString() })
        return created
      })
      emit('profileCreated', created)
      await nextTick()
      if (profile.value?.id === created.id) {
        annotations.value = await listAnnotations(created.id)
        return created.id
      }
      return
    }
    const status = row.status === 'incomplete' ? 'complete' : row.automatic === 'complete' ? 'incomplete' : undefined
    await putAnnotation({ profileId: id, pointId: row.point.id, status, updatedAt: new Date().toISOString() })
    if (profile.value?.id === id) {
      annotations.value = await listAnnotations(id)
      return id
    }
  }
  catch {
    error.value = true
  }
  finally { busy.value = false }
}
async function completeAndNext() {
  const index = selected.value
  const row = current.value
  if (!row || busy.value)
    return
  const profileId = row.status !== 'complete' ? await toggle(row) : profile.value?.id
  if (!profileId)
    return
  if (selected.value === index && profile.value?.id === profileId && !lastStep.value)
    choose(index + 1)
}
watch(() => profile.value?.id, (id) => {
  unsubscribe?.()
  annotations.value = []
  if (!id)
    return
  const subscription = liveQuery(() => listAnnotations(id)).subscribe({
    next: (value) => { annotations.value = value },
    error: () => { error.value = true },
  })
  unsubscribe = () => subscription.unsubscribe()
}, { immediate: true })
function drawMarkers() {
  if (!map)
    return
  const bounds = map.getBounds().pad(0.15)
  markerGroups.value.forEach((group, groupId) => {
    const active = group.indices.includes(selected.value)
    const at = worldToMap(active ? anchors.value[selected.value] : group.at)
    const cached = markerCache.get(groupId)
    if (!active && !bounds.contains(at)) {
      if (cached && markers.hasLayer(cached.marker))
        markers.removeLayer(cached.marker)
      return
    }
    const index = active ? selected.value : group.indices.find(index => rows.value[index].status !== 'complete') ?? group.indices[0]
    const point = points.value[index]
    const completed = active ? rows.value[index].status === 'complete' : group.indices.every(index => rows.value[index].status === 'complete')
    const digits = group.indices.map(index => index + 1)
    const contiguous = digits.every((digit, index) => index === 0 || digit === digits[index - 1] + 1)
    const compact = digits.length > 2 && contiguous ? `${digits[0]}–${digits.at(-1)}` : digits.join('/')
    const body = explorationIcons.icons[pointIconName('botw', point)].body
    const html = `<span class="ordered-marker-icon"><svg viewBox="0 0 30 34"><path d="M15 1 28 8v16l-13 8L2 24V8Z" fill="#24282b" stroke="currentColor" stroke-width="1.5"/><g transform="translate(4.44 5.44) scale(.88)">${body}</g></svg></span><b class="ordered-marker-order">${active ? index + 1 : compact}${completed ? ' ✓' : ''}</b>`
    const className = `ordered-marker ${active ? 'active' : ''}  ${completed ? 'complete' : ''}`
    const title = group.indices.map(index => name(points.value[index])).join(' · ')
    const content = index + className + html + title
    if (cached?.content === content) {
      cached.marker.setLatLng(at)
      if (!markers.hasLayer(cached.marker))
        cached.marker.addTo(markers)
      return
    }
    const icon = L.divIcon({ className, html, iconSize: [30, 34], iconAnchor: [15, 17] })
    const marker = cached?.marker ?? L.marker(at)
    marker.setLatLng(at).setIcon(icon)
    marker.options.title = title
    const element = marker.getElement()
    if (element)
      element.title = title
    marker.off('click').on('click', () => choose(index, true, false))
    markerCache.set(groupId, { marker, content })
    if (!markers.hasLayer(marker))
      marker.addTo(markers)
  })
}
function drawLandmarks() {
  if (!map)
    return
  const bounds = map.getBounds().pad(0.15)
  const visible = landmarks.value.filter(row => bounds.contains(worldToMap(row.point.at!)))
  const visibleIds = new Set(visible.map(row => row.point.id))
  for (const [id, { marker }] of landmarkCache) {
    if (!visibleIds.has(id))
      landmarkLayer.removeLayer(marker)
  }
  for (const row of visible) {
    const { point, status } = row
    const selected = inspectedId.value === point.id && detailOpen.value
    const html = mapMarkerSvg('botw', point, status)
    const className = `atlas-marker route-landmark-marker ${status}${selected ? ' selected' : ''}`
    const content = className + html + point.name
    const cached = landmarkCache.get(point.id)
    if (cached?.content === content) {
      if (!landmarkLayer.hasLayer(cached.marker))
        cached.marker.addTo(landmarkLayer)
      const element = cached.marker.getElement()
      if (element)
        element.dataset.pointId = point.id
      continue
    }
    const marker = cached?.marker ?? L.marker(worldToMap(point.at!), { pane: 'route-landmarks' })
    marker.setIcon(L.divIcon({ className, html, iconSize: [24, 28], iconAnchor: [12, 14] }))
    marker.options.title = point.name
    const label = document.createElement('span')
    label.textContent = point.name
    marker.unbindTooltip().bindTooltip(label, { permanent: point.category === 'village', direction: point.category === 'village' ? 'right' : 'top', className: 'route-landmark-label' })
    marker.off('click').on('click', () => inspectLandmark(point.id))
    marker.addTo(landmarkLayer)
    const element = marker.getElement()
    if (element) {
      element.title = point.name
      element.dataset.pointId = point.id
    }
    landmarkCache.set(point.id, { marker, content })
  }
}
function drawPoints() {
  drawMarkers()
  drawLandmarks()
  korokPathLayer?.draw(rows.value, inspectedId.value ? undefined : current.value?.point.id)
}
watch(landmarkCategories, drawPoints, { deep: true })
watch(panelOpen, (open) => {
  if (open && !compact.value)
    nextTick(() => routeList.scrollTo(selected.value))
})
watch(detailOpen, (open) => {
  if (!open)
    inspectedId.value = undefined
  drawLandmarks()
})
function drawRoute() {
  if (!map)
    return
  trail?.remove()
  trail = undefined
  markers.clearLayers()
  markerCache.clear()
  outline.clearLayers()
  routeLegs.length = 0
  routeCompletion.length = 0
  for (const leg of geometry.value) {
    routeLegs.push({ line: L.polyline(leg.points.map(worldToMap), { renderer: routeRenderer, className: 'ordered-route-leg', color: '#94e8b0', weight: 3, opacity: 0.65, dashArray: '7 8', lineCap: 'round', lineJoin: 'round', smoothFactor: 0.2, interactive: false }), bounds: routeBounds(leg.points) })
  }
  selected.value = Math.min(selected.value, Math.max(0, points.value.length - 1))
  drawPoints()
  drawCompletion()
  drawVisibleRoute()
}
watch(geometry, drawRoute)
function drawVisibleRoute() {
  if (!map || !lineVisible.value)
    return
  const bounds = map.getBounds().pad(0.3)
  const viewport: RouteBounds = [bounds.getWest(), -bounds.getNorth(), bounds.getEast(), -bounds.getSouth()]
  let count = 0
  for (const { line, bounds } of routeLegs) {
    if (intersectsRouteBounds(viewport, bounds)) {
      count++
      if (!outline.hasLayer(line))
        outline.addLayer(line)
    }
    else if (outline.hasLayer(line)) {
      outline.removeLayer(line)
    }
  }
  if (host.value)
    host.value.dataset.visibleRouteLegs = String(count)
}
function drawCompletion() {
  geometry.value.forEach((leg, index) => {
    const complete = rows.value[leg.from]?.status === 'complete' && rows.value[leg.to]?.status === 'complete'
    if (routeCompletion[index] === complete)
      return
    routeCompletion[index] = complete
    const line = routeLegs[index]?.line
    line?.setStyle({ dashArray: complete ? '' : '7 8', opacity: complete ? 0.95 : 0.65 })
  })
}
function resize() {
  map?.invalidateSize()
  if (!inspectedId.value)
    choose(selected.value, false, false)
}
async function playRoute() {
  detailOpen.value = false
  showControls.value = true
  await nextTick()
  playback.seek(0)
  playback.play(1)
}
function drawPlayback() {
  if (!map || !showControls.value) {
    trail?.remove()
    return
  }
  if (!trail)
    trail = new HeroPathLayer(playback.index.value)
  if (!map.hasLayer(trail))
    trail.addTo(map)
  trail.setPosition(playback.position.value)
}
watch(playback.position, () => {
  drawPlayback()
  if (!showControls.value)
    return
  const next = offsets.value.findIndex(offset => offset >= playback.position.value)
  const index = next < 0 ? points.value.length - 1 : next
  if (selected.value !== index) {
    selected.value = index
    drawPoints()
  }
})
watch(playback.warp, value => trail?.setWarp(value))
watch(showControls, drawPlayback)
watch(rows, () => {
  drawPoints()
  drawCompletion()
})
watch(lineVisible, (value) => {
  if (map && value) {
    drawVisibleRoute()
    outline.addTo(map)
  }
  else {
    outline.remove()
  }
})
onMounted(async () => {
  try {
    const [data, records] = await Promise.all([fetch('/catalogs/botw.json').then(response => response.json()), props.profile ? listAnnotations(props.profile.id) : Promise.resolve([])])
    catalog.value = data
    annotations.value = records
  }
  catch {
    error.value = true
    loading.value = false
    return
  }
  if (disposed)
    return
  await nextTick()
  const crs = { ...L.CRS.Simple, transformation: new L.Transformation(1 / 64, 93.75, -1 / 64, 78.125) }
  map = L.map(host.value!, { crs, center: [-1750, -850], zoom: 6, zoomSnap: 0, zoomAnimation: false, scrollWheelZoom: false, minZoom: 2, maxZoom: 9, zoomControl: false })
  // Keep a drag buffer, and avoid adding or removing route layers on every frame.
  map.on('moveend', drawVisibleRoute)
  map.on('moveend', drawPoints)
  map.createPane('route-background').style.zIndex = '150'
  map.createPane('hero-path').style.zIndex = '450'
  map.createPane('route-lines').style.zIndex = '400'
  routeRenderer = L.svg({ pane: 'route-lines', padding: 0.3 }).addTo(map)
  map.createPane('route-landmarks').style.zIndex = '500'
  landmarkLayer.addTo(map)
  korokPathLayer = new KorokPathLayer(map, (id) => {
    const index = points.value.findIndex(point => point.id === id)
    if (index >= 0)
      choose(index, true, false)
  })
  L.imageOverlay('https://objmap.zeldamods.org/game_files/maptex/base.png', [[-5000, -6000], [5000, 6000]], { pane: 'route-background', interactive: false }).addTo(map)
  L.tileLayer(tileUrl('botw', 'surface'), { maxZoom: 9, maxNativeZoom: 7, noWrap: true, attribution: 'Map imagery © Nintendo · ZeldaMods' }).addTo(map)
  drawRoute()
  outline.addTo(map)
  drawCompletion()
  markers.addTo(map)
  detach = attachMapWheelZoom(map)
  selected.value = routeResumeIndex(rows.value)
  const point = points.value[selected.value]
  if (point)
    map.setView(worldToMap(position(point)), 6, { animate: false })
  loading.value = false
  await nextTick()
  choose(selected.value)
  playback.seek(0)
  window.addEventListener('resize', resize)
})
onBeforeUnmount(() => {
  disposed = true
  unsubscribe?.()
  detach?.()
  map?.remove()
  window.removeEventListener('resize', resize)
})
</script>

<template>
  <section class="collection-route" :class="{ 'route-collapsed': panelCollapsed, 'route-searching': searching }" :aria-label="t('route.title')">
    <div ref="host" class="route-map" />
    <p v-if="loading" class="map-loading" role="status">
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
            <PopoverRoot v-if="!compact" v-model:open="landmarkMenuOpen">
              <PopoverTrigger as-child>
                <button class="icon-button" :class="{ 'route-landmarks-enabled': landmarksEnabled }" :aria-label="t('route.landmarks')" :title="t('route.landmarks')">
                  <span class="i-lucide:layers" aria-hidden="true" />
                </button>
              </PopoverTrigger>
              <PopoverPortal>
                <PopoverContent class="route-landmark-menu" side="bottom" align="end" :side-offset="8" :collision-padding="12" :aria-label="t('route.landmarks')">
                  <h3>{{ t('route.landmarks') }}</h3>
                  <ToggleGroupRoot v-model="landmarkCategories" type="multiple" class="route-landmark-options" :aria-label="t('route.landmarks')">
                    <ToggleGroupItem v-for="category in availableLandmarkCategories" :key="category" :value="category" class="route-landmark-option">
                      <span :class="categoryIcon('botw', category)" aria-hidden="true" />
                      <span>{{ categoryLabel('botw', category) }}</span>
                      <span class="route-landmark-check i-lucide:check" aria-hidden="true" />
                    </ToggleGroupItem>
                  </ToggleGroupRoot>
                </PopoverContent>
              </PopoverPortal>
            </PopoverRoot>
            <DialogRoot v-else v-model:open="landmarkMenuOpen">
              <DialogTrigger as-child>
                <button class="icon-button" :class="{ 'route-landmarks-enabled': landmarksEnabled }" :aria-label="t('route.landmarks')">
                  <span class="i-lucide:layers" aria-hidden="true" />
                </button>
              </DialogTrigger>
              <DialogPortal>
                <DialogOverlay class="dialog-overlay mobile-sheet-overlay" />
                <DialogContent class="dialog-content mobile-sheet route-landmark-sheet" :aria-describedby="undefined">
                  <header class="mobile-sheet-heading">
                    <DialogTitle>{{ t('route.landmarks') }}</DialogTitle>
                    <DialogClose class="icon-button" :aria-label="t('route.return')">
                      <span class="i-lucide:x" aria-hidden="true" />
                    </DialogClose>
                  </header>
                  <div class="mobile-sheet-body">
                    <ToggleGroupRoot v-model="landmarkCategories" type="multiple" class="category-tiles" :aria-label="t('route.landmarks')">
                      <ToggleGroupItem v-for="category in availableLandmarkCategories" :key="category" :value="category">
                        <span class="category-symbol" :class="categoryIcon('botw', category)" aria-hidden="true" />
                        <strong>{{ categoryLabel('botw', category) }}</strong>
                      </ToggleGroupItem>
                    </ToggleGroupRoot>
                  </div>
                  <footer class="mobile-sheet-footer">
                    <DialogClose class="button primary">
                      {{ t('route.return') }}
                    </DialogClose>
                  </footer>
                </DialogContent>
              </DialogPortal>
            </DialogRoot>
            <button class="icon-button" :aria-label="t('route.play')" :title="t('route.play')" @click="playRoute">
              <span class="i-lucide:play" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div class="route-summary" role="status">
          <span><b>{{ done }} / {{ rows.length }}</b> {{ t('route.done') }}</span>
          <span>{{ t('route.step', { current: selected + 1, total: rows.length }) }}</span>
        </div>
        <div class="route-progress">
          <i :style="{ width: `${done / Math.max(1, rows.length) * 100}%` }" />
        </div>
        <label class="atlas-search route-search">
          <span class="i-lucide:search" aria-hidden="true" />
          <input v-model="search" name="route-search" autocomplete="off" spellcheck="false" :aria-label="t('route.search')" :placeholder="t('route.search-placeholder')" @keydown="searchKeydown">
          <button v-if="search" type="button" class="icon-button" :aria-label="t('explore.clear-search')" @click="search = ''">
            <span class="i-lucide:x" aria-hidden="true" />
          </button>
        </label>
        <div v-if="searching" class="route-search-navigation">
          <span role="status">{{ searchMatches.length ? `${matchPosition + 1} / ${searchMatches.length}` : t('route.search-no-results') }}</span>
          <div class="route-search-actions">
            <button type="button" class="icon-button" :disabled="!searchMatches.length" :aria-label="t('route.search-previous')" :title="t('route.search-previous')" @click="locateMatch(-1)">
              <span class="i-lucide:chevron-up" aria-hidden="true" />
            </button>
            <button type="button" class="icon-button" :disabled="!searchMatches.length" :aria-label="t('route.search-next')" :title="t('route.search-next')" @click="locateMatch(1)">
              <span class="i-lucide:chevron-down" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <p v-if="error && !panelCollapsed" role="alert" class="error-message">
        {{ t('route.failure') }}
      </p>
      <PointDetail v-if="compact && detailOpen" v-model:open="detailOpen" game="botw" :row="detailRow" :profile-id="profile?.id" :children="children" :show-completion="false" :busy="busy" :video-guide="videoGuide" embedded @toggle-complete="toggle" />
      <ol v-show="!panelCollapsed && (!compact || !detailOpen)" ref="stops" class="ordered-stops" @scroll="routeList.onScroll">
        <li role="presentation" aria-hidden="true" :style="{ height: `${routeList.window.value.top}px` }" />
        <li v-for="{ row, index } in visibleRows" :key="row.point.id" class="ordered-row" :class="{ selected: selected === index, completed: row.status === 'complete' }" :data-virtual-index="index" :data-point-id="row.point.id" :data-status="row.status" :aria-posinset="index + 1" :aria-setsize="rows.length" :aria-current="selected === index ? 'step' : undefined">
          <button class="ordered-point" @click="choose(index, true)">
            <span class="step-number">{{ index + 1 }}</span>
            <svg class="ordered-point-icon" viewBox="0 0 24 24" aria-hidden="true" v-html="explorationIcons.icons[pointIconName('botw', row.point)].body" />
            <span class="step-copy"><strong>{{ name(row.point) }}</strong><small v-if="row.point.interior">{{ t(row.point.parentId === 'temple:FinalTrial' ? 'route.final-trial-chest' : row.point.parentId?.startsWith('temple:') ? 'route.divine-beast-chest' : 'route.shrine-chest') }}</small></span>
          </button>
          <button class="icon-button ordered-toggle" :disabled="busy" :title="row.status === 'complete' ? t('point.mark-incomplete') : t('point.mark-complete')" :aria-label="`${row.status === 'complete' ? t('point.mark-incomplete') : t('point.mark-complete')} · ${name(row.point)}`" @click="toggle(row)">
            <span :class="row.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
          </button>
        </li>
        <li role="presentation" aria-hidden="true" :style="{ height: `${routeList.window.value.bottom}px` }" />
      </ol>
      <footer v-if="!panelCollapsed" class="route-navigation" :class="{ 'route-landmark-navigation': compact && detailOpen && inspectedId }">
        <template v-if="compact && detailOpen && inspectedId">
          <button class="button primary" :disabled="busy" @click="toggle(detailRow)">
            <span :class="detailRow?.status === 'complete' ? 'i-lucide:rotate-ccw' : 'i-lucide:check'" aria-hidden="true" />
            {{ t(detailRow?.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete') }}
          </button>
        </template>
        <template v-else>
          <button class="button secondary" :disabled="busy || selected === 0 || !rows.length" @click="choose(selected - 1)">
            <span class="i-lucide:arrow-left" aria-hidden="true" />{{ t('route.previous') }}
          </button>
          <div class="route-step-actions">
            <button v-if="compact && detailOpen" class="icon-button ordered-toggle" :disabled="busy" :aria-label="t(current?.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')" :title="t(current?.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')" @click="toggle(current)">
              <span :class="current?.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
            </button>
            <button class="button primary route-next" :disabled="busy || !current || (lastStep && current.status === 'complete')" @click="completeAndNext">
              {{ nextLabel }}<span class="i-lucide:arrow-right" aria-hidden="true" />
            </button>
          </div>
        </template>
      </footer>
    </aside>
    <PointDetail v-if="!compact" v-model:open="detailOpen" game="botw" :row="detailRow" :profile-id="profile?.id" :children="children" show-completion :busy="busy" :video-guide="videoGuide" @toggle-complete="toggle" />
    <HeroPathPlayer v-if="showControls" :progress="progress" :playing="playing" :direction="direction" :speed="speed" :points-visible="lineVisible" @play="playback.play($event)" @pause="playback.pause()" @seek="playback.seek($event)" @speed="speed = (speed + 1) % 3" @points="lineVisible = !lineVisible" @close="showControls = false" />
  </section>
</template>

<style>
.collection-route,
.route-map {
  position: absolute;
  inset: 0;
}
.route-map {
  z-index: 0;
}
.collection-route {
  overflow: hidden;
  background: #191d20;
  color: var(--ink);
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
.route-search {
  margin: 12px 0 0;
}
.route-search-navigation {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 30px;
  margin-top: 4px;
  color: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.route-search-actions {
  display: flex;
  gap: 4px;
}
.route-search-actions .icon-button {
  width: 30px;
  height: 30px;
}
.route-tools .icon-button {
  width: 30px;
  height: 30px;
  min-width: 30px;
}
.route-tools .route-landmarks-enabled {
  color: var(--accent-strong);
  background: color-mix(in srgb, var(--accent-strong) 10%, transparent);
}
.route-landmark-menu {
  z-index: 70;
  width: 208px;
  max-width: calc(100vw - 24px);
  max-height: min(480px, var(--reka-popover-content-available-height, calc(100dvh - 24px)));
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #24282bf7;
  color: var(--ink);
  box-shadow: 0 8px 28px #0005;
}
.route-landmark-menu h3 {
  margin: 0;
  padding: 8px 10px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}
.route-landmark-options {
  display: grid;
  gap: 2px;
}
.route-landmark-option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 8px 10px;
  border-radius: 5px;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
  text-align: left;
}
.route-landmark-option > span:first-child {
  flex: none;
  font-size: 18px;
}
.route-landmark-option .route-landmark-check {
  margin-left: auto;
  opacity: 0;
}
.route-landmark-option[data-state='on'] {
  color: var(--ink);
}
.route-landmark-option[data-state='on'] > span:first-child {
  color: var(--accent-strong);
}
.route-landmark-option[data-state='on'] .route-landmark-check {
  color: var(--accent-strong);
  opacity: 1;
}
.route-landmark-option:hover,
.route-landmark-option:focus-visible {
  background: #ffffff08;
}
.route-landmark-marker {
  opacity: 0.85;
}
.route-landmark-marker.selected {
  opacity: 1;
  outline: 2px solid var(--accent-strong);
  outline-offset: 4px;
  border-radius: 50%;
}
.route-landmark-label {
  font-size: 11px;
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
.ordered-row.completed .ordered-toggle {
  color: var(--gold);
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
.collection-route .leaflet-control-attribution {
  font-size: 10px;
  background: #202429d9;
  color: #b7beb1;
}
.collection-route .leaflet-control-attribution a {
  color: #d5d4b8;
}
@media (max-width: 760px) {
  .route-searching .route-heading {
    position: relative;
  }
  .route-searching .route-heading-row {
    min-height: 44px;
  }
  .route-searching .route-heading h2 {
    max-width: 90px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .route-searching .route-tools,
  .route-searching .route-summary,
  .route-searching .route-progress {
    display: none;
  }
  .route-searching .route-search {
    margin-top: 8px;
  }
  .route-searching .route-search-navigation {
    position: absolute;
    top: 10px;
    right: 14px;
    max-width: calc(100% - 128px);
    gap: 8px;
    margin-top: 0;
  }
  .route-search-navigation > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .route-search-actions {
    flex: none;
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
  .route-search-actions .icon-button {
    width: 44px;
    height: 44px;
  }
  .route-landmark-option {
    min-height: 44px;
    font-size: 14px;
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
    position: static;
    flex: 1;
    min-height: 0;
    width: 100%;
    max-height: none;
    padding: 16px;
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
    line-height: 26px;
  }
  .route-panel .point-detail-embedded .detail-status {
    padding: 3px 8px;
    font-size: 12px;
    line-height: 18px;
  }
  .route-panel .point-detail-embedded .detail-meta {
    margin: 10px 0 0;
    font-size: 12px;
    line-height: 18px;
  }
  .route-panel .point-detail-embedded .detail-copy {
    margin: 12px 0 0;
    font-size: 14px;
    line-height: 20px;
  }
  .route-panel .point-detail-embedded .shrine-chest-name,
  .route-panel .point-detail-embedded .detail-guide {
    font-size: 14px;
  }
  .route-panel .point-detail-embedded .detail-main-actions {
    margin-top: 8px;
    padding-top: 0;
    border-top: 0;
  }
  .route-panel-detail .route-navigation {
    flex: none;
  }
  .route-panel-detail {
    height: auto;
    max-height: 60%;
  }
  .route-navigation .button {
    min-height: 36px;
    font-size: 14px;
    line-height: 20px;
  }
  .collection-route .hero-path-player {
    bottom: calc(46% + 12px);
    left: 12px;
    width: calc(100% - 24px);
    transform: none;
  }
}
</style>
