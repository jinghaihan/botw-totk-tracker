<script setup lang="ts">
import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint, GameMode, PointAnnotation } from '@/domain/game'
import type { SaveProfile } from '@/storage/profiles'
import { useLocalStorage, useMediaQuery } from '@vueuse/core'
import { liveQuery } from 'dexie'
import MapLandmarkMenu from '@/components/map-landmark-menu.vue'
import MaterialBrowser from '@/components/material-browser.vue'
import PointDetail from '@/components/point-detail.vue'
import WorldMap from '@/components/world-map.vue'
import { useGameLabels } from '@/composables/game-labels'
import { resolveRows } from '@/domain/exploration'
import { loadCatalog } from '@/games/catalog'
import { defaultMaterialLandmarkCategories, surfaceLandmarkCategories, surfaceLandmarks } from '@/games/map-landmarks'
import { tr as t } from '@/modules/i18n'
import { createProfile, db, listAnnotations, putAnnotation } from '@/storage/profiles'

const props = defineProps<{ profile?: SaveProfile, mode: GameMode, active: boolean }>()
const emit = defineEmits<{ profileCreated: [profile: SaveProfile] }>()
const panelOpen = defineModel<boolean>('panelOpen', { default: true })
const compact = useMediaQuery('(max-width: 760px)')
const gameLabels = useGameLabels('botw')
const catalog = shallowRef<CatalogPoint[]>([])
const annotations = shallowRef<PointAnnotation[]>([])
const materialRows = shallowRef<ProgressRow[]>([])
const landmarkCategories = useLocalStorage<string[]>('wilds-atlas:material-landmarks', [...defaultMaterialLandmarkCategories])
const landmarkMenuOpen = ref(false)
const selected = ref('')
const detailOpen = ref(false)
const focus = ref<[number, number]>()
const focusFromList = ref(false)
const saving = reactive(new Set<string>())
const creatingProfile = ref(false)
let unsubscribe: (() => void) | undefined
let generation = 0

const points = computed(() => catalog.value.map(gameLabels.localize))
const catalogRows = computed(() => resolveRows(props.profile?.snapshot, points.value, annotations.value))
const availableLandmarkCategories = computed(() => surfaceLandmarkCategories(catalogRows.value))
const landmarks = computed(() => surfaceLandmarks(catalogRows.value, landmarkCategories.value))
const current = computed(() => materialRows.value.find(row => row.point.id === selected.value) ?? catalogRows.value.find(row => row.point.id === selected.value))
const children = computed(() => current.value && !current.value.point.material ? catalogRows.value.filter(row => row.point.parentId === selected.value) : [])

async function loadLandmarks() {
  const revision = ++generation
  const activeMode = props.profile?.mode ?? props.mode
  try {
    const data = await loadCatalog('botw', activeMode)
    if (revision === generation)
      catalog.value = data
  }
  catch {
    // Reference landmarks are optional and must not block material lookup.
  }
}

watch(() => [props.profile?.id, props.profile?.mode, props.mode], loadLandmarks, { immediate: true })
watch(() => props.profile?.id, (id) => {
  unsubscribe?.()
  annotations.value = []
  if (!id)
    return
  const subscription = liveQuery(() => listAnnotations(id)).subscribe({
    next: (value) => { annotations.value = value },
  })
  unsubscribe = () => subscription.unsubscribe()
}, { immediate: true })

watch(() => props.active, (active) => {
  if (!active) {
    detailOpen.value = false
    landmarkMenuOpen.value = false
  }
})

watch(detailOpen, (open) => {
  if (!open)
    focus.value = undefined
})

function onMaterialRows(rows: ProgressRow[]) {
  const previousSelected = selected.value
  materialRows.value = rows
  if (previousSelected && previousSelected.startsWith('material:') && !rows.some(row => row.point.id === previousSelected)) {
    selected.value = ''
    detailOpen.value = false
    focus.value = undefined
  }
}

function select(id: string, fromList = false) {
  selected.value = id
  detailOpen.value = true
  landmarkMenuOpen.value = false
  const point = materialRows.value.find(row => row.point.id === id)?.point ?? points.value.find(item => item.id === id)
  if (point?.at) {
    focusFromList.value = fromList
    focus.value = [...point.at]
  }
}

async function toggleLandmarkCompletion(row: ProgressRow) {
  const profileId = props.profile?.id
  const pointId = row.point.id
  if (creatingProfile.value || saving.has(pointId))
    return
  if (!profileId) {
    creatingProfile.value = true
    try {
      const profile = await db.transaction('rw', [db.profiles, db.annotations], async () => {
        const created = await createProfile('botw', t('game.botw'), props.mode)
        await putAnnotation({ profileId: created.id, pointId, status: 'complete', updatedAt: new Date().toISOString() })
        return created
      })
      emit('profileCreated', profile)
      await nextTick()
      annotations.value = await listAnnotations(profile.id)
    }
    finally {
      creatingProfile.value = false
    }
    return
  }
  saving.add(pointId)
  try {
    const status = row.status === 'incomplete' ? 'complete' : row.automatic === 'complete' ? 'incomplete' : undefined
    await putAnnotation({ profileId, pointId, status, updatedAt: new Date().toISOString() })
  }
  finally {
    saving.delete(pointId)
  }
}

onBeforeUnmount(() => {
  unsubscribe?.()
})
</script>

<template>
  <div class="explorer material-atlas">
    <WorldMap
      game="botw" layer="surface" :rows="materialRows" :landmarks="landmarks" :selected-id="detailOpen ? selected : undefined"
      :focus="focus" :focus-from-list="focusFromList" :active="active && !detailOpen" :panel-open="!compact && panelOpen"
      @select="select"
    />
    <aside v-show="compact || panelOpen" class="exploration-panel material-panel" :aria-label="t('material.tab')">
      <slot v-if="!compact" name="drawer-top" />
      <header class="material-panel-heading">
        <h2>{{ t('material.tab') }}</h2>
        <MapLandmarkMenu
          v-model="landmarkCategories" v-model:open="landmarkMenuOpen" game="botw"
          :categories="availableLandmarkCategories" :compact="compact"
        />
      </header>
      <MaterialBrowser :active="active" :selected="detailOpen ? selected : ''" @rows="onMaterialRows" @select="select($event, true)" />
    </aside>
    <PointDetail
      v-model:open="detailOpen" game="botw" :row="current" :profile-id="profile?.id" :children="children"
      :show-completion="Boolean(current && !current.point.material && current.point.category !== 'landmark')"
      :busy="creatingProfile || saving.size > 0" @toggle-complete="toggleLandmarkCompletion"
    />
  </div>
</template>
