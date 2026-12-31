<script setup lang="ts">
import type { EquipmentDataset, EquipmentDefinition, EquipmentKind } from '@/domain/equipment'
import type { ProgressRow } from '@/domain/exploration'
import type { GameId, GameMode, MapLayer } from '@/domain/game'
import { compactLayout } from '@/composables/compact-layout'
import { useMapCatalog } from '@/composables/map-catalog'
import { useMeasuredList } from '@/composables/measured-list'
import { coordinateLabel } from '@/domain/coordinates'
import { equipmentModifierKey, searchEquipment } from '@/domain/equipment'
import { equipmentIconStyle, equipmentRows, equipmentSourceIcon, loadEquipment } from '@/games/equipment'
import { equipmentArmorProgress, equipmentCompletionAvailable, equipmentProgressRows } from '@/games/equipment-progress'
import { currentLocale, tr as t } from '@/modules/i18n'
import '@/assets/equipment.css'

const props = defineProps<{ game: GameId, layer: MapLayer, active: boolean, selected: string, mode: GameMode }>()
const emit = defineEmits<{ rows: [visible: ProgressRow[], all: ProgressRow[]], select: [id: string] }>()
const { rows: catalogRows, saving, creatingProfile, toggleCompletion } = useMapCatalog()
const progressById = computed(() => new Map(catalogRows.value.map(row => [row.point.id, row])))
const armorRow = (id: string) => equipmentArmorProgress(props.game, id, progressById.value)
const data = shallowRef<EquipmentDataset>()
const loading = ref(false)
const failed = ref(false)
const query = ref('')
const kind = ref<EquipmentKind | ''>('')
const chosen = ref('')
const list = ref<HTMLElement>()
const browser = ref<HTMLElement>()
const savedScroll = ref(0)
const sourceKind = ref('')
const kinds: EquipmentKind[] = ['weapon', 'bow', 'shield', 'armor']
const item = computed(() => data.value?.items.find(item => item.id === chosen.value))
const armor = computed(() => item.value && armorRow(item.value.id))
const items = computed(() => searchEquipment(data.value?.items ?? [], query.value, kind.value || undefined))
const allRows = computed(() => data.value && item.value ? equipmentProgressRows(props.game, equipmentRows(data.value, item.value, props.mode, currentLocale.value), catalogRows.value) : [])
const layerRows = computed(() => allRows.value.filter(row => row.point.layer === props.layer))
const sourceKinds = computed(() => [...new Set(layerRows.value.map(row => row.point.equipmentSource!.location.kind))])
const rows = computed(() => sourceKind.value ? layerRows.value.filter(row => row.point.equipmentSource!.location.kind === sourceKind.value) : layerRows.value)
const virtual = useMeasuredList<ProgressRow | EquipmentDefinition>(list, () => item.value ? rows.value : items.value, () => item.value ? 72 : 64, { scrollElement: () => item.value ? browser.value : list.value })
const visibleItems = computed(() => virtual.indices.value.map(index => ({ entry: items.value[index], owned: armorRow(items.value[index].id), index })))
const visibleRows = computed(() => virtual.indices.value.map(index => ({ row: rows.value[index], index })))
const upgrades = computed(() => item.value?.upgrades?.filter(upgrade => upgrade.stars > 0) ?? [])
const compact = useMediaQuery(compactLayout)
const showUpgrades = ref(false)
const splitSections = computed(() => compact.value && upgrades.value.length > 0)
const readingUpgrades = computed(() => splitSections.value && showUpgrades.value)

watch(readingUpgrades, () => browser.value?.scrollTo({ top: 0 }))
watch(() => props.layer, () => {
  sourceKind.value = ''
})
watch([rows, allRows], ([visible, all]) => emit('rows', visible, all), { immediate: true })
watch([query, kind, sourceKind, () => props.layer], () => {
  const target = chosen.value ? browser.value : list.value
  target?.scrollTo({ top: 0 })
})

