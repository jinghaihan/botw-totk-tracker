<script setup lang="ts">
import type { SaveProfile } from '@/storage/profiles'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { useZeldaNotesSync } from '@/composables/zelda-notes-sync'
import { currentLocale, tr as t } from '@/modules/i18n'

const props = defineProps<{ profile: SaveProfile }>()
const emit = defineEmits<{ manage: [] }>()

const open = ref(false)
const notes = useZeldaNotesSync()

const account = computed(() => notes.accountById(props.profile.zeldaNotesAccountId))
const isReady = computed(() => notes.phase.value === 'connected' && Boolean(account.value))
const accountLabel = computed(() => account.value?.nickname ?? t('notes.account-offline'))

const syncedLabel = computed(() => {
  const value = props.profile.zeldaNotesSyncedAt
  if (!value)
    return t('notes.never-synced')
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? t('notes.never-synced') : t('notes.last-synced', { time: date.toLocaleString(currentLocale.value, { hour12: false }) })
})

watch(open, (isOpen) => {
  if (!isOpen)
    return
  notes.clearNotice()
  void notes.refreshStatus('silent')
})

async function triggerSync() {
  if (!props.profile.zeldaNotesAccountId)
    return
  await notes.syncProfile(props.profile.id, props.profile.zeldaNotesAccountId)
  if (notes.pendingSync.value)
    open.value = false
}

function openSettings() {
  open.value = false
  emit('manage')
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <button
        type="button"
        class="icon-button notes-sync-trigger"
        :class="{ 'is-open': open }"
        :aria-label="t('notes.sync-tooltip')"
        :title="`${t('notes.sync-tooltip')} · ${accountLabel}`"
      >
        <span :class="notes.busy.value ? 'i-lucide:loader-circle notes-popover-spin' : 'i-lucide:refresh-cw'" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent class="notes-sync-popover" side="bottom" align="end" :side-offset="6" :collision-padding="12">
        <div class="notes-popover-header">
          <div class="notes-popover-account">
            <span class="notes-popover-dot" :class="{ 'is-online': isReady }" aria-hidden="true" />
            <strong>{{ accountLabel }}</strong>
            <span class="notes-popover-tag">{{ t('notes.title') }}</span>
          </div>
          <span class="notes-popover-meta">{{ syncedLabel }}</span>
        </div>

        <div class="notes-popover-divider" />

        <div class="notes-popover-actions">
          <button type="button" class="notes-popover-item is-primary" :disabled="!isReady || notes.busy.value" @click="triggerSync">
            <span :class="notes.busy.value ? 'i-lucide:loader-circle notes-popover-spin' : 'i-lucide:refresh-cw'" aria-hidden="true" />
            <span>{{ notes.busy.value ? t('common.processing') : t('notes.sync') }}</span>
          </button>
          <button type="button" class="notes-popover-item" @click="openSettings">
            <span class="i-lucide:settings" aria-hidden="true" />
            <span>{{ t('notes.manage') }}</span>
          </button>
        </div>

        <p v-if="notes.syncedProfileId.value === profile.id" role="status" class="notes-popover-notice">
          {{ t('notes.sync-success') }}
        </p>
        <p v-if="notes.errorCode.value" role="alert" class="notes-popover-error">
          {{ t(`notes.error-${notes.errorCode.value}`) }}
        </p>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style>
.notes-sync-trigger {
  color: #9ba3af;
}
.notes-sync-trigger:hover,
.notes-sync-trigger.is-open {
  color: var(--gold);
}
.notes-sync-popover {
  z-index: 90;
  display: grid;
  width: 216px;
  max-width: calc(100vw - 24px);
  padding: 6px;
  border: 1px solid #8f97a338;
  border-radius: 10px;
  background: #1f2227;
  color: var(--ink);
  box-shadow:
    0 12px 32px #0009,
    0 2px 6px #0005;
}
.notes-popover-header {
  display: grid;
  gap: 3px;
  padding: 6px 8px 8px;
}
.notes-popover-account {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.notes-popover-account strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #eceef1;
  font-size: 13px;
  font-weight: 500;
}
.notes-popover-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #d6ac88;
}
.notes-popover-dot.is-online {
  background: #7ec293;
  box-shadow: 0 0 0 2.5px #7ec29324;
}
.notes-popover-tag {
  flex: none;
  margin-left: auto;
  color: #7e8691;
  font-size: 10px;
  letter-spacing: 0.02em;
}
.notes-popover-meta {
  padding-left: 13px;
  color: #7e8691;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.notes-popover-divider {
  height: 1px;
  margin: 2px 4px 4px;
  background: #8f97a322;
}
.notes-popover-actions {
  display: grid;
  gap: 2px;
}
.notes-popover-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 32px;
  padding: 6px 8px;
  border-radius: 6px;
  background: transparent;
  color: #a9b1bc;
  font-size: 13px;
  font-weight: 450;
  text-align: left;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}
.notes-popover-item > [class*='i-'] {
  flex: none;
  width: 14px;
  height: 14px;
  color: #848d99;
  transition: color 120ms ease;
}
.notes-popover-item:hover:not(:disabled),
.notes-popover-item:focus-visible {
  background: #ffffff0a;
  color: #eceef1;
}
.notes-popover-item:hover:not(:disabled) > [class*='i-'] {
  color: #d0d5dc;
}
.notes-popover-item.is-primary {
  color: #ebe4ce;
  font-weight: 500;
}
.notes-popover-item.is-primary > [class*='i-'] {
  color: var(--gold);
}
.notes-popover-item.is-primary:hover:not(:disabled),
.notes-popover-item.is-primary:focus-visible {
  background: #d1bb861a;
  color: #f5eed8;
}
.notes-popover-item.is-primary:hover:not(:disabled) > [class*='i-'] {
  color: #e6cf96;
}
.notes-popover-item:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.notes-popover-notice,
.notes-popover-error {
  margin: 6px 4px 2px;
  padding: 7px 9px;
  border-radius: 6px;
  font-size: 11px;
  line-height: 1.5;
}
.notes-popover-notice {
  border: 1px solid #7ec29338;
  background: #7ec29314;
  color: #a7d9b6;
}
.notes-popover-error {
  border: 1px solid #bc8e6940;
  background: #69463624;
  color: #d6ac88;
}
.notes-popover-spin {
  animation: notes-popover-spin 1s linear infinite;
}
@keyframes notes-popover-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
