<script setup lang="ts">
import type { ChestType, GameId } from '@/domain/game'
import { DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItemIndicator, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { botwChestTypes } from '@/domain/game'
import { chestTypeIcons } from '@/games/category-icons'
import { tr as t } from '@/modules/i18n'

const props = defineProps<{ game: GameId }>()
const chestTypes = computed<readonly ChestType[]>(() => props.game === 'botw' ? botwChestTypes : ['ordinary', 'amiibo'])
const model = defineModel<ChestType[] | undefined>({ required: true })
const selected = computed(() => model.value ?? [...chestTypes.value])
const summary = computed(() => selected.value.length === chestTypes.value.length
  ? t('chest.all')
  : selected.value.length ? selected.value.map(id => t(`chest.${id}`)).join(' / ') : t('chest.none'))
function toggle(id: ChestType, checked: boolean | 'indeterminate') {
  model.value = chestTypes.value.filter(type => type === id ? checked === true : selected.value.includes(type))
}
</script>

<template>
  <div class="chest-type-filter">
    <DropdownMenuRoot>
      <DropdownMenuTrigger class="chest-type-trigger" :data-filtered="selected.length !== chestTypes.length || undefined" :aria-label="t('chest.advanced')" :title="`${t('chest.advanced')} · ${summary}`">
        <span class="i-lucide:sliders-horizontal" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="select-menu chest-type-menu" align="start" :side-offset="8" :collision-padding="12">
          <DropdownMenuLabel class="chest-type-menu-label">
            {{ t('chest.types') }}
          </DropdownMenuLabel>
          <DropdownMenuCheckboxItem v-for="id in chestTypes" :key="id" class="select-item chest-type-option" :data-chest-type="id" :model-value="selected.includes(id)" @update:model-value="toggle(id, $event)" @select.prevent>
            <span class="chest-type-symbol" :class="`i-hyrule:${chestTypeIcons[id]}`" aria-hidden="true" />
            <span class="chest-type-name">{{ t(`chest.${id}`) }}</span>
            <span class="chest-type-check" aria-hidden="true">
              <DropdownMenuItemIndicator class="chest-type-indicator"><span class="i-lucide:check" /></DropdownMenuItemIndicator>
            </span>
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenuRoot>
  </div>
</template>

<style>
.chest-type-filter {
  position: absolute;
  top: 2px;
  right: 2px;
}
.chest-type-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  min-height: 28px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
}
.chest-type-trigger > span {
  display: block;
  width: 14px;
  height: 14px;
}
.chest-type-trigger:hover,
.chest-type-trigger[data-state='open'],
.chest-type-trigger[data-filtered] {
  color: var(--accent);
}
.chest-type-menu {
  z-index: 220;
  min-width: 192px;
  max-width: calc(100vw - 24px);
}
.chest-type-menu-label {
  display: block;
  padding: 5px 10px 7px;
  font-size: 12px;
  color: var(--muted);
}
.chest-type-option.select-item {
  min-height: 40px;
  gap: 10px;
  padding: 8px 10px;
}
.chest-type-symbol {
  flex: none;
  color: var(--accent);
  font-size: 20px;
}
.chest-type-name {
  flex: 1;
  line-height: var(--icon-label-line-height);
}
.chest-type-check {
  display: inline-flex;
  flex: none;
  width: 16px;
  min-height: 16px;
}
.chest-type-indicator {
  display: flex;
}
.chest-type-indicator > span {
  display: block;
  width: 16px;
  height: 16px;
}
@media (max-width: 760px), (pointer: coarse) and (max-height: 499px) {
  .chest-type-trigger {
    width: 32px;
    min-height: 32px;
  }
  .chest-type-option.select-item {
    min-height: 44px;
  }
}
</style>
