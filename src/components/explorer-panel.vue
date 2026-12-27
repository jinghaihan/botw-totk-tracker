<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { GameId, GameMode, MapLayer } from '@/domain/game'
import type { SaveProfile } from '@/storage/profiles'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger, DialogClose, DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, SwitchRoot, SwitchThumb, TabsContent, TabsList, TabsRoot, TabsTrigger, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { useHeroPathPlayback } from '@/composables/hero-path-playback'
import { useMapCanvas } from '@/composables/map-canvas'
import { useMapCatalog } from '@/composables/map-catalog'
import { useMeasuredList } from '@/composables/measured-list'
import { useStorageProtection } from '@/composables/storage-protection'
import { worldToMap } from '@/domain/coordinates'
import { AppError } from '@/domain/errors'
import { categoryProgress as countProgress, filterRows, isExplorationRow, regionRemaining, shrineState, towerScope } from '@/domain/exploration'
import { categoryDisplayOrder, categoryLabel } from '@/games/catalog'
import { categoryIcon, pointIcon } from '@/games/category-icons'
import { isExChest, matchesChestTypes } from '@/games/chests'
import { HeroPathLayer } from '@/games/hero-path-layer'
import { mapFocusPadding } from '@/games/map-focus'
import { PointLayer } from '@/games/point-layer'
import { currentLocale, tr as t } from '@/modules/i18n'
import { db, defaultView, updateProfileView } from '@/storage/profiles'
import CategoryPicker from './category-picker.vue'
import ChestTypePicker from './chest-type-picker.vue'
import HeroPathPlayer from './hero-path-player.vue'
import PointDetail from './point-detail.vue'
import RegionPicker from './region-picker.vue'

const props = defineProps<{ profile?: SaveProfile, game: GameId, mode: GameMode, mobilePage: string, active: boolean }>()
const emit = defineEmits<{ navigate: [page: 'map' | 'checklist'], layer: [layer: MapLayer] }>()
const mapCanvas = useMapCanvas()
const protection = useStorageProtection()
const { catalog, points, rows, loading, error: catalogError, saving, creatingProfile, reload, toggleCompletion, setShrineState } = useMapCatalog()
const viewError = shallowRef<AppError>()
const error = computed(() => viewError.value ?? catalogError.value)
const panelOpen = defineModel<boolean>('panelOpen', { default: true })
const compact = useMediaQuery('(max-width: 760px)')
const filtersOpen = ref(false)
const pointList = ref<HTMLElement>()
const desktopTab = ref('discover')
const panelTab = computed({
  get: () => compact.value ? 'results' : desktopTab.value,
  set: (value) => { desktopTab.value = value },
})
const listOpen = computed({
  get: () => compact.value || panelOpen.value,
  set: (value) => { panelOpen.value = value },
})
const selected = ref('')
const detailOpen = ref(false)
const detailFromChecklist = ref(false)
const focus = ref<[number, number]>()
const focusFromList = ref(false)
const pointsVisible = ref(true)
const controlsOpen = ref(false)
let pointLayer: PointLayer | undefined
let trail: HeroPathLayer | undefined
let viewGeneration = 0

const view = ref(defaultView(props.profile?.id ?? `browse:${props.game}`, !props.profile))

const playbackActive = computed(() => props.active && (!compact.value || props.mobilePage === 'map') && !detailOpen.value && !filtersOpen.value && Boolean(view.value.heroPathVisible))
const playback = useHeroPathPlayback(() => props.profile?.heroPath, () => playbackActive.value)
const { progress, playing, direction, speed } = playback

defineExpose({
  openFilters() {
    detailOpen.value = false
    filtersOpen.value = true
  },
})

function categoryName(category: string) {
  return categoryLabel(props.game, category)
}

