<script setup lang="ts">
import type { SaveCandidate } from '@/games/import-folder'
import type { SaveProfile } from '@/storage/profiles'
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { useStorageProtection } from '@/composables/storage-protection'
import { AppError } from '@/domain/errors'
import { planProgressImport } from '@/domain/import-progress'
import { loadCatalog } from '@/games/catalog'
import { readHeroPathFiles } from '@/games/hero-path'
import { importFileAccept, isBackupFile, readDroppedFiles } from '@/games/import-drop'
import { inspectSaveFolder, profileCandidates } from '@/games/import-folder'
import { readSaveFile } from '@/games/read-save'
import { currentLocale, tr as t } from '@/modules/i18n'
import { readProfileBackup, restoreProfileBackup } from '@/storage/backup'
import { listAnnotations, saveProfile } from '@/storage/profiles'
import SelectField from './select-field.vue'

const emit = defineEmits<{ updated: [id: string] }>()
const protection = useStorageProtection()
const fileInput = ref<HTMLInputElement>()
const folderInput = ref<HTMLInputElement>()
let pending: SaveProfile | undefined
const target = shallowRef<SaveProfile>()
const candidates = shallowRef<SaveCandidate[]>([])
const selected = ref('')
const candidate = computed(() => candidates.value[Number(selected.value)])
const error = shallowRef<AppError>()
const saving = ref(false)
const preview = shallowRef<Awaited<ReturnType<typeof prepare>>>()
const backup = shallowRef<Awaited<ReturnType<typeof readProfileBackup>>>()
const sourceId = ref('')
const sourceProfile = computed(() => backup.value?.sources.find(profile => profile.id === sourceId.value))
const sourceOptions = computed(() => backup.value?.sources.map((profile, index) => ({
  value: profile.id,
  label: `${index + 1}. ${profile.name}`,
})) ?? [])
const marks = computed(() => backup.value?.backup.annotations.filter(a => a.profileId === sourceId.value && a.status && !a.pointId.startsWith('custom:')).length ?? 0)
const mode = computed(() => preview.value?.mode ?? (target.value?.mode === 'unknown' ? sourceProfile.value?.mode ?? 'unknown' : target.value?.mode))
const confirmLabel = computed(() => {
  if (backup.value)
    return t('import.backup-replace-action')
  const name = target.value?.name
  return name && name.length <= 12 ? t('import.confirm-update', { name }) : t('import.update-progress')
})
const slots = computed(() => candidates.value.map((slot, index) => ({ value: String(index), label: slot.path })))
let revision = 0

function pick(profile: SaveProfile, source: 'file' | 'folder') {
  const input = source === 'folder' ? folderInput.value : fileInput.value
  if (!input || target.value)
    return
  pending = profile
  input.value = ''
  input.click()
}
function onChange(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  if (pending && files.length)
    void open(pending, { files, source: input === folderInput.value ? 'folder' : 'file' })
  pending = undefined
  input.value = ''
}
function drop(profile: SaveProfile, transfer: DataTransfer) {
  if (!target.value)
    void open(profile, readDroppedFiles(transfer))
}
defineExpose({ pick, drop })

type Source = Awaited<ReturnType<typeof readDroppedFiles>>
async function open(profile: SaveProfile, source: Source | Promise<Source>) {
  const request = ++revision
  target.value = profile
  try {
    const { files, source: kind } = await source
    const file = files[0]
    if (!file)
      throw new AppError('error.folder-no-save')
    if (kind === 'file' && isBackupFile(file)) {
      const result = await readProfileBackup(file, profile)
      if (request === revision) {
        sourceId.value = result.selectedId
        backup.value = result
      }
      return
    }
    const slots: SaveCandidate[] = kind === 'folder'
      ? profileCandidates(await inspectSaveFolder(files), profile)
      : [{ file, path: file.name, game: profile.game, mode: profile.game === 'botw' ? 'unknown' : 'normal', savedAt: file.lastModified }]
    if (request === revision) {
      selected.value = '0'
      candidates.value = slots
    }
  }
  catch (e) {
    if (request === revision)
      error.value = AppError.from(e, 'error.save-read')
  }
}