function choose(id: string) {
  if (id)
    savedScroll.value = list.value?.scrollTop ?? 0
  showUpgrades.value = false
  chosen.value = id
  sourceKind.value = ''
  nextTick(() => {
    const target = id ? browser.value : list.value
    if (target)
      target.scrollTop = id ? 0 : savedScroll.value
    virtual.onScroll()
  })
}
function sourceLabel(row: ProgressRow) {
  const kind = row.point.equipmentSource!.location.kind
  if (kind === 'chest' && equipmentCompletionAvailable(row))
    return t(row.status === 'complete' ? 'gear.chest-open' : 'gear.chest-closed')
  return t(`gear.${kind}`)
}
function modifier(row: ProgressRow) {
  const loc = row.point.equipmentSource!.location
  return loc.randomBlue ? 'random-blue' : loc.modifier
}
function modifierLabel(row: ProgressRow) {
  const key = equipmentModifierKey(row.point.equipmentSource!)
  return key === 'modifier-unknown' ? '' : t(`gear.${key}`)
}
async function load() {
  loading.value = true
  failed.value = false
  try {
    data.value = await loadEquipment(props.game)
  }
  catch { failed.value = true }
  finally { loading.value = false }
}
watch(() => props.active, active => active && !data.value && !loading.value && load(), { immediate: true })
</script>

