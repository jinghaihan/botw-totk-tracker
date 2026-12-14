<script setup lang="ts">
import type { GameId } from '@/domain/game'
import { SelectContent, SelectGroup, SelectItem, SelectItemIndicator, SelectItemText, SelectLabel, SelectPortal, SelectRoot, SelectTrigger, SelectViewport } from 'reka-ui'
import { categoryIcon } from '@/games/category-icons'
import { currentLocale, tr as t } from '@/modules/i18n'

const props = defineProps<{
  game: GameId
  selected?: string
  options: { id: string, name: string, remaining?: number }[]
  category?: string
}>()
const emit = defineEmits<{ change: [id?: string] }>()
const label = computed(() => props.options.find(o => o.id === props.selected)?.name ?? t('explore.all-regions'))
</script>

<template>
  <div class="region-picker" :class="{ 'has-region': selected }">
    <SelectRoot :model-value="selected ?? 'all'" @update:model-value="value => emit('change', value === 'all' ? undefined : String(value))">
      <SelectTrigger class="region-trigger" :aria-label="`${t('explore.region')} · ${label}`" :title="label">
        <span class="region-icon" :class="categoryIcon(game, 'tower')" aria-hidden="true" />
        <span class="region-name">{{ label }}</span>
        <span class="i-lucide:chevron-down" aria-hidden="true" />
      </SelectTrigger>
      <SelectPortal>
        <SelectContent class="select-menu region-menu" :class="{ 'has-region': selected }" position="popper" align="start" :side-offset="6" :collision-padding="10">
          <SelectViewport>
            <SelectGroup>
              <SelectLabel class="region-caption">
                {{ category ? t('explore.region-progress', { category }) : t('explore.region') }}
              </SelectLabel>
              <SelectItem v-for="option in options" :key="option.id" :value="option.id" :data-value="option.id" class="select-item region-option">
                <SelectItemText>{{ option.name }}</SelectItemText>
                <span v-if="option.remaining != null" class="region-remaining" :class="{ empty: !option.remaining }">
                  {{ t('explore.remaining', { count: option.remaining.toLocaleString(currentLocale) }) }}
                </span>
                <SelectItemIndicator class="region-check">
                  <span class="i-lucide:check" aria-hidden="true" />
                </SelectItemIndicator>
              </SelectItem>
            </SelectGroup>
          </SelectViewport>
        </SelectContent>
      </SelectPortal>
    </SelectRoot>
    <button v-if="selected" type="button" class="region-clear" :aria-label="t('explore.show-regions')" :title="t('explore.show-regions')" @click="emit('change')">
      <span class="i-lucide:x" aria-hidden="true" />
    </button>
  </div>
</template>

<style>
.region-picker {
  display: flex;
  flex: none;
  align-items: center;
  min-width: 0;
  margin: 10px 16px 6px;
  border: 1px solid var(--line);
  border-radius: 8px;
  color: #cbd0d5;
  background: #ffffff04;
  pointer-events: auto;
}
.region-picker.has-region {
  color: #e6cf9a;
  background: #d1bb8610;
  border-color: #d1bb8652;
}
.region-trigger,
.region-clear {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  border-radius: 7px;
  color: inherit;
  font-size: 14px;
}
.region-trigger {
  flex: 1;
  min-width: 0;
  gap: 9px;
  padding: 0 11px;
}
.region-picker:hover,
.region-picker:has(.region-trigger[data-state='open']) {
  background-image: linear-gradient(#ffffff0a, #ffffff0a);
}
.region-clear:hover {
  color: #fff;
}
.region-name {
  flex: 1;
  min-width: 0;
  text-align: left;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.3;
  padding: 4px 0;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.region-trigger > span:not(.region-name) {
  flex-shrink: 0;
}
.region-icon {
  font-size: 19px;
}
.region-clear {
  flex: none;
  width: 36px;
  position: relative;
}
.region-clear::before {
  content: '';
  position: absolute;
  left: 0;
  height: 16px;
  width: 1px;
  background: #d1bb8636;
}
.region-menu.select-menu {
  --clear-width: 0px;
  width: min(calc(100vw - 24px), max(278px, var(--reka-select-trigger-width) + var(--clear-width)));
  max-height: min(620px, var(--reka-select-content-available-height));
  z-index: 200;
}
.region-menu.has-region {
  --clear-width: 36px;
}
.region-caption {
  font-size: 12px;
  color: #abb3bd;
  padding: 8px 12px;
}
.region-option.select-item {
  position: relative;
  gap: 8px;
  padding: 7px 34px 7px 12px;
}
.region-option[data-value='all'] {
  border-bottom: 1px solid var(--line);
}
.region-option[data-state='checked'] {
  background: #d1bb8618;
  color: #e6cf9a;
}
.region-remaining {
  flex: none;
  color: #bfc5cd;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.region-remaining.empty {
  color: var(--muted);
}
.region-check {
  position: absolute;
  right: 9px;
  display: flex;
  font-size: 16px;
}
.region-picker.region-floating {
  position: absolute;
  z-index: 20;
  top: 16px;
  left: 16px;
  margin: 0;
  max-width: calc(100% - 32px);
  border-radius: 12px;
  background-color: #1e2125f5;
  box-shadow: 0 3px 12px #07090b40;
}
.mobile-map-layers + .region-floating {
  top: 74px;
}
.mobile-sheet .region-picker {
  margin-top: 0;
}
.mobile-list .region-picker {
  margin: 0 16px 8px;
}
.point-detail .region-action {
  width: 100%;
  margin: 4px 0;
}
@media (max-width: 760px) {
  .region-menu.has-region {
    --clear-width: 44px;
  }
  .region-trigger,
  .region-clear,
  .region-option.select-item {
    min-height: 44px;
  }
  .region-clear {
    width: 44px;
  }
  .point-detail .region-action {
    min-height: 44px;
  }
  .region-name,
  .region-option.select-item {
    font-size: 14px;
  }
}
</style>
