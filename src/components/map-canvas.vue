<script setup lang="ts">
import type { GameId, MapLayer } from '@/domain/game'
import * as L from 'leaflet'
import { compactLayout } from '@/composables/compact-layout'
import { MAP_CANVAS_KEY } from '@/composables/map-canvas'
import { coordinateLabel, mapToWorld, tileUrl } from '@/domain/coordinates'
import { attachMapWheelZoom } from '@/games/map-wheel-zoom'
import { tr as t } from '@/modules/i18n'
import '@/assets/hero-path.css'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.css'

const props = defineProps<{
  game: GameId
  layer: MapLayer
  panelOpen: boolean
  visible: boolean
  hideMapOnMobile?: boolean
  dockedBottomOnMobile?: boolean
}>()

const host = ref<HTMLElement>()
const layerHost = ref<HTMLElement>()
const zoomHost = ref<HTMLElement>()
const mapRef = shallowRef<L.Map>()
const tileError = ref(false)
const pointer = ref('')
const pathControlOwners = reactive(new Set<symbol>())
const hasPathControls = computed(() => pathControlOwners.size > 0)
const compact = useMediaQuery(compactLayout)
let tiles: L.TileLayer | undefined
let backdrop: L.ImageOverlay | undefined
let observer: ResizeObserver | undefined
let detachWheelZoom: (() => void) | undefined

function base() {
  const map = mapRef.value
  if (!map)
    return
  tileError.value = false
  tiles?.remove()
  backdrop?.remove()
  if (props.game === 'botw')
    backdrop = L.imageOverlay('https://objmap.zeldamods.org/game_files/maptex/base.png', [[-5000, -6000], [5000, 6000]], { pane: 'map-background', interactive: false }).addTo(map)
  tiles = L.tileLayer(tileUrl(props.game, props.layer), {
    minZoom: 2,
    maxZoom: 9,
    maxNativeZoom: 7,
    noWrap: true,
    bounds: [[-5000, -6000], [5000, 6000]],
    attribution: 'Map imagery © Nintendo · <a href="https://objmap.zeldamods.org/" target="_blank" rel="noopener">ZeldaMods</a>',
  }).on('tileerror', () => { tileError.value = true }).addTo(map)
}

function resetView() {
  mapRef.value?.setView([0, 0], 3.5)
}

function activePanelRect() {
  if (compact.value || !props.panelOpen || !host.value)
    return undefined
  const shell = host.value.closest('.map-shell')
  if (!shell)
    return undefined
  for (const element of shell.querySelectorAll('.exploration-panel, .route-panel')) {
    const rect = element.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0)
      return rect
  }
  return undefined
}

function updatePanBounds() {
  const map = mapRef.value
  if (!map || !host.value)
    return
  const viewport = host.value.getBoundingClientRect()
  if (viewport.width <= 0 || viewport.height <= 0)
    return
  const panel = activePanelRect()
  const left = panel ? Math.max(24, panel.right - viewport.left + 24) : 24
  // Convert screen-space clearance at the current zoom so map edges can clear the sidebar.
  const northWest = map.project([5000, -6000]).subtract([left, 24])
  const southEast = map.project([-5000, 6000]).add([24, 24])
  map.setMaxBounds(L.latLngBounds(map.unproject(northWest), map.unproject(southEast)))
}

function invalidate() {
  const map = mapRef.value
  if (!map)
    return
  map.invalidateSize()
  updatePanBounds()
}

provide(MAP_CANVAS_KEY, {
  map: mapRef,
  host,
  layerHost,
  invalidate,
  updatePanBounds,
  setHasPathControls(owner: symbol, open: boolean) {
    if (open)
      pathControlOwners.add(owner)
    else
      pathControlOwners.delete(owner)
  },
})

watch(() => [props.game, props.layer], base)
watch(() => [props.panelOpen, compact.value, props.visible], () => nextTick(() => {
  if (props.visible)
    invalidate()
}), { flush: 'post' })

onMounted(() => {
  if (!host.value)
    return
  const crs = { ...L.CRS.Simple, transformation: new L.Transformation(1 / 64, 93.75, -1 / 64, 78.125) }
  const map = L.map(host.value, {
    crs,
    center: [0, 0],
    zoom: 3.5,
    zoomSnap: 0,
    zoomDelta: 1,
    zoomAnimation: false,
    scrollWheelZoom: false,
    minZoom: 2,
    maxZoom: 9,
    preferCanvas: true,
    zoomControl: false,
    maxBoundsViscosity: 0.8,
  })
  map.createPane('map-background').style.zIndex = '150'
  map.createPane('route-lines').style.zIndex = '400'
  const pathPane = map.createPane('hero-path')
  pathPane.style.zIndex = '450'
  pathPane.style.pointerEvents = 'none'
  map.createPane('map-landmarks').style.zIndex = '480'
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>')
  const zoom = L.control.zoom({ position: 'bottomright' }).addTo(map).getContainer()
  if (zoom)
    zoomHost.value?.append(zoom)
  map.on('zoomend', updatePanBounds)
  map.on('mousemove', (event) => {
    pointer.value = coordinateLabel(mapToWorld(event.latlng.lat, event.latlng.lng))
  })
  detachWheelZoom = attachMapWheelZoom(map)
  mapRef.value = map
  base()
  updatePanBounds()
  observer = new ResizeObserver(() => {
    if (props.visible)
      invalidate()
  })
  observer.observe(host.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  detachWheelZoom?.()
  mapRef.value?.remove()
  mapRef.value = undefined
})
</script>

<template>
  <div
    class="map-shell"
    :class="{
      'has-path-controls': hasPathControls && visible,
      'path-panel-open': panelOpen,
      'mobile-map-hidden': compact && hideMapOnMobile,
      'mobile-bottom-drawer': compact && dockedBottomOnMobile,
    }"
  >
    <div ref="host" class="world-map" role="region" :aria-label="t('map.accessible-name')" />
    <div v-if="tileError" class="map-banner tile-warning" role="status">
      {{ t('map.tiles-unavailable') }}<button @click="base">
        {{ t('map.retry-tiles') }}
      </button>
    </div>
    <div class="map-controls" role="group" :aria-label="t('map.title')">
      <div ref="layerHost" class="map-layer-host" />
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
    <slot />
  </div>
</template>
