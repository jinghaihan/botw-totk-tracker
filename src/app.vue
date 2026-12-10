<script setup lang="ts">
import type { MapLayer } from '@/domain/game'
import type { SaveProfile } from '@/storage/profiles'
import { DialogClose, DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { h } from 'vue'
import AtlasSelect from '@/components/atlas-select.vue'
import ImportDialog from '@/components/import-dialog.vue'
import LanguageToggle from '@/components/language-toggle.vue'
import MapCanvas from '@/components/map-canvas.vue'
import PanelResize from '@/components/panel-resize.vue'
import ProfileManager from '@/components/profile-manager.vue'
import SaveContents from '@/components/save-contents.vue'
import { ATLAS_CATALOG_KEY, provideAtlasCatalog } from '@/composables/atlas-catalog'
import { AppError } from '@/domain/errors'
import { loadMaterials } from '@/games/materials'
import { currentLocale, setLocale, tr as t } from '@/modules/i18n'
import { downloadBackup } from '@/storage/backup'
import { listProfiles } from '@/storage/profiles'
import './assets/app.css'
import './assets/mobile.css'

const PanelLoading = defineComponent({
  setup() {
    return () => h('div', { class: 'explorer' }, [
      h('aside', { class: 'exploration-panel' }, [
        h('p', { class: 'panel-loading', role: 'status' }, t('common.loading')),
      ]),
    ])
  },
})

const loadMaterialAtlas = () => import('@/components/material-atlas.vue')
const loadCollectionRoute = () => import('@/components/collection-route.vue')
const ExplorerPanel = defineAsyncComponent(() => import('@/components/explorer-panel.vue'))
const MaterialAtlas = defineAsyncComponent({ loader: loadMaterialAtlas, loadingComponent: PanelLoading, delay: 80 })
const CollectionRoute = defineAsyncComponent({ loader: loadCollectionRoute, loadingComponent: PanelLoading, delay: 80 })

let materialsWarmed = false
let routeWarmed = false
function warmMaterials(includeData = false) {
  if (!materialsWarmed) {
    materialsWarmed = true
    void loadMaterialAtlas()
  }
  if (includeData)
    void loadMaterials()
}
function warmRoute() {
  if (!routeWarmed) {
    routeWarmed = true
    void loadCollectionRoute()
  }
}
const profiles = shallowRef<SaveProfile[]>([])
const activeId = useLocalStorage('wilds-atlas:active-profile', '')
const current = computed(() => profiles.value.find(p => p.id === activeId.value))
const progressSubtitle = computed(() => {
  const profile = current.value
  if (!profile)
    return ''
  if (profile.game !== 'botw' || profile.mode === 'unknown')
    return profile.name
  const modeLabel = t(profile.mode === 'master' ? 'game.master-mode' : 'game.normal-mode')
  return profile.name.toLocaleLowerCase().includes(modeLabel.toLocaleLowerCase())
    ? profile.name
    : `${profile.name} · ${modeLabel}`
})
const options = computed(() => profiles.value.map(p => ({ value: p.id, label: p.name })))
const gameName = computed(() => current.value?.game === 'totk' ? t('game.totk') : current.value?.game === 'botw' ? t('game.botw') : t('game.hyrule-adventure'))
const error = shallowRef<AppError>()
const busy = ref(true)
const importOpen = ref(false)
const importer = ref<InstanceType<typeof ImportDialog>>()
const browseGame = useLocalStorage('wilds-atlas:browse-game', 'botw')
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
provide(ATLAS_CATALOG_KEY, provideAtlasCatalog(() => ({ game: game.value, mode: mode.value, profile: current.value }), acceptManualProfile))

const exporting = ref(false)
async function download() {
  if (exporting.value)
    return
  exporting.value = true
  error.value = undefined
  try {
    await downloadBackup()
  }
  catch (e) {
    error.value = AppError.from(e, 'error.operation-failed')
  }
  finally {
    exporting.value = false
  }
}
useHead(() => ({ title: t('app.title'), htmlAttrs: { 'data-game': game.value } }))

const managerOpen = ref(false)
const panelOpen = ref(true)
const urlParams = useUrlSearchParams('history')
const compact = useMediaQuery('(max-width: 760px)')
const preferredPanelWidth = useLocalStorage('wilds-atlas:panel-width', 336)
const panelWidths = [224, 280, 336]
const panelWidth = computed({
  get: () => {
    const preferred = Number.isFinite(preferredPanelWidth.value) ? preferredPanelWidth.value : 336
    return panelWidths.reduce((nearest, width) => Math.abs(width - preferred) < Math.abs(nearest - preferred) ? width : nearest)
  },
  set: (width: number) => { preferredPanelWidth.value = width },
})
const explorer = ref<InstanceType<typeof ExplorerPanel>>()
const moreOpen = ref(false)
const validTabs = ['atlas', 'checklist', 'materials', 'route', 'progress']
const hasRoute = computed(() => game.value === 'botw')
const tab = ref(validTabs.includes(String(urlParams.view)) ? String(urlParams.view) : 'atlas')
const materialsVisited = ref(tab.value === 'materials')
const routeVisited = ref(tab.value === 'route')
const exploreLayer = ref<MapLayer>('surface')
const activeMapLayer = computed<MapLayer>(() => (tab.value === 'atlas' || tab.value === 'checklist') && game.value === 'totk' ? exploreLayer.value : 'surface')

watch([busy, hasRoute], ([loading, available]) => {
  if (!loading && !available && (tab.value === 'route' || tab.value === 'materials'))
    tab.value = 'atlas'
})
watch(compact, (mobile) => {
  if (!mobile && tab.value === 'checklist')
    tab.value = 'atlas'
  moreOpen.value = false
})
watch(tab, (value) => {
  if (value === 'materials')
    materialsVisited.value = true
  else if (value === 'route')
    routeVisited.value = true
  if (value === 'atlas')
    delete urlParams.view
  else urlParams.view = value
})
watch(() => urlParams.view, (value) => {
  const next = validTabs.includes(String(value)) ? String(value) : 'atlas'
  tab.value = (next === 'route' || next === 'materials') && !busy.value && !hasRoute.value ? 'atlas' : next
})
async function reload() {
  profiles.value = await listProfiles()
  if (!current.value)
    activeId.value = profiles.value[0]?.id ?? ''
}
async function openProfile(profileId: string) {
  await reload()
  activeId.value = profileId
  tab.value = 'atlas'
}
onMounted(async () => {
  try {
    await reload()
  }
  catch (e) {
    error.value = AppError.from(e, 'error.profile-load')
  }
  finally {
    busy.value = false
    if (hasRoute.value && !compact.value) {
      const schedule = globalThis.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1200))
      schedule(() => {
        warmMaterials()
        warmRoute()
      })
    }
  }
})
</script>