async function prepare(profile: SaveProfile, slot: SaveCandidate) {
  const snapshot = await readSaveFile(slot.file, slot.path)
  if (snapshot.game !== profile.game)
    throw new AppError('error.import-game-mismatch')
  const mode = slot.mode === 'unknown' ? profile.mode : slot.mode
  const [catalog, annotations, heroPath] = await Promise.all([
    loadCatalog(snapshot.game, mode),
    listAnnotations(profile.id),
    readHeroPathFiles(snapshot.game, slot.pathFiles),
  ])
  const plan = planProgressImport(snapshot, catalog, annotations, profile.snapshot)
  return { snapshot, mode, catalog, heroPath, plan }
}

watch(candidate, async (slot, _, cleanup) => {
  preview.value = undefined
  if (!slot || !target.value)
    return
  error.value = undefined
  let cancelled = false
  cleanup(() => {
    cancelled = true
  })
  try {
    const result = await prepare(target.value, slot)
    if (!cancelled)
      preview.value = result
  }
  catch (e) {
    if (!cancelled)
      error.value = AppError.from(e, 'error.save-read')
  }
}, { flush: 'sync' })

function close() {
  if (saving.value)
    return
  revision++
  target.value = undefined
  backup.value = undefined
  sourceId.value = ''
  candidates.value = []
  error.value = undefined
}

async function confirm() {
  const profile = target.value
  const data = preview.value
  const source = sourceProfile.value
  const json = backup.value?.backup
  if (!profile || (!data && !(json && source)) || saving.value)
    return
  saving.value = true
  try {
    await protection.checkpoint()
    if (json && source)
      await restoreProfileBackup(json, source.id, profile.id)
    else if (data)
      await saveProfile(data.snapshot, profile.name, profile.id, data.mode, data.catalog, data.heroPath)
    emit('updated', profile.id)
  }
  catch (e) {
    error.value = AppError.from(e, 'error.save-failed')
    return
  }
  finally {
    saving.value = false
  }
  close()
}
</script>

