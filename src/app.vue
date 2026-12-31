<script setup lang="ts">
import type { GameId, MapLayer } from '@/domain/game'
import type { SaveProfile } from '@/storage/profiles'
import { PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { h } from 'vue'
import MapCanvas from '@/components/map-canvas.vue'
import NotesSyncConflicts from '@/components/notes-sync-conflicts.vue'
import NotesSyncPopover from '@/components/notes-sync-popover.vue'
import PanelResize from '@/components/panel-resize.vue'
import ProfileImport from '@/components/profile-import.vue'
import ProfileSwitcher from '@/components/profile-switcher.vue'
import SaveContents from '@/components/save-contents.vue'
import SelectField from '@/components/select-field.vue'
import { compactLayout } from '@/composables/compact-layout'
import { MAP_CATALOG_KEY, provideMapCatalog } from '@/composables/map-catalog'
import { createStorageProtection, STORAGE_PROTECTION } from '@/composables/storage-protection'
import { createZeldaNotesSync, ZELDA_NOTES_SYNC_KEY } from '@/composables/zelda-notes-sync'
import { AppError } from '@/domain/errors'
import { loadMaterials } from '@/games/materials'
import { tr as t } from '@/modules/i18n'
import { downloadBackup } from '@/storage/backup'
import { listProfiles } from '@/storage/profiles'
import './assets/app.css'
import './assets/mobile.css'
import './assets/journal.css'

const PanelLoading = defineComponent({
  setup() {
    return () => h('div', { class: 'explorer' }, [
      h('aside', { class: 'exploration-panel' }, [
        h('p', { class: 'panel-loading', role: 'status' }, t('common.loading')),
      ]),
    ])
  },
})

const loadResourceMap = () => import('@/components/resource-map.vue')
const loadCollectionRoute = () => import('@/components/collection-route.vue')
const ExplorerPanel = defineAsyncComponent(() => import('@/components/explorer-panel.vue'))
const ResourceMap = defineAsyncComponent({ loader: loadResourceMap, loadingComponent: PanelLoading, delay: 80 })
const CollectionRoute = defineAsyncComponent({ loader: loadCollectionRoute, loadingComponent: PanelLoading, delay: 80 })
const SettingsPage = defineAsyncComponent(() => import('@/components/settings-page.vue'))

let materialsWarmed = false
let routeWarmed = false
function warmMaterials(game?: GameId) {
  if (!materialsWarmed) {
    materialsWarmed = true
    void loadResourceMap()
  }
  if (game)
    void loadMaterials(game).catch(() => {})
}
function warmRoute() {
  if (!routeWarmed) {
    routeWarmed = true
    void loadCollectionRoute()
  }
}

const profiles = shallowRef<SaveProfile[]>([])
const activeId = useLocalStorage('zelda-notes:active-profile', '')
const current = computed(() => profiles.value.find(p => p.id === activeId.value))
const options = computed(() => profiles.value.map(p => ({ value: p.id, label: p.name })))
const error = shallowRef<AppError>()
const quickImport = ref<InstanceType<typeof ProfileImport>>()
const quickExporting = ref(false)
const quickError = shallowRef<AppError>()
function importCurrentProfile() {
  if (current.value)
    quickImport.value?.pick(current.value, 'file')
}
async function exportCurrentProfile() {
  const profile = current.value
  if (!profile || quickExporting.value)
    return
  quickExporting.value = true
  quickError.value = undefined
  try {
    await downloadBackup(profile.id)
  }
  catch (issue) {
    quickError.value = AppError.from(issue, 'error.operation-failed')
  }
  finally {
    quickExporting.value = false
  }
}
const busy = ref(true)
const browseGame = useLocalStorage('zelda-notes:browse-game', 'botw')
const game = computed(() => current.value?.game ?? (browseGame.value === 'totk' ? 'totk' : 'botw'))
const mode = computed(() => current.value?.mode ?? (browseGame.value === 'botw-master' ? 'master' : 'normal'))
// Keep the current map mounted when the first manual mark creates a profile.
const manualProfileOrigin = shallowRef<{ id: string, key: string }>()
const explorerKey = computed(() => current.value && current.value.id === manualProfileOrigin.value?.id ? manualProfileOrigin.value.key : current.value?.id ?? `${game.value}:${mode.value}`)
function acceptManualProfile(profile: SaveProfile) {
  manualProfileOrigin.value = { id: profile.id, key: explorerKey.value }
  profiles.value = [profile, ...profiles.value]
  activeId.value = profile.id
}
const protection = createStorageProtection()
provide(STORAGE_PROTECTION, protection)
const mapCatalog = provideMapCatalog(() => ({ game: game.value, mode: mode.value, profile: current.value }), acceptManualProfile)
provide(MAP_CATALOG_KEY, mapCatalog)
watch(mapCatalog.error, (issue) => {
  if (issue?.key === 'error.annotation-save' || issue?.key === 'error.profile-missing')
    protection.failed()
})
onBeforeUnmount(protection.stop)

const notesSync = createZeldaNotesSync({ onSynced: reload, beforeSync: protection.checkpoint })
provide(ZELDA_NOTES_SYNC_KEY, notesSync)

useHead(() => ({ title: t('app.title'), htmlAttrs: { 'data-game': game.value } }))

const panelOpen = ref(true)
const urlParams = useUrlSearchParams('history')
const compact = useMediaQuery(compactLayout)
const preferredPanelWidth = useLocalStorage('zelda-notes:panel-width', 336)
const panelWidths = [224, 280, 336]
const panelWidth = computed({
  get: () => {
    const preferred = Number.isFinite(preferredPanelWidth.value) ? preferredPanelWidth.value : 336
    return panelWidths.reduce((nearest, width) => Math.abs(width - preferred) < Math.abs(nearest - preferred) ? width : nearest)
  },
  set: (width: number) => { preferredPanelWidth.value = width },
})
const filtersOpen = ref(false)
const validTabs = ['map', 'checklist', 'materials', 'equipment', 'route', 'progress', 'settings']
const hasRoute = computed(() => game.value === 'botw' || game.value === 'totk')
const tab = ref(validTabs.includes(String(urlParams.view)) ? String(urlParams.view) : 'map')
const isMapTab = computed(() => tab.value !== 'progress' && tab.value !== 'settings')
const equipmentVisited = ref(tab.value === 'equipment')
const materialsVisited = ref(tab.value === 'materials')
const routeVisited = ref(tab.value === 'route')
const routeRevision = ref(0)
const exploreLayer = ref<MapLayer>('surface')
const materialLayer = ref<MapLayer>('surface')
const equipmentLayer = ref<MapLayer>('surface')
const routeLayer = ref<MapLayer>('surface')
const activeMapLayer = computed<MapLayer>(() => {
  if (game.value === 'botw')
    return 'surface'
  if (tab.value === 'route')
    return routeLayer.value
  if (tab.value === 'equipment')
    return equipmentLayer.value
  if (tab.value === 'materials')
    return materialLayer.value
  return exploreLayer.value
})
const showHeaderSync = computed(() => !compact.value && Boolean(current.value?.zeldaNotesAccountId))

watch([busy, hasRoute], ([loading, available]) => {
  if (!loading && !available && tab.value === 'route')
    tab.value = 'map'
})
watch(compact, (mobile) => {
  filtersOpen.value = false
  if (!mobile && tab.value === 'checklist')
    tab.value = 'map'
})
watch(tab, (value) => {
  filtersOpen.value = false
  if (value === 'equipment')
    equipmentVisited.value = true
  else if (value === 'materials')
    materialsVisited.value = true
  else if (value === 'route')
    routeVisited.value = true
  if (value === 'map')
    delete urlParams.view
  else urlParams.view = value
})
watch(() => urlParams.view, (value) => {
  const next = validTabs.includes(String(value)) ? String(value) : 'map'
  tab.value = next === 'route' && !busy.value && !hasRoute.value ? 'map' : next
})

let settingsSection: string | undefined
function openSettings(sectionId?: string) {
  settingsSection = sectionId
  tab.value = 'settings'
}
function scrollToSettingsSection() {
  if (settingsSection)
    document.getElementById(settingsSection)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  settingsSection = undefined
}

async function reload() {
  try {
    profiles.value = await listProfiles()
  }
  catch (e) {
    protection.failed()
    error.value = AppError.from(e, 'error.profile-load')
    return false
  }
  if (!current.value)
    activeId.value = profiles.value[0]?.id ?? ''
  return true
}
async function openProfile(profileId: string) {
  if (!await reload())
    return
  activeId.value = profileId
  if (tab.value === 'settings')
    tab.value = 'map'
}
// Imports can finish after the settings page has unmounted.
async function finishImport(profileId: string, activate = true) {
  const replacingCurrent = profileId === activeId.value
  if (activate)
    await openProfile(profileId)
  else
    await reload()
  if (replacingCurrent)
    routeRevision.value++
}
onMounted(async () => {
  try {
    protection.start()
    await reload()
  }
  catch (e) {
    protection.failed()
    error.value = AppError.from(e, 'error.profile-load')
  }
  finally {
    busy.value = false
    if (!compact.value && profiles.value.some(profile => profile.zeldaNotesAccountId))
      void notesSync.refreshStatus('silent')
    if (!compact.value) {
      const schedule = globalThis.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1200))
      schedule(() => {
        warmMaterials()
        if (hasRoute.value)
          warmRoute()
      })
    }
  }
})
</script>