const explorationRows = computed(() => rows.value.filter(row => row.point.at && isExplorationRow(row)))
const towers = computed(() => points.value.filter(p => p.category === 'tower' && p.region && p.at))
const tower = computed(() => towers.value.find(p => p.id === view.value.towerId))
const scopedRows = computed(() => towerScope(explorationRows.value, tower.value))
const regionPicker = computed(() => {
  const categories = view.value.categories
  const single = categories?.length === 1 && categories[0] !== 'landmark' ? categories[0] : undefined
  const eligible = explorationRows.value.filter(row => matchesChestTypes(props.game, row.point, view.value.chestTypes))
  const counts = single ? regionRemaining(eligible, view.value.layer, single) : undefined
  const remaining = (key: string) => counts ? counts.get(key) ?? 0 : undefined
  return {
    game: props.game,
    selected: tower.value?.id,
    category: single ? categoryName(single) : undefined,
    options: [
      { id: 'all', name: t('explore.all-regions'), remaining: remaining('all') },
      ...towers.value.map(p => ({ id: p.id, name: p.name, remaining: remaining(p.region!) })),
    ],
  }
})
const categories = computed(() => {
  const available = new Set(explorationRows.value.map(row => row.point.category))
  return [
    ...categoryDisplayOrder.filter(id => available.delete(id)),
    ...[...available].sort((a, b) => categoryName(a).localeCompare(categoryName(b), currentLocale.value)),
  ]
})
const activeView = computed(() => ({ ...view.value, search: panelTab.value === 'results' ? view.value.search : '' }))
const filtered = computed(() => filterRows(scopedRows.value, activeView.value, selected.value, props.game))
const mapRows = computed(() => {
  const hiddenVillages = scopedRows.value.filter(row => row.point.category === 'village' && row.status === 'complete' && row.point.id !== selected.value)
  return view.value.status === 'all' ? filtered.value : [...filtered.value, ...filterRows(hiddenVillages, { ...activeView.value, status: 'all' }, undefined, props.game)]
})
const regionRows = computed(() => scopedRows.value.filter(row => (row.point.layer ?? 'surface') === view.value.layer))
const localCategories = computed(() => new Set(regionRows.value.map(row => row.point.category)))
const categoryProgress = computed(() => countProgress(tower.value ? regionRows.value : rows.value))
const virtual = useMeasuredList(pointList, () => filtered.value, () => 65)
const visibleRows = computed(() => virtual.indices.value.map(index => ({ row: filtered.value[index], index })))
const current = computed(() => rows.value.find(r => r.point.id === selected.value))
const children = computed(() => rows.value.filter(r => r.point.parentId === selected.value))

const categoryItems = computed(() => categories.value.map((id) => {
  const count = categoryProgress.value.get(id)
  return {
    id,
    label: categoryName(id),
    icon: categoryIcon(props.game, id),
    empty: !!tower.value && !localCategories.value.has(id),
    progress: count ? `${count.done.toLocaleString(currentLocale.value)} / ${count.total.toLocaleString(currentLocale.value)}` : tower.value && id !== 'landmark' ? '0 / 0' : '',
    complete: Boolean(count && count.total > 0 && count.done === count.total),
  }
}).sort((a, b) => Number(a.empty) - Number(b.empty)))

async function loadSavedView() {
  const revision = ++viewGeneration
  const profileId = props.profile?.id
  if (!creatingProfile.value) {
    selected.value = ''
    detailOpen.value = false
    focus.value = undefined
  }
  viewError.value = undefined
  try {
    const savedView = profileId ? await db.views.get(profileId) : undefined
    if (revision !== viewGeneration)
      return
    if (savedView) {
      const { profileId, categories, layer, search, status, heroPathVisible, towerId, chestTypes } = savedView
      view.value = { profileId, categories, layer, search, heroPathVisible, towerId, chestTypes, status: status === 'all' ? 'all' : 'incomplete' }
    }
    else {
      view.value = defaultView(profileId ?? `browse:${props.game}`, !profileId)
    }
  }
  catch (e) {
    if (revision === viewGeneration) {
      protection.failed()
      viewError.value = AppError.from(e, 'error.exploration-load')
    }
  }
}