<template>
  <div class="atlas-app" :class="{ 'is-map': tab !== 'progress' }" :data-game="game" :style="{ '--panel-width': `${panelWidth}px` }">
    <a class="skip-link" href="#atlas-main">{{ t('app.skip-to-content') }}</a>
    <TabsRoot v-model="tab" class="app-frame">
      <aside v-if="!compact" class="atlas-rail" :aria-label="t('profile.contents')">
        <TabsList class="rail-nav" :aria-label="t('profile.contents')">
          <TabsTrigger value="atlas" :aria-label="t('map.title')" @click="tab === 'atlas' && !panelOpen && (panelOpen = true)">
            <span class="i-lucide:map" aria-hidden="true" /><span>{{ t('map.title') }}</span>
          </TabsTrigger>
          <TabsTrigger v-if="hasRoute" value="materials" :aria-label="t('material.tab')" @pointerenter="warmMaterials(true)" @focus="warmMaterials(true)" @click="tab === 'materials' && !panelOpen && (panelOpen = true)">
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
          v-if="(tab === 'atlas' || tab === 'materials' || tab === 'route') && !panelOpen"
          type="button"
          class="rail-tool rail-expand"
          :aria-label="tab === 'route' ? t('route.expand') : tab === 'materials' ? t('material.expand') : t('explore.expand')"
          :title="tab === 'route' ? t('route.expand') : tab === 'materials' ? t('material.expand') : t('explore.expand')"
          @click="panelOpen = true"
        >
          <span class="i-lucide:panel-left-open" aria-hidden="true" />
        </button>
        <div class="rail-tools">
          <button type="button" class="rail-tool" :aria-label="t('import.open-picker')" :title="t('import.open-picker')" @click="importer?.openPicker()">
            <span class="i-lucide:upload" aria-hidden="true" />
          </button>
          <button type="button" class="rail-tool" :aria-label="t('profile.export')" :title="t('profile.export')" :disabled="exporting || !profiles.length" @click="download">
            <span class="i-lucide:save" aria-hidden="true" />
          </button>
          <button type="button" class="rail-tool" :aria-label="t('profile.manage')" :title="t('profile.manage')" @click="managerOpen = true">
            <span class="i-lucide:settings-2" aria-hidden="true" />
          </button>
          <span class="rail-divider" aria-hidden="true" />
          <LanguageToggle class="rail-tool" side="right" />
          <a class="rail-tool" href="https://github.com/jinghaihan/botw-totk-tracker" target="_blank" rel="noopener noreferrer" :aria-label="t('app.github')" :title="t('app.github')">
            <span class="i-lucide:github" aria-hidden="true" />
          </a>
        </div>
      </aside>
      <header v-if="compact" class="atlas-header">
        <div class="header-main">
          <AtlasSelect v-if="profiles.length" v-model="activeId" class="header-profile" :label="t('profile.switch')" :options="options" /><AtlasSelect v-else v-model="browseGame" class="header-profile" :label="t('game.select')" :options="[{ value: 'botw', label: `${t('game.botw')} · ${t('game.normal-mode')}` }, { value: 'botw-master', label: `${t('game.botw')} · ${t('game.master-mode')}` }, { value: 'totk', label: t('game.totk') }]" />
        </div>
        <div class="mobile-header-actions">
          <button v-if="tab === 'atlas' || tab === 'checklist'" class="mobile-filter-button" @click="explorer?.openFilters()">
            <span class="i-lucide:sliders-horizontal" aria-hidden="true" />{{ t('mobile.filters') }}
          </button>
          <button class="icon-button" :aria-label="t('mobile.more')" @click="moreOpen = true">
            <span class="i-lucide:ellipsis" aria-hidden="true" />
          </button>
        </div>
      </header>
      <main id="atlas-main" class="atlas-main" tabindex="-1">
        <p v-if="error" class="error-message app-error" role="alert">
          {{ t(error.key, error.values) }}
        </p>
        <div v-if="!busy || current" class="map-page" :hidden="tab === 'progress'">
          <MapCanvas
            :game="game"
            :layer="activeMapLayer"
            :panel-open="!compact && panelOpen"
            :visible="tab !== 'progress'"
            :hide-map-on-mobile="tab === 'checklist'"
            :docked-bottom-on-mobile="tab === 'materials' || tab === 'route'"
          >
            <ExplorerPanel
              ref="explorer"
              :key="explorerKey"
              v-model:panel-open="panelOpen"
              :mobile-page="tab"
              :active="tab === 'atlas' || tab === 'checklist'"
              :profile="current"
              :game="game"
              :mode="mode"
              @navigate="tab = $event"
              @layer="exploreLayer = $event"
            >
              <template v-if="!compact" #drawer-top>
                <div class="drawer-top">
                  <AtlasSelect v-if="profiles.length" v-model="activeId" class="drawer-profile" :label="t('profile.switch')" :options="options" /><AtlasSelect v-else v-model="browseGame" class="drawer-profile" :label="t('game.select')" :options="[{ value: 'botw', label: `${t('game.botw')} · ${t('game.normal-mode')}` }, { value: 'botw-master', label: `${t('game.botw')} · ${t('game.master-mode')}` }, { value: 'totk', label: t('game.totk') }]" />
                  <button type="button" class="icon-button panel-collapse" :aria-label="t('explore.collapse')" :title="t('explore.collapse')" @click="panelOpen = false">
                    <span class="i-lucide:panel-left-close" aria-hidden="true" />
                  </button>
                </div>
                <PanelResize v-model="panelWidth" :steps="panelWidths" />
              </template>
            </ExplorerPanel>
            <MaterialAtlas
              v-if="hasRoute && materialsVisited && !busy"
              :key="explorerKey"
              v-model:panel-open="panelOpen"
              :active="tab === 'materials'"
              :profile="current"
            >
              <template v-if="!compact" #drawer-top>
                <div class="drawer-top">
                  <AtlasSelect v-if="profiles.length" v-model="activeId" class="drawer-profile" :label="t('profile.switch')" :options="options" /><AtlasSelect v-else v-model="browseGame" class="drawer-profile" :label="t('game.select')" :options="[{ value: 'botw', label: `${t('game.botw')} · ${t('game.normal-mode')}` }, { value: 'botw-master', label: `${t('game.botw')} · ${t('game.master-mode')}` }, { value: 'totk', label: t('game.totk') }]" />
                  <button type="button" class="icon-button panel-collapse" :aria-label="t('material.collapse')" :title="t('material.collapse')" @click="panelOpen = false">
                    <span class="i-lucide:panel-left-close" aria-hidden="true" />
                  </button>
                </div>
                <PanelResize v-model="panelWidth" :steps="panelWidths" />
              </template>
            </MaterialAtlas>
            <CollectionRoute
              v-if="hasRoute && routeVisited && !busy"
              :key="explorerKey"
              v-model:panel-open="panelOpen"
              :active="tab === 'route'"
              :profile="current"
              :mode="mode"
            >
              <template v-if="!compact" #drawer-top>
                <div class="drawer-top">
                  <AtlasSelect v-if="profiles.length" v-model="activeId" class="drawer-profile" :label="t('profile.switch')" :options="options" /><AtlasSelect v-else v-model="browseGame" class="drawer-profile" :label="t('game.select')" :options="[{ value: 'botw', label: `${t('game.botw')} · ${t('game.normal-mode')}` }, { value: 'botw-master', label: `${t('game.botw')} · ${t('game.master-mode')}` }, { value: 'totk', label: t('game.totk') }]" />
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
          <header class="journal-heading">
            <div>
              <span class="eyebrow">{{ gameName }}</span><h1>{{ t('progress.tab') }}</h1><p v-if="current">
                {{ progressSubtitle }}
              </p>
            </div>
            <AtlasSelect v-if="!compact && profiles.length" v-model="activeId" class="journal-profile" :label="t('profile.switch')" :options="options" />
          </header>
          <SaveContents v-if="current" :key="current.id" :profile="current" />
          <div v-else class="journal-empty">
            <span class="journal-empty-badge" aria-hidden="true">
              <span class="i-lucide:book-open" />
            </span>
            <h2>{{ t('profile.empty') }}</h2>
            <p>{{ t('progress.empty-description') }}</p>
            <div class="journal-empty-actions">
              <button type="button" class="button primary" @click="importer?.openPicker()">
                <span class="i-lucide:upload" aria-hidden="true" />{{ t('import.save') }}
              </button>
              <button type="button" class="button secondary" @click="managerOpen = true">
                <span class="i-lucide:settings-2" aria-hidden="true" />{{ t('profile.manage') }}
              </button>
            </div>
          </div>
        </div>
        <div v-if="busy" class="map-loading" role="status">
          {{ t('common.loading') }}
        </div>
      </main>
      <nav v-if="compact" class="mobile-navigation" :class="{ 'has-route': hasRoute }" :aria-label="t('profile.contents')">
        <button :aria-current="tab === 'atlas' ? 'page' : undefined" @click="tab = 'atlas'">
          <span class="i-lucide:map" aria-hidden="true" />{{ t('map.title') }}
        </button>
        <button :aria-current="tab === 'checklist' ? 'page' : undefined" @click="tab = 'checklist'">
          <span class="i-lucide:list-checks" aria-hidden="true" />{{ t('explore.checklist') }}
        </button>
        <button v-if="hasRoute" :aria-current="tab === 'materials' ? 'page' : undefined" @click="tab = 'materials'">
          <span class="i-lucide:sprout" aria-hidden="true" />{{ t('material.tab') }}
        </button>
        <button v-if="hasRoute" :aria-current="tab === 'route' ? 'page' : undefined" @click="tab = 'route'">
          <span class="i-lucide:route" aria-hidden="true" />{{ t('route.tab') }}
        </button>
        <button :aria-current="tab === 'progress' ? 'page' : undefined" @click="tab = 'progress'">
          <span class="i-lucide:book-open" aria-hidden="true" />{{ t('progress.tab') }}
        </button>
      </nav>
    </TabsRoot>
    <DialogRoot v-if="compact" v-model:open="moreOpen">
      <DialogPortal>
        <DialogOverlay class="dialog-overlay mobile-sheet-overlay" />
        <DialogContent class="dialog-content mobile-sheet mobile-menu" :aria-describedby="undefined">
          <header class="mobile-sheet-heading">
            <DialogTitle>{{ t('mobile.more') }}</DialogTitle>
            <DialogClose class="icon-button" :aria-label="t('point.close')">
              <span class="i-lucide:x" aria-hidden="true" />
            </DialogClose>
          </header>
          <div class="mobile-menu-actions">
            <button @click="moreOpen = false; managerOpen = true">
              <span class="i-lucide:settings-2" aria-hidden="true" />{{ t('profile.manage') }}
            </button>
            <button :disabled="exporting || !profiles.length" @click="moreOpen = false; download()">
              <span class="i-lucide:save" aria-hidden="true" />{{ t('profile.export') }}
            </button>
            <button @click="moreOpen = false; importer?.openPicker()">
              <span class="i-lucide:upload" aria-hidden="true" />{{ t('import.open-picker') }}
            </button>
          </div>
          <label class="mobile-language">
            <span><span class="i-lucide:languages" aria-hidden="true" />{{ t('mobile.language') }}</span>
            <AtlasSelect :model-value="currentLocale" :label="t('mobile.language')" :options="[{ value: 'zh-CN', label: '简体中文' }, { value: 'zh-TW', label: '繁體中文' }, { value: 'ja-JP', label: '日本語' }, { value: 'ko-KR', label: '한국어' }, { value: 'en-US', label: 'English' }]" @update:model-value="setLocale" />
          </label>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
    <ImportDialog ref="importer" v-model:open="importOpen" :profiles="profiles" :active-id="activeId" @selected="managerOpen = false" @imported="openProfile" />
    <ProfileManager
      v-model:open="managerOpen"
      :profiles="profiles"
      :active-id="activeId"
      :game="game"
      :mode="mode"
      @changed="reload"
      @created="openProfile"
      @import="importer?.openPicker()"
      @select="activeId = $event"
    />
  </div>
</template>