<template>
  <div class="app-shell" :class="{ 'is-map': isMapTab }" :data-game="game" :style="{ '--panel-width': `${panelWidth}px` }">
    <a class="skip-link" href="#app-main">{{ t('app.skip-to-content') }}</a>
    <TabsRoot v-model="tab" class="app-frame">
      <aside v-if="!compact" class="app-rail" :aria-label="t('profile.contents')">
        <TabsList class="rail-nav" :aria-label="t('profile.contents')">
          <TabsTrigger value="map" :aria-label="t('map.title')" @click="tab === 'map' && !panelOpen && (panelOpen = true)">
            <span class="i-lucide:map" aria-hidden="true" /><span>{{ t('map.title') }}</span>
          </TabsTrigger>
          <TabsTrigger value="equipment" :aria-label="t('gear.tab')" @click="tab === 'equipment' && !panelOpen && (panelOpen = true)">
            <span class="i-lucide:swords" aria-hidden="true" /><span>{{ t('gear.tab') }}</span>
          </TabsTrigger>
          <TabsTrigger value="materials" :aria-label="t('material.tab')" @pointerenter="warmMaterials(game)" @focus="warmMaterials(game)" @click="tab === 'materials' && !panelOpen && (panelOpen = true)">
            <span class="i-lucide:sprout" aria-hidden="true" /><span>{{ t('material.tab') }}</span>
          </TabsTrigger>
          <TabsTrigger v-if="hasRoute" value="route" :aria-label="t('route.tab')" @pointerenter="warmRoute()" @focus="warmRoute()" @click="tab === 'route' && !panelOpen && (panelOpen = true)">
            <span class="i-lucide:route" aria-hidden="true" /><span>{{ t('route.tab') }}</span>
          </TabsTrigger>
          <TabsTrigger value="progress" :aria-label="t('progress.tab')">
            <span class="i-lucide:book-open" aria-hidden="true" /><span>{{ t('progress.tab') }}</span>
          </TabsTrigger>
        </TabsList>
        <button
          v-if="(tab === 'map' || tab === 'materials' || tab === 'equipment' || tab === 'route') && !panelOpen"
          type="button"
          class="rail-tool rail-expand"
          :aria-label="tab === 'route' ? t('route.expand') : tab === 'equipment' ? t('gear.expand') : tab === 'materials' ? t('material.expand') : t('explore.expand')"
          :title="tab === 'route' ? t('route.expand') : tab === 'equipment' ? t('gear.expand') : tab === 'materials' ? t('material.expand') : t('explore.expand')"
          @click="panelOpen = true"
        >
          <span class="i-lucide:panel-left-open" aria-hidden="true" />
        </button>
        <div class="rail-tools">
          <button
            type="button"
            class="rail-tool"
            :class="{ 'is-active': tab === 'settings' }"
            :aria-current="tab === 'settings' ? 'page' : undefined"
            :aria-label="t('settings.title')"
            :title="t('settings.title')"
            @click="tab = 'settings'"
          >
            <span class="i-lucide:settings" aria-hidden="true" />
          </button>
          <a class="rail-tool" href="https://github.com/jinghaihan/botw-totk-tracker" target="_blank" rel="noopener noreferrer" :aria-label="t('app.github')" :title="t('app.github')">
            <span class="i-lucide:github" aria-hidden="true" />
          </a>
        </div>
      </aside>
      <header v-if="compact" class="app-header">
        <PopoverRoot modal>
          <PopoverTrigger class="icon-button mobile-nav-trigger" :aria-label="t('mobile.navigation')">
            <span class="i-lucide:menu" aria-hidden="true" />
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent class="mobile-nav-popup" align="start" :side-offset="8" :collision-padding="10" :aria-label="t('mobile.navigation')">
              <nav class="mobile-navigation" :aria-label="t('mobile.navigation')">
                <PopoverClose :aria-current="tab === 'map' ? 'page' : undefined" @click="tab = 'map'">
                  <span class="i-lucide:map" aria-hidden="true" />{{ t('map.title') }}
                </PopoverClose>
                <PopoverClose :aria-current="tab === 'checklist' ? 'page' : undefined" @click="tab = 'checklist'">
                  <span class="i-lucide:list-checks" aria-hidden="true" />{{ t('explore.checklist') }}
                </PopoverClose>
                <PopoverClose :aria-current="tab === 'equipment' ? 'page' : undefined" @click="tab = 'equipment'">
                  <span class="i-lucide:swords" aria-hidden="true" />{{ t('gear.tab') }}
                </PopoverClose>
                <PopoverClose :aria-current="tab === 'materials' ? 'page' : undefined" @click="tab = 'materials'">
                  <span class="i-lucide:sprout" aria-hidden="true" />{{ t('material.tab') }}
                </PopoverClose>
                <PopoverClose v-if="hasRoute" :aria-current="tab === 'route' ? 'page' : undefined" @click="tab = 'route'">
                  <span class="i-lucide:route" aria-hidden="true" />{{ t('route.tab') }}
                </PopoverClose>
                <PopoverClose :aria-current="tab === 'progress' ? 'page' : undefined" @click="tab = 'progress'">
                  <span class="i-lucide:book-open" aria-hidden="true" />{{ t('progress.tab') }}
                </PopoverClose>
              </nav>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
        <div class="header-main">
          <ProfileSwitcher v-if="profiles.length" v-model="activeId" compact :options="options" :disabled="quickExporting" @import="importCurrentProfile" @export="exportCurrentProfile" /><SelectField v-else v-model="browseGame" class="header-profile" :label="t('game.select')" :options="[{ value: 'botw', label: `${t('game.botw')} · ${t('game.normal-mode')}` }, { value: 'botw-master', label: `${t('game.botw')} · ${t('game.master-mode')}` }, { value: 'totk', label: t('game.totk') }]" />
        </div>
        <div class="mobile-header-actions">
          <button v-if="tab === 'map' || tab === 'checklist'" class="mobile-filter-button" :aria-expanded="filtersOpen" aria-haspopup="dialog" @click="filtersOpen = true">
            <span class="i-lucide:sliders-horizontal" aria-hidden="true" />{{ t('mobile.filters') }}
          </button>
          <button class="icon-button" :aria-label="t('settings.title')" :aria-current="tab === 'settings' ? 'page' : undefined" @click="tab = tab === 'settings' ? 'map' : 'settings'">
            <span class="i-lucide:settings" aria-hidden="true" />
          </button>
        </div>
      </header>
      <main id="app-main" class="app-main" tabindex="-1">
        <div v-if="quickError" class="error-message app-error" role="alert">
          {{ t(quickError.key, quickError.values) }}
          <button type="button" class="icon-button" :aria-label="t('point.close')" @click="quickError = undefined">
            <span class="i-lucide:x" aria-hidden="true" />
          </button>
        </div>
        <div v-if="!busy && (protection.databaseError.value || (tab !== 'settings' && (protection.fileError.value || protection.missing.value)))" class="error-message app-error protection-alert" role="alert">
          <span v-if="error">{{ t(error.key, error.values) }}</span>
          <span v-else-if="protection.databaseError.value">{{ t('protection.database-error') }}</span>
          <span v-else-if="protection.missing.value">{{ t('protection.missing') }}</span>
          <span v-else-if="protection.fileError.value">{{ t(protection.fileError.value.key, protection.fileError.value.values) }}</span>
          <button v-if="protection.memory.value" type="button" @click="protection.emergency">
            {{ t('protection.emergency') }}
          </button>
          <button v-if="tab !== 'settings'" type="button" @click="openSettings('settings-import')">
            {{ t('settings.import-section') }}
          </button>
        </div>
        <div v-if="!busy || current" class="map-page" :hidden="!isMapTab">
          <MapCanvas
            :game="game"
            :layer="activeMapLayer"
            :panel-open="!compact && panelOpen"
            :visible="isMapTab"
            :hide-map-on-mobile="tab === 'checklist'"
            :docked-bottom-on-mobile="tab === 'materials' || tab === 'equipment' || tab === 'route'"
          >
            <ExplorerPanel
              :key="explorerKey"
              v-model:filters-open="filtersOpen"
              v-model:panel-open="panelOpen"
              :mobile-page="tab"
              :active="tab === 'map' || tab === 'checklist'"
              :profile="current"
              :game="game"
              :mode="mode"
              @navigate="tab = $event"
              @layer="exploreLayer = $event"
            >
              <template v-if="!compact" #drawer-top>
                <div class="drawer-top">
                  <ProfileSwitcher v-if="profiles.length" v-model="activeId" :compact="false" :options="options" :disabled="quickExporting" @import="importCurrentProfile" @export="exportCurrentProfile" /><SelectField v-else v-model="browseGame" class="drawer-profile" :label="t('game.select')" :options="[{ value: 'botw', label: `${t('game.botw')} · ${t('game.normal-mode')}` }, { value: 'botw-master', label: `${t('game.botw')} · ${t('game.master-mode')}` }, { value: 'totk', label: t('game.totk') }]" />
                  <NotesSyncPopover v-if="showHeaderSync && current" :profile="current" @manage="openSettings('settings-notes')" />
                  <button type="button" class="icon-button panel-collapse" :aria-label="t('explore.collapse')" :title="t('explore.collapse')" @click="panelOpen = false">
                    <span class="i-lucide:panel-left-close" aria-hidden="true" />
                  </button>
                </div>
                <PanelResize v-model="panelWidth" :steps="panelWidths" />
              </template>
            </ExplorerPanel>
            <ResourceMap
              v-if="materialsVisited && !busy"
              :key="`material:${explorerKey}`"
              v-model:layer="materialLayer"
              v-model:panel-open="panelOpen"
              kind="material"
              :game="game"
              :active="tab === 'materials'"
              :profile="current"
            >
              <template v-if="!compact" #drawer-top>
                <div class="drawer-top">
                  <ProfileSwitcher v-if="profiles.length" v-model="activeId" :compact="false" :options="options" :disabled="quickExporting" @import="importCurrentProfile" @export="exportCurrentProfile" /><SelectField v-else v-model="browseGame" class="drawer-profile" :label="t('game.select')" :options="[{ value: 'botw', label: `${t('game.botw')} · ${t('game.normal-mode')}` }, { value: 'botw-master', label: `${t('game.botw')} · ${t('game.master-mode')}` }, { value: 'totk', label: t('game.totk') }]" />
                  <NotesSyncPopover v-if="showHeaderSync && current" :profile="current" @manage="openSettings('settings-notes')" />
                  <button type="button" class="icon-button panel-collapse" :aria-label="t('material.collapse')" :title="t('material.collapse')" @click="panelOpen = false">
                    <span class="i-lucide:panel-left-close" aria-hidden="true" />
                  </button>
                </div>
                <PanelResize v-model="panelWidth" :steps="panelWidths" />
              </template>
            </ResourceMap>
            <ResourceMap
              v-if="equipmentVisited && !busy"
              :key="`equipment:${explorerKey}`"
              v-model:layer="equipmentLayer"
              v-model:panel-open="panelOpen"
              kind="equipment"
              :game="game"
              :active="tab === 'equipment'"
              :profile="current"
              :mode="mode"
            >
              <template v-if="!compact" #drawer-top>
                <div class="drawer-top">
                  <ProfileSwitcher v-if="profiles.length" v-model="activeId" :compact="false" :options="options" :disabled="quickExporting" @import="importCurrentProfile" @export="exportCurrentProfile" /><SelectField v-else v-model="browseGame" class="drawer-profile" :label="t('game.select')" :options="[{ value: 'botw', label: `${t('game.botw')} · ${t('game.normal-mode')}` }, { value: 'botw-master', label: `${t('game.botw')} · ${t('game.master-mode')}` }, { value: 'totk', label: t('game.totk') }]" />
                  <NotesSyncPopover
                    v-if="showHeaderSync && current" :profile="current"
                    :mode="mode" @manage="openSettings('settings-notes')"
                  />
                  <button type="button" class="icon-button panel-collapse" :aria-label="t('gear.collapse')" :title="t('gear.collapse')" @click="panelOpen = false">
                    <span class="i-lucide:panel-left-close" aria-hidden="true" />
                  </button>
                </div>
                <PanelResize v-model="panelWidth" :steps="panelWidths" />
              </template>
            </ResourceMap>
            <CollectionRoute
              v-if="hasRoute && routeVisited && !busy"
              :key="`${explorerKey}:${routeRevision}`"
              v-model:panel-open="panelOpen"
              v-model:layer="routeLayer"
              :game="game"
              :active="tab === 'route'"
              :profile="current"
              :mode="mode"
            >
              <template v-if="!compact" #drawer-top>
                <div class="drawer-top">
                  <ProfileSwitcher v-if="profiles.length" v-model="activeId" :compact="false" :options="options" :disabled="quickExporting" @import="importCurrentProfile" @export="exportCurrentProfile" /><SelectField v-else v-model="browseGame" class="drawer-profile" :label="t('game.select')" :options="[{ value: 'botw', label: `${t('game.botw')} · ${t('game.normal-mode')}` }, { value: 'botw-master', label: `${t('game.botw')} · ${t('game.master-mode')}` }, { value: 'totk', label: t('game.totk') }]" />
                  <NotesSyncPopover v-if="showHeaderSync && current" :profile="current" @manage="openSettings('settings-notes')" />
                  <button type="button" class="icon-button panel-collapse" :aria-label="t('route.collapse')" :title="t('route.collapse')" @click="panelOpen = false">
                    <span class="i-lucide:panel-left-close" aria-hidden="true" />
                  </button>
                </div>
                <PanelResize v-model="panelWidth" :steps="panelWidths" />
              </template>
            </CollectionRoute>
          </MapCanvas>
        </div>
        <div v-if="tab === 'progress' && !busy" class="journal-page">
          <SaveContents v-if="current" :key="current.id" :profile="current">
            <SelectField v-if="!compact" v-model="activeId" class="journal-profile" :label="t('profile.switch')" :options="options" />
          </SaveContents>
          <div v-else class="journal-empty">
            <span class="journal-empty-badge" aria-hidden="true">
              <span class="i-lucide:book-open" />
            </span>
            <h2>{{ t('profile.empty') }}</h2>
            <p>{{ t('progress.empty-description') }}</p>
            <div class="journal-empty-actions">
              <button type="button" class="button primary" @click="openSettings('settings-import')">
                <span class="i-lucide:upload" aria-hidden="true" />{{ t('import.save') }}
              </button>
              <button type="button" class="button secondary" @click="openSettings()">
                <span class="i-lucide:settings" aria-hidden="true" />{{ t('settings.title') }}
              </button>
            </div>
          </div>
        </div>
        <SettingsPage
          v-if="tab === 'settings' && !busy"
          :finish-import="finishImport"
          :profiles="profiles"
          :active-id="activeId"
          :game="game"
          :mode="mode"
          @vue:mounted="scrollToSettingsSection"
          @changed="reload"
          @created="openProfile"
          @select="activeId = $event"
        />
        <div v-if="busy" class="map-loading" role="status">
          {{ t('common.loading') }}
        </div>
      </main>
    </TabsRoot>
    <ProfileImport ref="quickImport" @updated="id => finishImport(id, false)" />
    <NotesSyncConflicts />
  </div>
</template>