watch(() => [props.profile?.id, props.game, props.mode], loadSavedView, { immediate: true })
watch(categories, (availableList) => {
  if (!availableList.length || !view.value.categories?.length)
    return
  const available = new Set(availableList)
  const selectedCategories = view.value.categories.filter(category => available.has(category))
  if (!selectedCategories.length)
    view.value.categories = defaultView(view.value.profileId, !props.profile).categories
  else if (selectedCategories.length !== view.value.categories.length)
    view.value.categories = selectedCategories
})
watch(() => view.value.chestTypes?.join(), () => {
  if (current.value && !matchesChestTypes(props.game, current.value.point, view.value.chestTypes)) {
    selected.value = ''
    detailOpen.value = false
    focus.value = undefined
  }
})
watch(() => view.value.layer, layer => emit('layer', layer), { immediate: true })
watch(() => [view.value.towerId, view.value.search, view.value.categories?.join(), view.value.chestTypes?.join(), view.value.layer, view.value.status], () => {
  pointList.value?.scrollTo({ top: 0 })
})
watchDebounced(view, async (value) => {
  if (!props.profile || loading.value || value.profileId !== props.profile.id)
    return
  try {
    await updateProfileView(value.profileId, toRaw(value))
  }
  catch {
    protection.failed()
    viewError.value = new AppError('error.filters-save')
  }
}, { deep: true, debounce: 250 })

function focusPadding() {
  const host = mapCanvas.host.value
  if (!host)
    return undefined
  const panel = host.closest('.map-shell')?.querySelector('.explorer-drawer')
  const detail = document.querySelector('.point-detail:not(.point-detail-embedded)')
  return mapFocusPadding(host.getBoundingClientRect(), {
    left: !compact.value && panelOpen.value ? panel?.getBoundingClientRect() : undefined,
    right: compact.value ? undefined : detail?.getBoundingClientRect(),
    top: document.querySelector('.app-header')?.getBoundingClientRect(),
    bottom: compact.value ? detail?.getBoundingClientRect() : undefined,
  })
}

function changeRegion(id?: string) {
  if (id && detailOpen.value && view.value.search.trim() === current.value?.point.name)
    view.value.search = ''
  detailOpen.value = false
  selected.value = ''
  focus.value = undefined
  view.value.towerId = id
}

// Fit once per selection, including a restored profile. Layer and status changes keep the camera.
let framedTower: string | undefined
watch([() => tower.value?.id, mapCanvas.map, () => props.active], async ([id, map, active]) => {
  if (!id) {
    framedTower = undefined
    return
  }
  if (!active || !map || id === framedTower)
    return
  await nextTick()
  if (tower.value?.id !== id || !props.active || mapCanvas.map.value !== map)
    return
  const coordinates = scopedRows.value.flatMap(({ point }) => point.at ? [worldToMap(point.at)] : [])
  if (!coordinates.length)
    return
  const host = map.getContainer()
  const shell = host.closest('.map-shell')
  const padding = mapFocusPadding(host.getBoundingClientRect(), {
    left: !compact.value && panelOpen.value ? shell?.querySelector('.explorer-drawer')?.getBoundingClientRect() : undefined,
    top: shell?.querySelector('.region-floating')?.getBoundingClientRect(),
    right: shell?.querySelector('.map-control-stack')?.getBoundingClientRect(),
  })
  map.stop().fitBounds(coordinates, { ...padding, maxZoom: 7, animate: false })
  framedTower = id
}, { immediate: true, flush: 'post' })

function drawHeroPath() {
  trail?.remove()
  const map = mapCanvas.map.value
  if (!map || !props.active || !view.value.heroPathVisible || !props.profile?.heroPath)
    return
  trail = new HeroPathLayer(playback.index.value).addTo(map)
  trail.setLayer(view.value.layer)
  trail.setPosition(playback.position.value)
}