<template>
  <input ref="fileInput" type="file" hidden :accept="importFileAccept" @change="onChange">
  <input ref="folderInput" type="file" webkitdirectory multiple hidden @change="onChange">
  <DialogRoot :open="!!target" @update:open="value => { if (!value) close() }">
    <DialogPortal v-if="target">
      <DialogOverlay class="dialog-overlay" />
      <DialogContent class="dialog-content profile-preview">
        <DialogTitle>{{ t(backup ? 'import.restore-backup' : 'import.save') }}</DialogTitle>
        <DialogDescription class="destination">
          <span>{{ t('import.target') }}</span>
          <strong>{{ target.name }}</strong>
          <span>{{ t(target.game === 'botw' ? 'game.botw' : 'game.totk') }}<template v-if="target.game === 'botw' && mode !== 'unknown'"> · {{ t(mode === 'master' ? 'game.master-mode' : 'game.normal-mode') }}</template></span>
        </DialogDescription>
        <div v-if="candidate" class="source">
          <div class="source-label">
            <span>{{ t('import.file') }}</span>
            <time>{{ new Date(candidate.savedAt).toLocaleString(currentLocale, { hour12: false }) }}</time>
          </div>
          <SelectField v-if="slots.length > 1" v-model="selected" class="slot-picker" :label="t('import.select-other-save')" :options="slots" :disabled="saving">
            <template #trigger>
              <span class="i-lucide:file-up" aria-hidden="true" /><span>{{ candidate.path }}</span><span class="i-lucide:chevrons-up-down" aria-hidden="true" />
            </template>
          </SelectField>
          <div v-else class="single-file">
            <span class="i-lucide:file-up" aria-hidden="true" />{{ candidate.path }}
          </div>
        </div>
        <div v-if="backup" class="source">
          <div class="source-label">
            <span>{{ t('import.backup-source') }}</span>
            <time>{{ new Date(backup.backup.exportedAt).toLocaleString(currentLocale, { hour12: false }) }}</time>
          </div>
          <div class="single-file">
            <span class="i-lucide:file-up" aria-hidden="true" />{{ backup.filename }}
          </div>
          <SelectField v-if="sourceOptions.length > 1" v-model="sourceId" class="slot-picker backup-picker" :label="t('import.backup-source')" :options="sourceOptions" :disabled="saving" />
          <div v-if="sourceProfile" class="backup-count">
            <span v-if="sourceOptions.length === 1">{{ sourceProfile.name }} · </span>{{ t('import.backup-marks', { count: marks }) }}
          </div>
          <p v-if="sourceProfile" class="notice">
            {{ t('import.backup-replace-description', { name: target.name }) }}
          </p>
        </div>
        <template v-else-if="preview">
          <dl class="changes">
            <div>
              <dt>{{ t('import.completed') }}</dt><dd class="completed">
                {{ preview.plan.completed }}
              </dd>
            </div>
            <div>
              <dt>{{ t('import.incomplete') }}</dt><dd :class="{ warn: preview.plan.incomplete }">
                {{ preview.plan.incomplete }}
              </dd>
            </div>
            <div>
              <dt>{{ t('import.replaced') }}</dt><dd :class="{ warn: preview.plan.replaced }">
                {{ preview.plan.replaced }}
              </dd>
            </div>
            <div><dt>{{ t('import.preserved') }}</dt><dd>{{ preview.plan.preserved }}</dd></div>
          </dl>
          <p v-if="candidate?.mode === 'unknown'" class="notice">
            {{ t('import.unverified-mode') }}
          </p>
          <p v-if="target.heroPath && !preview.heroPath" class="notice">
            {{ t('import.clear-path') }}
          </p>
        </template>
        <p v-else-if="!error" role="status">
          {{ t('common.loading') }}
        </p>
        <p v-if="error" class="error-message" role="alert">
          {{ t(error.key, error.values) }}
        </p>
        <div class="dialog-actions">
          <button type="button" class="button secondary" :disabled="saving" @click="close">
            {{ t('common.cancel') }}
          </button>
          <button v-if="preview || sourceProfile" type="button" class="button primary" :disabled="saving" @click="confirm">
            {{ saving ? t('common.processing') : confirmLabel }}
          </button>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.profile-preview {
  overflow-wrap: anywhere;
}
.profile-preview .destination {
  display: grid;
  margin: 0;
  line-height: 1.6;
  border-bottom: 1px solid var(--line);
  padding-bottom: 16px;
}
.destination strong {
  font-size: 17px;
  color: var(--gold);
  font-weight: 600;
  margin: 3px 0;
}
.source {
  margin-top: 16px;
}
.backup-count,
.backup-picker {
  margin-top: 8px;
  font-size: 13px;
}
.source .notice {
  margin-top: 12px;
  font-size: 13px;
  line-height: 1.6;
}
.source-label,
.single-file,
.source :deep(.slot-picker) {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.source-label {
  justify-content: space-between;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--muted);
  margin-bottom: 4px;
}
.source :deep(.slot-picker) {
  width: 100%;
  height: auto;
  white-space: normal;
}
.source :deep(.slot-picker) > span:nth-child(2) {
  flex: 1;
  text-align: left;
}
.source span[aria-hidden] {
  flex-shrink: 0;
  color: var(--muted);
  font-size: 15px;
}
.changes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1px;
  border: 1px solid var(--line);
  background: var(--line);
  border-radius: 8px;
  overflow: hidden;
  margin: 12px 0 0;
}
.changes div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px;
  background: #1e2125;
}
.changes dt {
  font-size: 13px;
  color: #bec4cc;
}
.changes dd {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.completed {
  color: var(--complete);
}
.profile-preview .notice,
.warn {
  color: var(--gold);
}
.profile-preview .error-message {
  color: #efad98;
}
.dialog-actions .button {
  height: auto;
  min-height: var(--control-height);
  white-space: normal;
  overflow-wrap: anywhere;
}
.dialog-actions .secondary {
  flex-shrink: 0;
}
@media (max-width: 520px) {
  .changes div {
    flex-direction: column-reverse;
    align-items: flex-start;
    gap: 4px;
    padding: 10px;
  }
  .changes dt {
    font-size: 12px;
  }
  .dialog-actions .button {
    min-height: 44px;
  }
}
</style>
