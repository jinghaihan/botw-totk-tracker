<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { useStorageProtection } from '@/composables/storage-protection'
import { currentLocale, tr as t } from '@/modules/i18n'

defineProps<{ hasProfiles: boolean }>()
const emit = defineEmits<{ preview: [file: File] }>()
const protection = useStorageProtection()
const { persistent, directory, candidate, pending, busy, fileError, missing, memory } = protection
const permissionLost = computed(() => fileError.value?.key === 'error.backup-permission')

function formatTime(date: string) {
  return new Date(date).toLocaleString(currentLocale.value, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
}
function preview() {
  void protection.preview(file => emit('preview', file))
}
</script>

<template>
  <div class="protection">
    <div v-if="missing && !hasProfiles" class="notice" role="alert">
      {{ t('protection.missing') }}
    </div>
    <div class="backup-row">
      <div class="backup-info">
        <strong>{{ t('protection.auto') }}</strong>
        <span v-if="fileError" :class="permissionLost ? 'notice' : 'failure'" role="alert">
          {{ t(fileError.key, fileError.values) }}
        </span>
        <span v-else-if="candidate?.savedAt" class="notice">{{ t('protection.found', { time: formatTime(candidate.savedAt) }) }}</span>
        <span v-else-if="!protection.canChoose">{{ t('protection.no-folder') }}</span>
        <span v-else-if="directory" role="status">
          <span class="folder">{{ directory.label }}</span>
          <template v-if="pending">{{ t('protection.pending') }}</template>
          <template v-else-if="directory.savedAt">{{ t('protection.last', { time: formatTime(directory.savedAt) }) }}</template>
          <template v-else>{{ t('protection.waiting') }}</template>
        </span>
        <span v-else-if="persistent === false || !protection.canPersist">{{ t('protection.best-effort') }}</span>
        <span v-else>{{ t('protection.description') }}</span>
      </div>
      <div v-if="candidate" class="controls">
        <button type="button" class="button secondary" :disabled="busy" @click="candidate = undefined">
          {{ t('common.cancel') }}
        </button>
        <button type="button" class="button secondary" :disabled="busy" @click="preview">
          {{ t('protection.preview') }}
        </button>
        <button v-if="hasProfiles" type="button" class="button secondary" :disabled="busy" @click="protection.enableSelected">
          {{ t('protection.resume') }}
        </button>
      </div>
      <div v-else-if="directory" class="controls">
        <button v-if="hasProfiles || permissionLost" type="button" class="button secondary" :disabled="busy" @click="protection.retry">
          {{ t(permissionLost ? 'protection.authorize' : fileError ? 'protection.retry' : 'protection.now') }}
        </button>
        <button v-else-if="directory.savedAt" type="button" class="button secondary" :disabled="busy" @click="preview">
          {{ t('protection.preview') }}
        </button>
        <DropdownMenuRoot>
          <DropdownMenuTrigger class="icon-button" :aria-label="t('mobile.more')" :disabled="busy">
            <span class="i-lucide:ellipsis" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent class="select-menu" align="end" :side-offset="6" :collision-padding="10">
              <DropdownMenuItem v-if="directory.savedAt && hasProfiles" class="select-item" @select="preview">
                {{ t('protection.preview') }}
              </DropdownMenuItem>
              <DropdownMenuItem v-if="protection.canChoose" class="select-item" @select="protection.connect">
                {{ t('protection.change') }}
              </DropdownMenuItem>
              <DropdownMenuItem class="select-item" @select="protection.disconnect">
                {{ t('protection.disconnect') }}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </div>
      <button v-else-if="protection.canChoose" type="button" class="button secondary" :disabled="busy" @click="protection.connect">
        <span class="i-lucide:folder-open" aria-hidden="true" />{{ t('protection.choose') }}
      </button>
    </div>
    <button v-if="memory && (fileError || missing)" type="button" class="button secondary" @click="protection.emergency">
      {{ t('protection.emergency') }}
    </button>
  </div>
</template>

<style scoped>
.protection {
  background: #22252a;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 14px 16px;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.6;
}
.backup-row,
.backup-info,
.controls {
  display: flex;
  align-items: center;
  gap: 10px;
}
.backup-row {
  flex-wrap: wrap;
  justify-content: space-between;
}
.backup-info {
  min-width: 0;
  flex: 1 1 220px;
  overflow-wrap: anywhere;
}
.backup-info strong {
  flex: none;
  font-size: 14px;
  color: var(--ink);
  font-weight: 500;
}
.controls {
  flex-wrap: wrap;
  justify-content: flex-end;
  margin-left: auto;
  gap: 6px;
}
.folder::after {
  content: ' ·';
}
.protection > .button {
  margin-top: 8px;
}
.notice {
  color: var(--gold);
}
.failure {
  color: #e9a591;
}
@media (max-width: 760px), (pointer: coarse) and (max-height: 499px) {
  .backup-info {
    display: grid;
    flex-basis: 110px;
    gap: 2px;
  }
  .backup-info strong {
    overflow-wrap: normal;
  }
  .folder {
    display: block;
  }
  .folder::after {
    content: none;
  }
  .protection .button,
  .protection .icon-button {
    min-width: 44px;
    min-height: 44px;
  }
}
</style>
