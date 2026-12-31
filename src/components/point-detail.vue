<script setup lang="ts">
import type { ProgressRow, ShrineState } from '@/domain/exploration'
import type { GameId } from '@/domain/game'
import type { RouteVideoGuide } from '@/games/collection-route/videos'
import { DialogClose, DialogContent, DialogDescription, DialogPortal, DialogRoot, DialogTitle, DropdownMenuContent, DropdownMenuItemIndicator, DropdownMenuPortal, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { useMeasuredList } from '@/composables/measured-list'
import { coordinateLabel } from '@/domain/coordinates'
import { shrineState } from '@/domain/exploration'
import { isRollingPuzzle } from '@/domain/game'
import { categoryLabel, pointCategoryLabel, statusLabels } from '@/games/catalog'
import { categoryIcon, pointIcon } from '@/games/category-icons'
import { pointGuideUrl } from '@/games/guide'
import { korokImage } from '@/games/korok-images'
import { materialIconStyle } from '@/games/materials'
import { questDetails } from '@/games/quest-details'
import { tr as t } from '@/modules/i18n'
import CompletionToggle from './completion-toggle.vue'
import EquipmentDetails from './equipment-details.vue'
import KorokImage from './korok-image.vue'
import MaterialDetails from './material-details.vue'

const props = defineProps<{ game: GameId, row?: ProgressRow, profileId?: string, children: ProgressRow[], showCompletion: boolean, returnToList?: boolean, busy?: boolean, embedded?: boolean, videoGuide?: RouteVideoGuide }>()
const emit = defineEmits<{ toggleComplete: [row: ProgressRow], setShrineState: [row: ProgressRow, state: ShrineState], back: [] }>()
const open = defineModel<boolean>('open', { required: true })
const body = ref<HTMLElement>()
defineExpose({ element: computed(() => body.value?.closest<HTMLElement>('.point-detail')) })
const scrolled = ref(false)
const chestList = ref<HTMLElement>()
const chestVirtual = useMeasuredList(chestList, () => props.children, () => 57, { scrollElement: () => body.value })
const visibleChests = computed(() => chestVirtual.indices.value.map(index => ({ child: props.children[index], index })))
const stateMenuOpen = ref(false)
const shrineStates: ShrineState[] = ['undiscovered', 'discovered', 'complete']
const shrine = computed(() => props.row && shrineState(props.row))
function selectShrineState(value: unknown) {
  if (!props.row || typeof value !== 'string' || !shrineStates.includes(value as ShrineState))
    return
  stateMenuOpen.value = false
  if (value === shrine.value)
    return
  emit('setShrineState', props.row, value as ShrineState)
}
function onScroll(event: Event) {
  const target = event.target
  scrolled.value = target instanceof HTMLElement && target.scrollTop > 2
}
watch([() => props.row?.point.id, open], () => {
  scrolled.value = false
  stateMenuOpen.value = false
  body.value?.scrollTo({ top: 0 })
}, { flush: 'post' })
const stateLabel = computed(() => shrine.value && shrine.value !== 'complete' ? `status.${shrine.value}` as const : statusLabels[props.row?.status ?? 'incomplete'])
const category = computed(() => props.row?.point.equipmentSource ? t('gear.tab') : props.row?.point.material ? t('material.tab') : props.row ? pointCategoryLabel(props.game, props.row.point) : '')
const region = computed(() => props.row?.point.regionLabel ?? props.row?.point.region ?? t('game.hyrule'))
const quest = computed(() => props.row && questDetails(props.game, props.row.point.id))
const image = computed(() => props.row && korokImage(props.row.point))
function onEscape(event: KeyboardEvent) {
  if (document.querySelector('.medium-zoom-overlay'))
    event.preventDefault()
}
const guideUrl = computed(() => pointGuideUrl(quest.value?.guide ?? props.row?.point.guide))
const openedChests = computed(() => props.children.filter(child => child.status === 'complete').length)
const chestLabel = computed(() => {
  if (props.row?.point.id === 'temple:FinalTrial')
    return t('point.final-trial-chests')
  if (props.row?.point.category === 'temple')
    return t(props.game === 'botw' ? 'point.divine-beast-chests' : 'point.temple-chests')
  return t('point.shrine-chests')
})
</script>

<template>
  <DialogRoot v-model:open="open" :modal="false">
    <DialogPortal :disabled="embedded">
      <DialogContent v-if="row" class="point-detail" :class="{ 'point-detail-embedded': embedded }" @escape-key-down="onEscape" @interact-outside="$event.preventDefault()">
        <div v-if="embedded" class="route-detail-heading">
          <slot name="navigation" />
          <a v-if="guideUrl" :href="guideUrl" target="_blank" rel="noopener noreferrer" class="detail-guide">
            {{ t('point.guide') }}<span class="i-lucide:external-link" aria-hidden="true" />
          </a>
        </div>
        <header class="detail-heading" :class="{ 'is-scrolled': scrolled }">
          <template v-if="row.point.material">
            <div class="detail-header detail-material-header">
              <span class="detail-material-context">
                <span class="material-icon" :style="materialIconStyle(row.point.material.icon, 18)" aria-hidden="true" />
                <span>{{ row.point.name }}</span>
                <span aria-hidden="true">·</span>
                <span>{{ t(`material.${row.point.material.location.kind}`) }}</span>
              </span>
              <DialogClose v-if="!embedded" class="dialog-close icon-button" :aria-label="t('point.close')">
                <span class="i-lucide:x" aria-hidden="true" />
              </DialogClose>
            </div>
            <DialogTitle class="detail-material-title">
              {{ t('material.nearby', { name: region }) }}
            </DialogTitle>
            <DialogDescription class="detail-meta">
              <span v-if="row.point.at" class="detail-coordinates" translate="no">
                <span class="i-lucide:crosshair" aria-hidden="true" />{{ coordinateLabel(row.point.at) }}
              </span>
            </DialogDescription>
          </template>
          <template v-else>
            <div class="detail-header">
              <DialogTitle>{{ row.point.name }}</DialogTitle>
              <DropdownMenuRoot v-if="profileId && shrine" v-model:open="stateMenuOpen" :modal="false">
                <DropdownMenuTrigger :disabled="busy" as-child>
                  <button type="button" class="detail-status shrine-state-trigger" :data-status="row.status" :data-shrine-state="shrine" :aria-label="t('point.change-shrine-state')">
                    {{ t(stateLabel) }}<span class="i-lucide:chevron-down" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent class="shrine-state-menu" align="end" :side-offset="6" :collision-padding="12">
                    <DropdownMenuRadioGroup :model-value="shrine" @update:model-value="selectShrineState">
                      <DropdownMenuRadioItem v-for="state in shrineStates" :key="state" :value="state" class="shrine-state-option" :data-shrine-state="state">
                        <span class="shrine-state-dot" aria-hidden="true" />{{ t(`status.${state}`) }}
                        <DropdownMenuItemIndicator class="shrine-state-check">
                          <span class="i-lucide:check" aria-hidden="true" />
                        </DropdownMenuItemIndicator>
                      </DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenuRoot>
              <span v-else-if="profileId && row.point.category !== 'landmark' && (!row.point.equipmentSource || showCompletion)" class="detail-status" :data-status="row.status">{{ t(stateLabel) }}</span>
              <DialogClose v-if="!embedded" class="dialog-close icon-button" :aria-label="t('point.close')">
                <span class="i-lucide:x" aria-hidden="true" />
              </DialogClose>
            </div>
            <DialogDescription class="detail-meta">
              <span><template v-if="row.point.name !== category">{{ category }} · </template>{{ region }}</span>
              <span v-if="row.point.at && !row.point.korokPath" class="detail-coordinates" translate="no">
                <span class="i-lucide:crosshair" aria-hidden="true" />{{ coordinateLabel(row.point.at) }}
              </span>
            </DialogDescription>
          </template>
        </header>
        <div ref="body" class="detail-body" @scroll="onScroll">
          <slot name="region-action" />
          <MaterialDetails v-if="row.point.material" :material="row.point.material" />
          <EquipmentDetails v-if="row.point.equipmentSource" :equipment="row.point.equipmentSource" />
          <section v-if="quest" class="quest-details" :aria-label="t('quest.details')">
            <div v-for="field in quest.fields" :key="field.text" class="quest-field">
              <h3>{{ t(field.label) }}</h3>
              <p class="detail-copy">
                {{ t(field.text) }}
              </p>
            </div>
          </section>
          <p v-else-if="isRollingPuzzle(row.point.korokPath)" class="detail-copy">
            {{ t(row.point.korokPath?.otherStarts ? 'boulder.choose' : 'boulder.roll') }}
          </p>
          <p v-else-if="row.point.detail && row.point.detail !== category && row.point.detail !== categoryLabel(game, row.point.category) && row.point.detail !== region" class="detail-copy">
            {{ row.point.detail }}
          </p>
          <dl v-if="row.point.korokPath" class="detail-equipment detail-korok-path">
            <div>
              <dt>{{ t(`${row.point.korokPath.kind}.start`) }}</dt><dd translate="no">
                <div>{{ coordinateLabel(row.point.korokPath.points[0]) }}</div>
                <div v-for="at in row.point.korokPath.otherStarts" :key="at.join(',')">
                  {{ coordinateLabel(at) }}
                </div>
              </dd>
            </div>
            <div>
              <dt>{{ t(`${row.point.korokPath.kind}.goal`) }}</dt><dd translate="no">
                {{ coordinateLabel(row.point.korokPath.points[row.point.korokPath.points.length - 1]) }}
              </dd>
            </div>
          </dl>
          <KorokImage v-if="image" :key="row.point.id" v-bind="image" :name="row.point.name" />
          <dl v-if="row.point.equipmentLabel" class="detail-equipment">
            <div><dt>{{ t('equipment.weapon-type') }}</dt><dd>{{ row.point.equipmentLabel.weapon }}</dd></div>
            <div><dt>{{ t('equipment.arrows') }}</dt><dd>{{ row.point.equipmentLabel.arrow }}</dd></div>
          </dl>
          <section v-if="children.length" class="shrine-chests" :aria-label="chestLabel">
            <div v-if="children.length > 1" class="shrine-chests-heading">
              <h3>{{ chestLabel }}</h3>
              <span>{{ openedChests }} / {{ children.length }}</span>
            </div>
            <div ref="chestList">
              <div aria-hidden="true" :style="{ height: `${chestVirtual.window.value.top}px` }" />
              <div v-for="{ child, index } in visibleChests" :key="child.point.id" :data-virtual-index="index" class="shrine-chest-row" :class="{ complete: child.status === 'complete' }">
                <span class="shrine-chest-icon" :class="pointIcon(game, child.point)" aria-hidden="true" />
                <span class="shrine-chest-name"><span v-if="children.length === 1 && child.point.name !== categoryLabel(game, 'chest')" class="shrine-chest-label">{{ categoryLabel(game, 'chest') }} · </span>{{ child.point.name }}</span>
                <CompletionToggle
                  :complete="child.status === 'complete'" :name="child.point.name"
                  :disabled="busy" @click="emit('toggleComplete', child)"
                />
              </div>
              <div aria-hidden="true" :style="{ height: `${chestVirtual.window.value.bottom}px` }" />
            </div>
          </section>
          <div v-else-if="row.chests?.complete !== undefined" class="shrine-chests shrine-chests-heading">
            <span class="shrine-chest-icon" :class="categoryIcon(game, 'chest')" aria-hidden="true" />
            <span>{{ t('point.shrine-chests') }}</span>
            <span class="shrine-chests-total">{{ row.chests.total !== null ? `${row.chests.opened} / ${row.chests.total}` : t(row.chests.complete ? 'status.chests-all-opened' : 'status.chests-not-all-opened') }}</span>
          </div>
          <a v-if="videoGuide" :href="videoGuide.url" target="_blank" rel="noopener noreferrer" class="detail-guide detail-video-guide">
            <span class="i-lucide:circle-play" aria-hidden="true" />
            {{ t(videoGuide.scope === 'shrine' ? 'point.video-shrine-guide' : 'point.video-guide') }}
            <small translate="no">P{{ videoGuide.part }} · {{ videoGuide.time }}</small>
            <span class="i-lucide:external-link" aria-hidden="true" />
          </a>
        </div>
        <footer v-if="(!embedded && guideUrl) || returnToList || showCompletion" class="detail-main-actions">
          <button v-if="returnToList" class="detail-back" @click="emit('back')">
            <span class="i-lucide:arrow-left" aria-hidden="true" />{{ t('mobile.back-to-list') }}
          </button>
          <a v-if="guideUrl" :href="guideUrl" target="_blank" rel="noopener noreferrer" class="detail-guide">
            {{ t('point.guide') }}<span class="i-lucide:external-link" aria-hidden="true" />
          </a>
          <button v-if="showCompletion" type="button" class="button completion-toggle" :class="row.status === 'complete' ? 'secondary' : 'primary'" :data-complete="row.status === 'complete'" :disabled="busy" @click="emit('toggleComplete', row)">
            <span class="detail-action-icon" :class="row.status === 'complete' ? 'i-lucide:undo-2' : 'i-lucide:check'" aria-hidden="true" />
            <span class="detail-action-label">{{ t(row.status === 'complete' ? 'point.mark-incomplete' : 'point.mark-complete') }}</span>
          </button>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
@media (max-width: 760px), (pointer: coarse) and (max-height: 499px) {
  .point-detail-embedded .detail-body:has(.korok-image) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 34%;
    align-content: safe center;
    column-gap: 12px;
  }
  .point-detail-embedded .korok-image {
    --korok-preview-height: 88px;
    grid-column: 2;
    grid-row: 1 / 3;
    align-self: center;
    margin: 0;
  }
  .point-detail-embedded .detail-body:has(.korok-image) .detail-copy {
    margin: 0;
    align-self: end;
  }
  .point-detail-embedded .detail-body:has(.korok-image) .detail-korok-path {
    align-self: start;
  }
  .point-detail-embedded .detail-heading {
    padding-block: 8px 0;
  }
}
.detail-korok-path {
  grid-template-columns: 1fr 1fr;
  margin: 6px 0 0;
}
.detail-korok-path > div {
  display: block;
}
.detail-korok-path dd {
  text-align: left;
  font-variant-numeric: tabular-nums;
  font-size: 14px;
  color: var(--ink);
}
.quest-details {
  display: grid;
  gap: 14px;
  padding: 8px 0 12px;
}
.quest-field h3 {
  margin: 0 0 4px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}
.quest-field .detail-copy {
  margin: 0;
  color: var(--ink);
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-line;
}
.detail-video-guide {
  display: flex;
  min-height: 44px;
  margin: 8px 0 0;
}
.detail-video-guide small {
  margin-left: auto;
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
</style>
