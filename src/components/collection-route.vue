<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint, PointAnnotation } from '@/domain/game'
import type { HeroPath } from '@/games/hero-path'
import type { SaveProfile } from '@/storage/profiles'
import { useMediaQuery } from '@vueuse/core'
import { liveQuery } from 'dexie'
import * as L from 'leaflet'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import HeroPathPlayer from '@/components/hero-path-player.vue'
import PointDetail from '@/components/point-detail.vue'
import { useGameLabels } from '@/composables/game-labels'
import { useHeroPathPlayback } from '@/composables/hero-path-playback'
import { tileUrl, worldToMap } from '@/domain/coordinates'
import { resolveRows } from '@/domain/exploration'
import { explorationIcons, pointIconName } from '@/games/category-icons'
import { routeGeometry } from '@/games/collection-route/geometry'
import { routeObjectives } from '@/games/collection-route/objectives'
import route from '@/games/collection-route/ordered.json'
import { HeroPathLayer } from '@/games/hero-path-layer'
import { attachMapWheelZoom } from '@/games/map-wheel-zoom'
import { tr as t } from '@/modules/i18n'
import { listAnnotations, putAnnotation } from '@/storage/profiles'
import 'leaflet/dist/leaflet.css'

const props = defineProps<{ profile: SaveProfile }>()
const profile = computed(() => props.profile)
const gameLabels = useGameLabels('botw')
const host = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const stops = ref<HTMLElement>()
const catalog = shallowRef<CatalogPoint[]>([])
const annotations = shallowRef<PointAnnotation[]>([])
const selected = ref(0)
const detailOpen = ref(false)
const compact = useMediaQuery('(max-width: 760px)')
const showControls = ref(false)
const lineVisible = ref(true)
const busy = ref(false)
const loading = ref(true)
const error = ref(false)
const byId = computed(() => new Map(catalog.value.map(point => [point.id, point])))
const objectives = computed(() => routeObjectives(route.items, catalog.value, profile.value?.mode))
const points = computed(() => objectives.value.map(objective => gameLabels.localize(objective.point)))
const catalogRows = computed(() => resolveRows(profile.value?.snapshot, catalog.value.map(gameLabels.localize), annotations.value))
const rows = computed(() => {
  const byId = new Map(catalogRows.value.map(row => [row.point.id, row]))
  return objectives.value.map(({ point }, index) => ({ ...byId.get(point.id)!, point: points.value[index] }))
})
const current = computed(() => rows.value[selected.value])
const lastStep = computed(() => selected.value >= rows.value.length - 1)
const nextLabel = computed(() => t(current.value?.status === 'complete' ? 'route.next' : lastStep.value ? 'point.mark-complete' : 'route.complete-next'))
const children = computed(() => catalogRows.value.filter(row => row.point.parentId === current.value?.point.id))
const done = computed(() => rows.value.filter(row => row.status === 'complete').length)
const name = (point: CatalogPoint) => point.name
const position = (point: CatalogPoint): [number, number] => (point.at ?? byId.value.get(point.parentId ?? '')?.at ?? [0, 0]) as [number, number]
const anchors = computed(() => objectives.value.map(({ point }) => position(point)))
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
const geometry = computed(() => routeGeometry(anchors.value, jumps.value))
const path = computed<HeroPath>(() => ({ segments: geometry.value.segments }))
const offsets = computed(() => geometry.value.offsets)
const playback = useHeroPathPlayback(() => path.value, () => showControls.value)
const { progress, playing, direction, speed } = playback
let disposed = false
let map: L.Map | undefined
let trail: HeroPathLayer | undefined
const outline = L.layerGroup()
const routeLegs: L.Polyline[] = []
const routeCompletion: boolean[] = []
let detach: (() => void) | undefined
let unsubscribe: (() => void) | undefined
const markers = L.layerGroup()
const markerCache = new Map<number, { marker: L.Marker, content: string }>()
function padding() {
  return window.matchMedia('(max-width: 760px)').matches
    ? { paddingTopLeft: [24, 24] as L.PointTuple, paddingBottomRight: [24, (panel.value?.clientHeight ?? (host.value?.clientHeight ?? 600) * 0.46) + 24] as L.PointTuple }
    : { paddingTopLeft: [380, 100] as L.PointTuple, paddingBottomRight: [detailOpen.value ? 380 : 60, 60] as L.PointTuple }
}
function fit() {
  if (anchors.value.length)
    map?.fitBounds(L.latLngBounds(anchors.value.map(worldToMap)), { ...padding(), animate: false })
}
function choose(index: number, showDetail = false) {
  selected.value = index
  if (showDetail)
    detailOpen.value = true
  playback.pause()
  drawMarkers()
  nextTick(() => {
    const point = points.value[index]
    if (point)
      map?.panInside(worldToMap(position(point)), { ...padding(), animate: false })
    stops.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
  })
}
async function toggle(row: ProgressRow | undefined) {
  const id = profile.value?.id
  if (!row || !id || busy.value)
    return false
  busy.value = true
  error.value = false
  try {
    const status = row.status === 'incomplete' ? 'complete' : row.automatic === 'complete' ? 'incomplete' : undefined
    await putAnnotation({ profileId: id, pointId: row.point.id, status, updatedAt: new Date().toISOString() })
    if (profile.value?.id === id)
      annotations.value = await listAnnotations(id)
    return true
  }
  catch {
    error.value = true
    return false
  }
  finally { busy.value = false }
}
async function completeAndNext() {
  const index = selected.value
  const row = current.value
  const profileId = profile.value.id
  if (!row || busy.value)
    return
  if (row.status !== 'complete' && !await toggle(row))
    return
  if (selected.value === index && profile.value.id === profileId && !lastStep.value)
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
    const at = worldToMap(group.at)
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
      if (!markers.hasLayer(cached.marker))
        cached.marker.addTo(markers)
      return
    }
    const icon = L.divIcon({ className, html, iconSize: [30, 34], iconAnchor: [15, 17] })
    const marker = cached?.marker ?? L.marker(at)
    marker.setIcon(icon)
    marker.options.title = title
    const element = marker.getElement()
    if (element)
      element.title = title
    marker.off('click').on('click', () => choose(index, true))
    markerCache.set(groupId, { marker, content })
    if (!markers.hasLayer(marker))
      marker.addTo(markers)
  })
}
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
  for (const leg of geometry.value.legs) {
    routeLegs.push(L.polyline(leg.points.map(worldToMap), { className: 'ordered-route-leg', color: '#94e8b0', weight: 3, opacity: 0.65, dashArray: '7 8', lineCap: 'round', lineJoin: 'round', smoothFactor: 0.2, interactive: false }).addTo(outline))
  }
  selected.value = Math.min(selected.value, Math.max(0, points.value.length - 1))
  drawMarkers()
  drawCompletion()
}
watch(geometry, drawRoute)
function drawCompletion() {
  geometry.value.legs.forEach((leg, index) => {
    const complete = rows.value[leg.from]?.status === 'complete' && rows.value[leg.to]?.status === 'complete'
    if (routeCompletion[index] === complete)
      return
    routeCompletion[index] = complete
    const line = routeLegs[index]
    line?.setStyle({ dashArray: complete ? '' : '7 8', opacity: complete ? 0.95 : 0.65 })
    const element = line?.getElement()
    element?.classList.toggle('route-leg-complete', complete)
    element?.classList.toggle('route-leg-pending', !complete)
  })
}
function resize() {
  map?.invalidateSize()
  choose(selected.value)
}
function playRoute() {
  detailOpen.value = false
  showControls.value = true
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
    drawMarkers()
  }
})
watch(playback.warp, value => trail?.setWarp(value))
watch(showControls, drawPlayback)
watch(rows, () => {
  drawMarkers()
  drawCompletion()
})
watch(lineVisible, (value) => {
  if (map && value)
    outline.addTo(map)
  else outline.remove()
})
onMounted(async () => {
  try {
    const [data, records] = await Promise.all([fetch('/catalogs/botw.json').then(response => response.json()), listAnnotations(props.profile.id)])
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
  map.on('moveend', drawMarkers)
  map.createPane('route-background').style.zIndex = '150'
  map.createPane('hero-path').style.zIndex = '450'
  L.imageOverlay('https://objmap.zeldamods.org/game_files/maptex/base.png', [[-5000, -6000], [5000, 6000]], { pane: 'route-background', interactive: false }).addTo(map)
  L.tileLayer(tileUrl('botw', 'surface'), { maxZoom: 9, maxNativeZoom: 7, noWrap: true, attribution: 'Map imagery © Nintendo · ZeldaMods' }).addTo(map)
  drawRoute()
  outline.addTo(map)
  drawCompletion()
  markers.addTo(map)
  detach = attachMapWheelZoom(map)
  const first = rows.value.findIndex(row => row.status !== 'complete')
  selected.value = first < 0 ? 0 : first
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
  <section class="collection-route" :aria-label="t('route.title')">
    <div ref="host" class="route-map" />
    <p v-if="loading" class="map-loading" role="status">
      {{ t('common.loading') }}
    </p>
    <aside v-else ref="panel" class="route-panel" :class="{ 'route-panel-detail': compact && detailOpen }">
      <header v-if="compact && detailOpen" class="route-detail-heading">
        <button class="route-detail-back" :aria-label="t('mobile.back-to-list')" @click="detailOpen = false; choose(selected)">
          <span class="i-lucide:arrow-left" aria-hidden="true" />{{ t('route.title') }}
        </button>
        <span>{{ t('route.step', { current: selected + 1, total: rows.length }) }}</span>
      </header>
      <header v-else class="route-heading">
        <div class="route-heading-row">
          <h2>{{ t('route.title') }}</h2>
          <div class="route-tools">
            <button class="icon-button" :aria-label="t('route.fit')" :title="t('route.fit')" @click="fit">
              <span class="i-lucide:scan" aria-hidden="true" />
            </button>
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
      </header>
      <p v-if="error" role="alert" class="error-message">
        {{ t('route.failure') }}
      </p>
      <PointDetail v-if="compact && detailOpen" v-model:open="detailOpen" game="botw" :row="current" :profile-id="profile.id" :children="children" :show-completion="false" :busy="busy" embedded @toggle-complete="toggle" />
      <ol v-show="!compact || !detailOpen" ref="stops" class="ordered-stops">
        <li v-for="(row, index) in rows" :key="row.point.id" class="ordered-row" :class="{ selected: selected === index, completed: row.status === 'complete' }" :data-point-id="row.point.id" :data-status="row.status" :aria-current="selected === index ? 'step' : undefined">
          <button class="ordered-point" @click="choose(index, true)">
            <span class="step-number">{{ index + 1 }}</span>
            <svg class="ordered-point-icon" viewBox="0 0 24 24" aria-hidden="true" v-html="explorationIcons.icons[pointIconName('botw', row.point)].body" />
            <span class="step-copy"><strong>{{ name(row.point) }}</strong><small v-if="row.point.interior">{{ t('route.shrine-chest') }}</small></span>
          </button>
          <button class="icon-button ordered-toggle" :disabled="busy" :title="row.status === 'complete' ? t('point.mark-incomplete') : t('point.mark-complete')" :aria-label="`${row.status === 'complete' ? t('point.mark-incomplete') : t('point.mark-complete')} · ${name(row.point)}`" @click="toggle(row)">
            <span :class="row.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
          </button>
        </li>
      </ol>
      <footer class="route-navigation">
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
      </footer>
    </aside>
    <PointDetail v-if="!compact" v-model:open="detailOpen" game="botw" :row="current" :profile-id="profile.id" :children="children" show-completion :busy="busy" @toggle-complete="toggle" />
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
  top: 80px;
  left: 20px;
  bottom: 20px;
  width: 320px;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: var(--radius-surface);
  background: #202327f7;
  box-shadow: 0 4px 20px #0003;
  overflow: hidden;
}
.route-heading {
  padding: 14px 16px 12px;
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
  gap: 4px;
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
  font: 600 10px/16px sans-serif;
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
  left: calc(50% + 170px);
  width: min(460px, calc(100% - 420px));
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
  .route-panel {
    inset: auto 0 0;
    width: 100%;
    height: 46%;
    border-radius: 14px 14px 0 0;
    border-width: 1px 0 0;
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
