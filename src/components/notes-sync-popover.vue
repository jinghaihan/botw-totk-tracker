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
  void notes.refreshStatus(true)
})

async function triggerSync() {
  if (!props.profile.zeldaNotesAccountId)
    return
  await notes.syncProfile(props.profile.id, props.profile.zeldaNotesAccountId)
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
        :aria-label="t('notes.sync-tooltip')"
        :title="`${t('notes.sync-tooltip')} · ${accountLabel}`"
      >
        <span :class="notes.busy.value ? 'i-lucide:loader-circle notes-popover-spin' : 'i-lucide:refresh-cw'" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent class="notes-sync-popover" side="bottom" align="end" :side-offset="8" :collision-padding="12">
        <div class="notes-popover-head">
          <span class="notes-popover-account">
            <span class="notes-popover-dot" :class="{ 'is-online': isReady }" aria-hidden="true" />
            <strong>{{ accountLabel }}</strong>
          </span>
          <span class="notes-popover-tag">{{ t('notes.title') }}</span>
        </div>
        <p class="notes-popover-meta">
          {{ syncedLabel }}
        </p>
        <button type="button" class="button primary notes-popover-action" :disabled="!isReady || notes.busy.value" @click="triggerSync">
          <span :class="notes.busy.value ? 'i-lucide:loader-circle notes-popover-spin' : 'i-lucide:refresh-cw'" aria-hidden="true" />
          <span>{{ notes.busy.value ? t('common.processing') : t('notes.sync') }}</span>
        </button>
        <p v-if="notes.syncPendingProfileId.value === profile.id" role="status" class="notes-popover-notice">
          {{ t('notes.sync-pending') }}
        </p>
        <p v-if="notes.errorCode.value" role="alert" class="notes-popover-error">
          {{ t(`notes.error-${notes.errorCode.value}`) }}
        </p>
        <button type="button" class="notes-popover-manage" @click="openSettings">
          <span>{{ t('notes.manage') }}</span>
          <span class="i-lucide:chevron-right" aria-hidden="true" />
        </button>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style>
.notes-sync-trigger {
  color: #aeb6c1;
}
.notes-sync-trigger:hover {
  color: var(--gold);
}
.notes-sync-popover {
  z-index: 90;
  display: grid;
  gap: 10px;
  width: 244px;
  max-width: calc(100vw - 24px);
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #24282bf7;
  color: var(--ink);
  box-shadow: 0 10px 30px #0006;
}
.notes-popover-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.notes-popover-account {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.notes-popover-account strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 500;
}
.notes-popover-dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #d6ac88;
}
.notes-popover-dot.is-online {
  background: #84b896;
  box-shadow: 0 0 0 3px #84b89624;
}
.notes-popover-tag {
  flex: none;
  color: var(--muted);
  font-size: 11px;
}
.notes-popover-meta {
  margin: -4px 0 0;
  color: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.notes-popover-action {
  width: 100%;
  min-height: 34px;
  padding: 6px 10px;
  font-size: 13px;
}
.notes-popover-notice,
.notes-popover-error {
  margin: 0;
  padding: 8px 10px;
  border-radius: 5px;
  font-size: 11px;
  line-height: 1.55;
}
.notes-popover-notice {
  border: 1px solid #d1bb8638;
  background: #d1bb8610;
  color: #dcd4ba;
}
.notes-popover-error {
  border: 1px solid #bc8e6945;
  background: #69463624;
  color: #d6ac88;
}
.notes-popover-manage {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 2px 0;
  border-top: 1px solid #8f97a324;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}
.notes-popover-manage:hover {
  color: var(--ink);
}
.notes-popover-manage > [class*='i-'] {
  width: 14px;
  height: 14px;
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