<template>
  <div ref="browser" class="material-browser equipment-browser" :class="{ 'equipment-showing-info': item }">
    <template v-if="!item">
      <label class="app-search">
        <span class="i-lucide:search" aria-hidden="true" />
        <input v-model="query" name="equipment" autocomplete="off" :aria-label="t('gear.search')" :placeholder="t('gear.search')">
        <button v-if="query" type="button" class="icon-button" :aria-label="t('explore.clear-search')" @click="query = ''"><span class="i-lucide:x" aria-hidden="true" /></button>
      </label>
      <div class="material-kind-filters equipment-kind-filters" role="group" :aria-label="t('gear.category')">
        <button type="button" class="material-kind-chip" :aria-pressed="kind === ''" @click="kind = ''">
          {{ t('material.all') }}
        </button>
        <button v-for="value in kinds" :key="value" type="button" class="material-kind-chip" :aria-pressed="kind === value" @click="kind = value">
          {{ t(`gear.${value}`) }}
        </button>
      </div>
    </template>
    <div v-else class="equipment-summary" :class="{ 'equipment-with-sections': splitSections }">
      <div class="material-selected equipment-selected">
        <button type="button" class="icon-button" :aria-label="t('gear.back')" :title="t('gear.back')" @click="choose('')">
          <span class="i-lucide:arrow-left" aria-hidden="true" />
        </button>
        <span class="material-icon" :style="equipmentIconStyle(item.icon, 42)" aria-hidden="true" />
        <div class="material-selected-copy">
          <strong>{{ item.names[currentLocale] }}</strong><small :class="{ 'equipment-variant': item.variant }">{{ t(`gear.${item.kind}`) }}<template v-if="item.variant"> · {{ t(`journal.${item.variant}`) }}</template> · {{ t('material.locations', { count: game === 'totk' ? rows.length : allRows.length }) }}</small>
        </div>
        <button v-if="armor" type="button" class="icon-button point-complete completion-toggle" :aria-pressed="armor.status === 'complete'" :data-complete="armor.status === 'complete'" :disabled="creatingProfile || saving.has(armor.point.id)" :aria-label="`${t(armor.status === 'complete' ? 'gear.unmark-owned' : 'gear.mark-owned')} · ${item.names[currentLocale]}`" :title="t(armor.status === 'complete' ? 'gear.unmark-owned' : 'gear.mark-owned')" @click="toggleCompletion(armor)">
          <span v-if="armor.status === 'complete'" class="i-lucide:check" aria-hidden="true" />
        </button>
      </div>
      <div class="equipment-info">
        <dl class="equipment-stats">
          <div v-if="item.kind === 'weapon' || item.kind === 'bow'">
            <dt>{{ t('gear.attack') }}</dt><dd>{{ item.attack }}<span v-if="item.arrows && item.arrows > 1"> × {{ item.arrows }}</span></dd>
          </div>
          <div v-if="item.kind === 'shield'">
            <dt>{{ t('gear.guard') }}</dt><dd>{{ item.guard }}</dd>
          </div>
          <div v-if="item.kind === 'armor'">
            <dt>{{ t('gear.defense') }}</dt><dd>{{ item.defense }}<span v-if="upgrades.length"> → {{ upgrades.at(-1)?.defense }}</span></dd>
          </div>
          <div v-if="item.durability !== undefined">
            <dt>{{ t('gear.durability') }}</dt><dd>{{ item.durability }}</dd>
          </div>
          <div v-if="item.kind === 'armor' && !splitSections">
            <dt class="equipment-upgrade-label">
              {{ t('gear.upgrade') }}
            </dt><dd>{{ t(upgrades.length ? 'gear.upgradeable' : 'gear.no-upgrade') }}</dd>
          </div>
        </dl>
      </div>
      <div v-if="splitSections" class="equipment-sections material-kind-filters" role="group" :aria-label="item.names[currentLocale]">
        <button type="button" class="material-kind-chip" :aria-pressed="!readingUpgrades" @click="showUpgrades = false">
          {{ t('gear.sources') }} <small>{{ rows.length }}</small>
        </button>
        <button type="button" class="material-kind-chip" :aria-pressed="readingUpgrades" @click="showUpgrades = true">
          {{ t('gear.upgrade-materials') }}
        </button>
      </div>
    </div>
    <div v-if="item && !readingUpgrades && sourceKinds.length > 1" class="material-kind-filters" role="group" :aria-label="t('gear.obtain')">
      <button type="button" class="material-kind-chip" :aria-pressed="sourceKind === ''" @click="sourceKind = ''">
        {{ t('material.all') }}
      </button>
      <button v-for="source in sourceKinds" :key="source" type="button" class="material-kind-chip" :aria-pressed="sourceKind === source" @click="sourceKind = source">
        {{ t(`gear.${source}`) }}
      </button>
    </div>
    <div v-if="failed" class="error-message" role="alert">
      {{ t('error.equipment-load') }} <button type="button" @click="load">
        {{ t('common.reload') }}
      </button>
    </div>
    <p v-else-if="loading" class="panel-loading" role="status">
      {{ t('common.loading') }}
    </p>
    <section v-else-if="!readingUpgrades" ref="list" class="point-list material-list equipment-list" :aria-label="t(item ? 'gear.sources' : 'gear.list')">
      <div aria-hidden="true" :style="{ height: `${virtual.window.value.top}px` }" />
      <template v-if="!item">
        <div v-if="!items.length" class="empty-results">
          <h3>{{ t('explore.no-results') }}</h3>
        </div>
        <div v-for="{ entry, owned, index } in visibleItems" :key="entry.id" :data-virtual-index="index" :data-item-id="entry.id" class="equipment-choice-row" :class="{ complete: owned?.status === 'complete' }">
          <button type="button" class="material-choice equipment-choice" @click="choose(entry.id)">
            <span class="material-icon" :style="equipmentIconStyle(entry.icon)" aria-hidden="true" />
            <span class="point-copy"><strong>{{ entry.names[currentLocale] }}</strong><small>{{ t(`gear.${entry.kind}`) }}<template v-if="entry.variant"> · {{ t(`journal.${entry.variant}`) }}</template><template v-if="entry.kind === 'armor'"> · {{ t('gear.defense') }} {{ entry.defense }}</template><template v-else> · {{ entry.guard ?? entry.attack }}<template v-if="entry.arrows && entry.arrows > 1"> × {{ entry.arrows }}</template> · {{ t('gear.durability') }} {{ entry.durability }}</template></small></span>
            <span v-if="!owned" class="i-lucide:chevron-right material-chevron" aria-hidden="true" />
          </button>
          <button v-if="owned" type="button" class="icon-button point-complete completion-toggle" :aria-pressed="owned.status === 'complete'" :data-complete="owned.status === 'complete'" :disabled="creatingProfile || saving.has(owned.point.id)" :aria-label="`${t(owned.status === 'complete' ? 'gear.unmark-owned' : 'gear.mark-owned')} · ${entry.names[currentLocale]}`" :title="t(owned.status === 'complete' ? 'gear.unmark-owned' : 'gear.mark-owned')" @click="toggleCompletion(owned)">
            <span v-if="owned.status === 'complete'" class="i-lucide:check" aria-hidden="true" />
          </button>
        </div>
        <div aria-hidden="true" :style="{ height: `${virtual.window.value.bottom}px` }" />
      </template>
      <template v-else>
        <div v-for="{ row, index } in visibleRows" :key="row.point.id" :data-virtual-index="index" :data-point-id="row.point.id" class="point-row material-location equipment-location" :class="{ selected: selected === row.point.id, complete: row.status === 'complete' }">
          <button type="button" class="point-row-details" @click="emit('select', row.point.id)">
            <span class="equipment-source-icon" aria-hidden="true"><span :class="equipmentSourceIcon(row.point.equipmentSource!.location.kind, row.point, game)" /></span>
            <span class="point-copy"><strong>{{ row.point.equipmentSource!.location.parentNames ? row.point.regionLabel : t('material.nearby', { name: row.point.regionLabel ?? '' }) }}</strong>
              <small>{{ sourceLabel(row) }}<template v-if="game === 'totk'"> · <span translate="no">{{ coordinateLabel(row.point.at!) }}</span></template><template v-if="item.kind !== 'armor' && modifierLabel(row)"> · <span :data-modifier="modifier(row)">{{ modifierLabel(row) }}</span></template></small>
              <small v-if="row.point.equipmentSource!.location.baseItem !== item.id">{{ t('gear.initial', { name: row.point.equipmentSource!.baseName }) }}</small>
            </span>
            <span v-if="!equipmentCompletionAvailable(row)" class="i-lucide:chevron-right material-chevron" aria-hidden="true" />
          </button>
          <button v-if="equipmentCompletionAvailable(row)" type="button" class="icon-button point-complete completion-toggle" :aria-pressed="row.status === 'complete'" :data-complete="row.status === 'complete'" :disabled="creatingProfile || saving.has(row.point.id)" :aria-label="`${t(row.status === 'complete' ? 'gear.unmark-opened' : 'gear.mark-opened')} · ${row.point.name}`" :title="t(row.status === 'complete' ? 'gear.unmark-opened' : 'gear.mark-opened')" @click="toggleCompletion(row)">
            <span v-if="row.status === 'complete'" class="i-lucide:check" aria-hidden="true" />
          </button>
        </div>
        <div aria-hidden="true" :style="{ height: `${virtual.window.value.bottom}px` }" />
        <p v-if="item.amiiboSources?.length" class="equipment-empty equipment-amiibo">
          {{ t('gear.obtain') }} · {{ t('gear.amiibo') }}
        </p>
        <p v-if="!rows.length && !item.amiiboSources?.length" class="equipment-empty">
          {{ game === 'totk' && item.descriptions[currentLocale] ? item.descriptions[currentLocale] : t('gear.no-sources') }}
        </p>
      </template>
    </section>
    <section v-if="upgrades.length && (!splitSections || readingUpgrades)" class="equipment-upgrades" :aria-label="t('gear.upgrade-materials')">
      <h3 v-if="!splitSections" class="equipment-section-heading">
        {{ t('gear.upgrade-materials') }}
      </h3>
      <div v-for="upgrade in upgrades" :key="upgrade.stars" class="equipment-upgrade-row">
        <strong>{{ '★'.repeat(upgrade.stars) }}<span>{{ t('gear.defense') }} {{ upgrade.defense }}</span></strong>
        <ul>
          <li v-for="material in upgrade.materials" :key="material.id">
            {{ material.names[currentLocale] }}<span>× {{ material.count }}</span>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>