function followPath(force = false) {
  const map = mapCanvas.map.value
  const frame = playback.frame.value
  if (!map || !frame)
    return
  if (frame.layer !== view.value.layer)
    view.value.layer = frame.layer
  const at = map.latLngToContainerPoint(worldToMap(frame.at))
  const size = map.getSize()
  const left = compact.value || !panelOpen.value ? 24 : 365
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

async function openPathControls() {
  filtersOpen.value = false
  detailOpen.value = false
  view.value.heroPathVisible = true
  if (compact.value)
    emit('navigate', 'map')
  await nextTick()
  controlsOpen.value = true
}

function select(id: string, fromChecklist = false) {
  selected.value = id
  detailFromChecklist.value = fromChecklist
  detailOpen.value = true
  const point = points.value.find(p => p.id === id)
  const parent = point?.interior && point.parentId ? points.value.find(p => p.id === point.parentId) : undefined
  const target = parent ?? point
  if (target?.at) {
    if (compact.value)
      emit('navigate', 'map')
    view.value.layer = target.layer ?? 'surface'
    focusFromList.value = fromChecklist
    focus.value = [...target.at]
  }
}

function syncFocus() {
  pointLayer?.setFocus(props.active && detailOpen.value ? focus.value : undefined, {
    fromList: focusFromList.value,
    padding: focusPadding(),
  })
}

function syncLayer() {
  if (!pointLayer)
    return
  if (props.active) {
    pointLayer.attach()
    pointLayer.setVisible(!view.value.heroPathVisible || pointsVisible.value)
    pointLayer.setData(mapRows.value, props.game, detailOpen.value ? selected.value : undefined)
    syncFocus()
    drawHeroPath()
  }
  else {
    pointLayer.detach()
    trail?.remove()
  }
  mapCanvas.setHasPathControls(props.active && controlsOpen.value && Boolean(view.value.heroPathVisible))
}

watch(mapCanvas.map, (map) => {
  pointLayer?.destroy()
  pointLayer = undefined
  if (!map)
    return
  pointLayer = new PointLayer(map, { onSelect: id => select(id), korokPaths: true })
  syncLayer()
}, { immediate: true })

watch(() => props.active, (active) => {
  if (!active) {
    detailOpen.value = false
    filtersOpen.value = false
    playback.pause()
  }
  syncLayer()
})

watch(() => props.mobilePage, (page) => {
  if (page !== 'map')
    detailOpen.value = false
})

watch([mapRows, () => props.game, detailOpen, selected], () => {
  pointLayer?.setData(mapRows.value, props.game, detailOpen.value ? selected.value : undefined)
  if (!detailOpen.value)
    pointLayer?.setFocus(undefined)
})

watch(focus, () => nextTick(syncFocus), { flush: 'post' })

watch(() => [props.profile?.heroPath, view.value.heroPathVisible, controlsOpen.value], () => {
  if (!view.value.heroPathVisible)
    controlsOpen.value = false
  drawHeroPath()
  pointLayer?.setVisible(!view.value.heroPathVisible || pointsVisible.value)
  mapCanvas.setHasPathControls(props.active && controlsOpen.value && Boolean(view.value.heroPathVisible))
})

watch(() => view.value.layer, layer => trail?.setLayer(layer))
watch(pointsVisible, () => pointLayer?.setVisible(!view.value.heroPathVisible || pointsVisible.value))
watch(playback.position, (position) => {
  trail?.setPosition(position)
  if (playbackActive.value)
    followPath()
})
watch(playback.warp, warp => trail?.setWarp(warp))

async function toggleChecklistCompletion(row: ProgressRow) {
  await toggleCompletion(row, structuredClone(toRaw(view.value)))
}

onBeforeUnmount(() => {
  trail?.remove()
  pointLayer?.destroy()
  mapCanvas.setHasPathControls(false)
})
</script>

<template>
  <div v-show="active" class="explorer" :class="{ 'mobile-list': compact && mobilePage === 'checklist' }">
    <CollapsibleRoot v-show="compact ? mobilePage === 'checklist' : panelOpen" v-model:open="listOpen" class="exploration-panel explorer-drawer">
      <slot v-if="!compact" name="drawer-top">
        <header class="exploration-heading">
          <div><span class="eyebrow">{{ game === 'botw' ? t('game.botw') : t('game.totk') }}</span><h1>{{ t('explore.heading') }}</h1></div><CollapsibleTrigger class="icon-button panel-collapse" :aria-label="panelOpen ? t('explore.collapse') : t('explore.expand')">
            <span :class="panelOpen ? 'i-lucide:panel-left-close' : 'i-lucide:panel-left-open'" aria-hidden="true" />
          </CollapsibleTrigger>
        </header>
      </slot>
      <header v-if="compact" class="exploration-heading">
        <div><span class="eyebrow">{{ game === 'botw' ? t('game.botw') : t('game.totk') }}</span><h1>{{ t('explore.checklist') }}<span class="mobile-list-count">{{ filtered.length.toLocaleString(currentLocale) }}</span></h1></div>
      </header>
      <h1 v-else class="sr-only">
        {{ t('explore.heading') }}
      </h1>
      <CollapsibleContent class="exploration-body">
        <div v-if="error" class="error-message" role="alert">
          {{ t(error.key, error.values) }}<button @click="reload">
            {{ t('common.reload') }}
          </button>
        </div>
        <p v-if="loading" class="panel-loading" role="status">
          {{ t('explore.loading-catalog') }}
        </p>
        <template v-else-if="!error || catalog.length">
          <RegionPicker v-if="!compact" v-bind="regionPicker" @change="changeRegion" />
          <div v-if="!compact && profile?.heroPath?.segments.length" class="filter-completed hero-path-toggle" role="group" :aria-label="t('map.hero-path')">
            <span><span class="i-lucide:route" aria-hidden="true" />{{ t('map.hero-path') }}</span>
            <div class="hero-path-actions">
              <button class="icon-button" :aria-label="t('path.open-controls')" :title="t('path.open-controls')" @click="openPathControls">
                <span class="i-lucide:play" aria-hidden="true" />
              </button>
              <SwitchRoot class="filter-completed-switch" :aria-label="t('map.hero-path')" :model-value="!!view.heroPathVisible" @update:model-value="view.heroPathVisible = $event">
                <SwitchThumb class="filter-completed-thumb" />
              </SwitchRoot>
            </div>
          </div>
          <ToggleGroupRoot v-if="!compact && game === 'totk'" :model-value="view.layer" type="single" class="filter-layers" :aria-label="t('map.layers')" @update:model-value="value => { if (value === 'sky' || value === 'surface' || value === 'depths') view.layer = value }">
            <ToggleGroupItem value="sky">
              {{ t('map.sky') }}
            </ToggleGroupItem>
            <ToggleGroupItem value="surface">
              {{ t('map.surface') }}
            </ToggleGroupItem>
            <ToggleGroupItem value="depths">
              {{ t('map.depths') }}
            </ToggleGroupItem>
          </ToggleGroupRoot>
          <TabsRoot v-model="panelTab" class="exploration-tabs">
            <div v-if="!compact" class="exploration-tab-bar">
              <TabsList class="panel-tabs" :aria-label="t('explore.views')">
                <TabsTrigger value="discover">
                  {{ t('explore.tab') }}
                </TabsTrigger>
                <TabsTrigger value="results">
                  {{ t('explore.checklist') }}<span>{{ filtered.length.toLocaleString(currentLocale) }}</span>
                </TabsTrigger>
              </TabsList>
              <label v-if="profile" class="filter-completed">
                <span>{{ t('explore.show-completed') }}</span>
                <SwitchRoot class="filter-completed-switch" :model-value="view.status === 'all'" @update:model-value="view.status = $event ? 'all' : 'incomplete'">
                  <SwitchThumb class="filter-completed-thumb" />
                </SwitchRoot>
              </label>
            </div>
            <TabsContent value="discover" class="discover-content">
              <CategoryPicker v-model="view.categories" :items="categoryItems">
                <template #actions="{ item }">
                  <ChestTypePicker v-if="item.id === 'chest'" v-model="view.chestTypes" :game="game" />
                </template>
              </CategoryPicker>
            </TabsContent>
            <TabsContent value="results" class="checklist-content">
              <label class="app-search"><span class="i-lucide:search" aria-hidden="true" /><input v-model="view.search" name="places" autocomplete="off" :aria-label="t('explore.search')" :placeholder="t('explore.search-placeholder')"><button v-if="view.search" type="button" class="icon-button" :aria-label="t('explore.clear-search')" @click="view.search = ''"><span class="i-lucide:x" aria-hidden="true" /></button></label>
              <RegionPicker v-if="compact && tower" v-bind="regionPicker" @change="changeRegion" />
              <section ref="pointList" class="point-list" :aria-label="t('explore.point-list')">
                <div v-if="!filtered.length" class="empty-results">
                  <h3>{{ t('explore.no-results') }}</h3>
                  <button v-if="tower" class="button secondary" @click="changeRegion()">
                    {{ t('explore.show-regions') }}
                  </button>
                </div>
                <div aria-hidden="true" :style="{ height: `${virtual.window.value.top}px` }" />
                <div v-for="{ row, index } in visibleRows" :key="row.point.id" :data-virtual-index="index" :data-point-id="row.point.id" class="point-row" :class="{ selected: row.point.id === selected, complete: row.status === 'complete' }">
                  <button type="button" class="point-row-details" @click="select(row.point.id, true)">
                    <span class="point-symbol" :class="pointIcon(game, row.point)" :data-shrine-state="shrineState(row)" aria-hidden="true" />
                    <span class="point-copy"><strong><span v-if="isExChest(game, row.point)" class="point-chest-type" :aria-label="t('category.ex-chest')" translate="no">EX</span>{{ row.point.name }}</strong><small><span v-if="shrineState(row)" class="shrine-state" :data-shrine-state="shrineState(row)">{{ t(`status.${shrineState(row) ?? 'undiscovered'}`) }} · </span>{{ row.point.regionLabel ?? row.point.region ?? categoryLabel(game, row.point.category) }}</small></span>
                    <span v-if="row.status === 'complete'" class="sr-only">{{ t('status.complete') }}</span>
                    <span v-if="row.annotation?.status" class="point-state">
                      <small>{{ t('status.manual') }}</small>
                    </span>
                  </button>
                  <button
                    v-if="row.point.category !== 'landmark'"
                    type="button" class="icon-button point-complete completion-toggle" :data-complete="row.status === 'complete'"
                    :aria-label="`${t(row.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')} · ${row.point.name}`"
                    :title="t(row.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete')"
                    :disabled="creatingProfile || saving.has(row.point.id)"
                    @click="toggleChecklistCompletion(row)"
                  >
                    <span :class="row.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
                  </button>
                </div>
                <div aria-hidden="true" :style="{ height: `${virtual.window.value.bottom}px` }" />
              </section>
            </TabsContent>
          </TabsRoot>
        </template>
      </CollapsibleContent>
    </CollapsibleRoot>
    <ToggleGroupRoot v-if="compact && mobilePage === 'map' && game === 'totk'" :model-value="view.layer" type="single" class="mobile-map-layers filter-layers" :aria-label="t('map.layers')" @update:model-value="value => { if (value === 'sky' || value === 'surface' || value === 'depths') view.layer = value }">
      <ToggleGroupItem value="sky">
        {{ t('map.sky') }}
      </ToggleGroupItem>
      <ToggleGroupItem value="surface">
        {{ t('map.surface') }}
      </ToggleGroupItem>
      <ToggleGroupItem value="depths">
        {{ t('map.depths') }}
      </ToggleGroupItem>
    </ToggleGroupRoot>
    <RegionPicker v-if="tower && (compact ? mobilePage === 'map' : !panelOpen)" class="region-floating" v-bind="regionPicker" @change="changeRegion" />
    <DialogRoot v-if="compact" v-model:open="filtersOpen">
      <DialogPortal>
        <DialogOverlay class="dialog-overlay mobile-sheet-overlay" />
        <DialogContent class="dialog-content mobile-sheet mobile-filters" :aria-describedby="undefined">
          <header class="mobile-sheet-heading">
            <DialogTitle>{{ t('mobile.filters') }}</DialogTitle>
            <DialogClose class="icon-button" :aria-label="t('point.close')">
              <span class="i-lucide:x" aria-hidden="true" />
            </DialogClose>
          </header>
          <RegionPicker v-bind="regionPicker" @change="changeRegion" />
          <label v-if="profile" class="filter-completed mobile-completed">
            <span>{{ t('explore.show-completed') }}</span>
            <SwitchRoot class="filter-completed-switch" :model-value="view.status === 'all'" @update:model-value="view.status = $event ? 'all' : 'incomplete'">
              <SwitchThumb class="filter-completed-thumb" />
            </SwitchRoot>
          </label>
          <div v-if="profile?.heroPath?.segments.length" class="filter-completed mobile-completed hero-path-toggle" role="group" :aria-label="t('map.hero-path')">
            <span><span class="i-lucide:route" aria-hidden="true" />{{ t('map.hero-path') }}</span>
            <div class="hero-path-actions">
              <button class="icon-button" :aria-label="t('path.open-controls')" :title="t('path.open-controls')" @click="openPathControls">
                <span class="i-lucide:play" aria-hidden="true" />
              </button>
              <SwitchRoot class="filter-completed-switch" :aria-label="t('map.hero-path')" :model-value="!!view.heroPathVisible" @update:model-value="view.heroPathVisible = $event">
                <SwitchThumb class="filter-completed-thumb" />
              </SwitchRoot>
            </div>
          </div>
          <div class="mobile-sheet-body">
            <CategoryPicker v-model="view.categories" :items="categoryItems">
              <template #actions="{ item }">
                <ChestTypePicker v-if="item.id === 'chest'" v-model="view.chestTypes" :game="game" />
              </template>
            </CategoryPicker>
          </div>
          <footer class="mobile-sheet-footer">
            <DialogClose class="button primary">
              {{ t('mobile.show-results', { count: filtered.length.toLocaleString(currentLocale) }) }}
            </DialogClose>
          </footer>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
    <HeroPathPlayer
      v-if="controlsOpen && view.heroPathVisible && profile?.heroPath?.segments.length && active"
      :progress="progress" :playing="playing" :direction="direction" :speed="speed" :points-visible="pointsVisible"
      @play="play" @pause="playback.pause" @seek="seek" @speed="speed = (speed + 1) % 3" @points="togglePathPoints" @close="controlsOpen = false"
    />
    <PointDetail v-model:open="detailOpen" :return-to-list="compact && detailFromChecklist" :game="game" :row="current" :profile-id="profile?.id" :children="children" :show-completion="current?.point.category !== 'landmark'" :busy="creatingProfile || saving.size > 0" @back="detailOpen = false; emit('navigate', 'checklist')" @toggle-complete="toggleChecklistCompletion" @set-shrine-state="setShrineState">
      <template #region-action>
        <button v-if="current?.point.category === 'tower'" class="button secondary region-action" @click="changeRegion(tower ? undefined : current.point.id)">
          <span :class="categoryIcon(game, 'tower')" aria-hidden="true" />
          {{ t(tower ? 'explore.show-regions' : 'explore.only-region') }}
        </button>
      </template>
    </PointDetail>
  </div>
</template>
