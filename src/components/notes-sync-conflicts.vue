<script setup lang="ts">
import type { ZeldaNotesConflict } from '@/domain/zelda-notes-sync'
import { CheckboxIndicator, CheckboxRoot, DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { useGameLabels } from '@/composables/game-labels'
import { useMeasuredList } from '@/composables/measured-list'
import { useZeldaNotesSync } from '@/composables/zelda-notes-sync'
import { pointIcon } from '@/games/category-icons'
import { tr as t } from '@/modules/i18n'

const notes = useZeldaNotesSync()
const game = computed(() => notes.pendingSync.value?.game ?? 'botw')
const labels = useGameLabels(game)
const selected = ref<string[]>([])
const list = ref<HTMLElement>()
const review = notes.pendingSync
const rows = computed(() => review.value?.conflicts.map(conflict => ({ ...conflict, point: labels.localize(conflict.point) })) ?? [])
const virtual = useMeasuredList(list, () => rows.value, () => 64)
const visibleRows = computed(() => virtual.indices.value.map(index => ({ conflict: rows.value[index], index })))
let returnFocus: HTMLElement | undefined
watch(review, (next, previous) => {
  selected.value = []
  if (next && !previous && document.activeElement instanceof HTMLElement && document.activeElement.tabIndex >= 0)
    returnFocus = document.activeElement
})

function restoreFocus(event: Event) {
  event.preventDefault()
  void nextTick(() => {
    const trigger = [...document.querySelectorAll<HTMLButtonElement>('.notes-sync-trigger')].find(button => button.getClientRects().length && !button.disabled)
    const target = trigger ?? (returnFocus?.isConnected && returnFocus.getClientRects().length ? returnFocus : undefined)
    target?.focus()
    returnFocus = undefined
  })
}

function setSelected(id: string, checked: boolean | 'indeterminate') {
  selected.value = checked === true ? [...new Set([...selected.value, id])] : selected.value.filter(value => value !== id)
}

function stateLabel(conflict: ZeldaNotesConflict, official: boolean) {
  if (conflict.point.category === 'shrine')
    return t(official ? 'status.undiscovered' : conflict.local === 'complete' ? 'status.complete' : 'status.discovered')
  if (['korok', 'memory', 'old-map', 'sage-will', 'schema', 'yiga'].includes(conflict.point.category))
    return t(official ? 'notes.not-collected' : 'notes.collected')
  if (['hinox', 'talus', 'molduga', 'gleeok', 'rematch', 'flux', 'frox', 'bubbul'].includes(conflict.point.category))
    return t(official ? 'notes.not-defeated' : 'notes.defeated')
  if (conflict.point.category === 'lightroot')
    return t(official ? 'status.locked' : 'status.unlocked')
  if (conflict.point.category === 'addison')
    return t(official ? 'status.incomplete' : 'status.complete')
  if (conflict.point.category === 'voice')
    return t(official ? 'notes.not-heard' : 'notes.heard')
  return t(official ? 'notes.not-visited' : 'notes.visited')
}
</script>

<template>
  <DialogRoot :open="Boolean(review)" @update:open="value => { if (!value) notes.cancelSync() }">
    <DialogPortal>
      <DialogOverlay class="dialog-overlay" />
      <DialogContent class="dialog-content notes-conflict-dialog" @close-auto-focus="restoreFocus" @escape-key-down="event => { if (notes.busy.value) event.preventDefault() }" @interact-outside="event => { if (notes.busy.value) event.preventDefault() }">
        <header class="notes-conflict-heading">
          <div class="notes-conflict-heading-copy">
            <DialogTitle>{{ t('notes.conflicts-title', { count: rows.length }) }}</DialogTitle>
            <p v-if="review?.profileName">
              {{ review.profileName }}
            </p>
          </div>
          <DialogDescription class="sr-only">
            {{ t('notes.conflicts-description') }}
          </DialogDescription>
          <DialogClose class="icon-button dialog-close" :disabled="notes.busy.value" :aria-label="t('notes.close-conflicts')">
            <span class="i-lucide:x" aria-hidden="true" />
          </DialogClose>
        </header>
        <div class="notes-conflict-columns" aria-hidden="true">
          <span class="notes-conflict-col-point">{{ t('notes.conflict-point') }}</span>
          <span class="notes-conflict-col-states">
            <span class="notes-conflict-col-local">{{ t('notes.local-progress') }}</span>
            <span class="notes-conflict-col-arrow">/</span>
            <span class="notes-conflict-col-official">{{ t('notes.official-progress') }}</span>
          </span>
          <span class="notes-conflict-col-adopt">{{ t('notes.adopt-official') }}</span>
        </div>
        <ul ref="list" class="notes-conflict-list">
          <li role="presentation" aria-hidden="true" :style="{ height: `${virtual.window.value.top}px` }" />
          <li v-for="{ conflict, index } in visibleRows" :key="conflict.point.id" :data-virtual-index="index" class="notes-conflict-row" :class="{ 'is-selected': selected.includes(conflict.point.id) }">
            <label class="notes-conflict-main" :for="`notes-conflict-${conflict.point.id}`">
              <span class="notes-conflict-name">
                <span :class="pointIcon(game, conflict.point)" aria-hidden="true" />
                <span class="notes-conflict-title">{{ conflict.point.name }}</span>
              </span>
              <span class="notes-conflict-states">
                <span class="notes-conflict-local" :data-shrine-state="conflict.point.category === 'shrine' ? conflict.local : undefined"><span class="sr-only">{{ t('notes.local-progress') }} </span>{{ stateLabel(conflict, false) }}</span>
                <span class="notes-conflict-arrow" aria-hidden="true">→</span>
                <span class="notes-conflict-official"><span class="sr-only">{{ t('notes.official-progress') }} </span>{{ stateLabel(conflict, true) }}</span>
              </span>
            </label>
            <CheckboxRoot :id="`notes-conflict-${conflict.point.id}`" class="notes-conflict-checkbox" :model-value="selected.includes(conflict.point.id)" :disabled="notes.busy.value" :aria-label="t('notes.adopt-point', { name: conflict.point.name })" @update:model-value="setSelected(conflict.point.id, $event)">
              <CheckboxIndicator><span class="i-lucide:check" aria-hidden="true" /></CheckboxIndicator>
            </CheckboxRoot>
          </li>
          <li role="presentation" aria-hidden="true" :style="{ height: `${virtual.window.value.bottom}px` }" />
        </ul>
        <p v-if="notes.errorCode.value" class="error-message" role="alert">
          {{ t(`notes.error-${notes.errorCode.value}`) }}
        </p>
        <footer class="notes-conflict-actions">
          <button type="button" class="button secondary" :disabled="notes.busy.value" @click="notes.confirmSync([])">
            {{ t('notes.keep-local-sync') }}
          </button>
          <button type="button" class="button primary" :disabled="notes.busy.value || !selected.length" @click="notes.confirmSync(selected)">
            {{ notes.busy.value ? t('common.processing') : selected.length ? `${t('notes.adopt-selected-sync')} (${selected.length})` : t('notes.adopt-selected-sync') }}
          </button>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
.dialog-content.notes-conflict-dialog {
  display: flex;
  flex-direction: column;
  width: min(660px, calc(100vw - 32px));
  max-height: 86dvh;
  padding: 0;
  overflow: hidden;
}
.notes-conflict-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex: none;
  padding: 18px 20px 14px;
}
.notes-conflict-heading-copy {
  min-width: 0;
}
.notes-conflict-heading h2 {
  margin: 0;
  font-size: 17px;
  line-height: 1.35;
}
.notes-conflict-heading p {
  margin: 3px 0 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--muted);
}
.notes-conflict-heading .dialog-close {
  position: static;
  flex: none;
  margin: -4px -6px 0 0;
  font-size: 18px;
}
.notes-conflict-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 220px 40px;
  align-items: center;
  column-gap: 14px;
  flex: none;
  padding: 8px 20px;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: #1d2024;
  color: var(--muted);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.4;
}
.notes-conflict-col-states {
  display: grid;
  grid-template-columns: 92px 24px 104px;
  align-items: center;
}
.notes-conflict-col-local {
  text-align: right;
}
.notes-conflict-col-arrow {
  text-align: center;
  opacity: 0.45;
}
.notes-conflict-col-adopt {
  text-align: center;
}
.notes-conflict-list {
  overflow-anchor: none;
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
}
.notes-conflict-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 40px;
  align-items: center;
  column-gap: 14px;
  padding: 0 20px;
  border-top: 1px solid #8f97a31c;
  transition: background-color 120ms ease;
}
.notes-conflict-row[data-virtual-index='0'] {
  border-top: 0;
}
.notes-conflict-row:hover {
  background: #ffffff05;
}
.notes-conflict-row.is-selected {
  background: #d1bb860f;
}
.notes-conflict-row .notes-conflict-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 220px;
  align-items: center;
  gap: 0 14px;
  min-width: 0;
  padding: 10px 0;
  color: var(--ink);
  font-size: 13px;
  cursor: pointer;
}
.notes-conflict-name {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.notes-conflict-name > span:first-child {
  flex: none;
  width: 20px;
  height: 20px;
  color: var(--gold);
}
.notes-conflict-title {
  min-width: 0;
  color: #e7e9df;
  line-height: var(--icon-label-line-height);
  overflow-wrap: anywhere;
}
.notes-conflict-states {
  display: grid;
  grid-template-columns: 92px 24px 104px;
  align-items: center;
  font-size: 12.5px;
  line-height: 1.4;
}
.notes-conflict-local {
  text-align: right;
  color: #cfd4da;
  transition: opacity 120ms ease;
}
.notes-conflict-local[data-shrine-state='complete'] {
  color: #68b9ee;
}
.notes-conflict-local[data-shrine-state='discovered'] {
  color: #e4af56;
}
.notes-conflict-arrow {
  text-align: center;
  color: #646c78;
  font-size: 11px;
  transition: color 120ms ease;
}
.notes-conflict-official {
  color: var(--muted);
  transition: color 120ms ease;
}
.notes-conflict-row.is-selected .notes-conflict-local {
  opacity: 0.48;
  text-decoration: line-through;
}
.notes-conflict-row.is-selected .notes-conflict-arrow {
  color: var(--gold);
}
.notes-conflict-row.is-selected .notes-conflict-official {
  color: #ede4c5;
  font-weight: 500;
}
.notes-conflict-checkbox {
  display: flex;
  align-items: center;
  justify-content: center;
  justify-self: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 1px solid #8f97a35c;
  border-radius: 5px;
  background: #191c20;
  color: #1d2024;
  transition:
    border-color 120ms ease,
    background-color 120ms ease;
}
.notes-conflict-checkbox[data-state='checked'] {
  border-color: var(--gold);
  background: #cdb887;
}
.notes-conflict-checkbox:focus-visible {
  outline: 2px solid var(--gold);
  outline-offset: 3px;
}
.notes-conflict-checkbox > span {
  display: flex;
  font-size: 13px;
}
.notes-conflict-actions {
  display: flex;
  flex: none;
  justify-content: flex-end;
  align-items: center;
  gap: 10px;
  padding: 14px 20px;
  border-top: 1px solid var(--line);
}
.notes-conflict-actions .button {
  font-size: 13px;
  padding: 7px 14px;
}
.notes-conflict-dialog > .error-message {
  flex: none;
  margin: 10px 20px;
  padding: 10px 12px;
}
@media (max-width: 600px) {
  .dialog-content.notes-conflict-dialog {
    width: min(660px, calc(100vw - 24px));
  }
  .notes-conflict-heading {
    padding: 15px 16px 12px;
  }
  .notes-conflict-heading h2 {
    font-size: 16px;
  }
  .notes-conflict-heading .dialog-close {
    margin: -10px -10px -6px 0;
  }
  .notes-conflict-columns {
    grid-template-columns: minmax(0, 1fr) 32px;
    column-gap: 10px;
    padding: 7px 16px;
  }
  .notes-conflict-col-point {
    display: none;
  }
  .notes-conflict-col-states {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .notes-conflict-col-local {
    text-align: left;
  }
  .notes-conflict-row {
    grid-template-columns: minmax(0, 1fr) 32px;
    column-gap: 10px;
    padding: 0 16px;
  }
  .notes-conflict-row .notes-conflict-main {
    grid-template-columns: minmax(0, 1fr);
    gap: 3px;
    padding: 10px 0;
  }
  .notes-conflict-name {
    gap: 8px;
  }
  .notes-conflict-name > span:first-child {
    width: 16px;
    height: 16px;
  }
  .notes-conflict-title {
    font-size: 13.5px;
    font-weight: 500;
    line-height: 1.35;
  }
  .notes-conflict-states {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding-left: 24px;
    font-size: 12px;
    line-height: 1.35;
  }
  .notes-conflict-local {
    text-align: left;
  }
  .notes-conflict-actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 8px;
    padding: 12px 16px;
  }
  .notes-conflict-actions .button {
    width: 100%;
    height: auto;
    min-height: 40px;
    padding: 8px 10px;
    font-size: 13px;
    line-height: 1.3;
    white-space: normal;
    text-align: center;
  }
  .notes-conflict-dialog > .error-message {
    margin: 8px 16px;
  }
}
</style>
