<script setup lang="ts">
import type { GameId } from '@/domain/game'
import { DialogClose, DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, DialogTrigger, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { categoryLabel } from '@/games/catalog'
import { categoryIcon } from '@/games/category-icons'
import { tr as t } from '@/modules/i18n'

const props = defineProps<{
  game: GameId
  categories: string[]
  compact: boolean
  closeLabel?: string
  hideTrigger?: boolean
}>()
const selected = defineModel<string[]>({ required: true })
const open = defineModel<boolean>('open', { default: false })
const enabled = computed(() => props.categories.some(category => selected.value.includes(category)))
</script>

<template>
  <PopoverRoot v-if="!compact" v-model:open="open">
    <PopoverTrigger as-child>
      <button type="button" class="icon-button map-landmarks-trigger" :class="{ 'map-landmarks-enabled': enabled }" :aria-label="t('route.landmarks')" :title="t('route.landmarks')">
        <span class="i-lucide:layers" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent class="map-landmark-menu" side="bottom" align="end" :side-offset="8" :collision-padding="12" :aria-label="t('route.landmarks')">
        <h3>{{ t('route.landmarks') }}</h3>
        <ToggleGroupRoot v-model="selected" type="multiple" class="map-landmark-options" :aria-label="t('route.landmarks')">
          <ToggleGroupItem v-for="category in categories" :key="category" :value="category" class="map-landmark-option">
            <span :class="categoryIcon(game, category)" aria-hidden="true" />
            <span>{{ categoryLabel(game, category) }}</span>
            <span class="map-landmark-check i-lucide:check" aria-hidden="true" />
          </ToggleGroupItem>
        </ToggleGroupRoot>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
  <DialogRoot v-else v-model:open="open">
    <DialogTrigger v-if="!hideTrigger" as-child>
      <button type="button" class="icon-button map-landmarks-trigger" :class="{ 'map-landmarks-enabled': enabled }" :aria-label="t('route.landmarks')">
        <span class="i-lucide:layers" aria-hidden="true" />
      </button>
    </DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="dialog-overlay mobile-sheet-overlay" />
      <DialogContent class="dialog-content mobile-sheet map-landmark-sheet" :aria-describedby="undefined">
        <header class="mobile-sheet-heading">
          <DialogTitle>{{ t('route.landmarks') }}</DialogTitle>
          <DialogClose class="icon-button" :aria-label="closeLabel ?? t('point.close')">
            <span class="i-lucide:x" aria-hidden="true" />
          </DialogClose>
        </header>
        <div class="mobile-sheet-body">
          <ToggleGroupRoot v-model="selected" type="multiple" class="category-tiles" :aria-label="t('route.landmarks')">
            <ToggleGroupItem v-for="category in categories" :key="category" :value="category">
              <span class="category-symbol" :class="categoryIcon(game, category)" aria-hidden="true" />
              <strong>{{ categoryLabel(game, category) }}</strong>
            </ToggleGroupItem>
          </ToggleGroupRoot>
        </div>
        <footer class="mobile-sheet-footer">
          <DialogClose class="button primary">
            {{ closeLabel ?? t('point.close') }}
          </DialogClose>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
.map-landmarks-trigger.map-landmarks-enabled {
  color: var(--accent-strong);
  background: color-mix(in srgb, var(--accent-strong) 10%, transparent);
}
.map-landmark-menu {
  z-index: 70;
  width: 208px;
  max-width: calc(100vw - 24px);
  max-height: min(480px, var(--reka-popover-content-available-height, calc(100dvh - 24px)));
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #24282bf7;
  color: var(--ink);
  box-shadow: 0 8px 28px #0005;
}
.map-landmark-menu h3 {
  margin: 0;
  padding: 8px 10px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}
.map-landmark-options {
  display: grid;
  gap: 2px;
}
.map-landmark-option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 8px 10px;
  border-radius: 5px;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
  text-align: left;
}
.map-landmark-option > span:first-child {
  flex: none;
  font-size: 18px;
}
.map-landmark-option .map-landmark-check {
  margin-left: auto;
  opacity: 0;
}
.map-landmark-option[data-state='on'] {
  color: var(--ink);
}
.map-landmark-option[data-state='on'] > span:first-child {
  color: var(--accent-strong);
}
.map-landmark-option[data-state='on'] .map-landmark-check {
  color: var(--accent-strong);
  opacity: 1;
}
.map-landmark-option:hover,
.map-landmark-option:focus-visible {
  background: #ffffff08;
}
.map-landmark-marker {
  opacity: 0.82;
}
.map-landmark-marker.selected {
  opacity: 1;
  outline: 2px solid var(--accent-strong);
  outline-offset: 4px;
  border-radius: 50%;
}
.map-landmark-label {
  font-size: 11px;
}
@media (max-width: 760px), (pointer: coarse) and (max-height: 499px) {
  .map-landmark-option {
    min-height: 44px;
    font-size: 14px;
  }
}
</style>
