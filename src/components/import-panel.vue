<script setup lang="ts">
import type { GameSnapshot } from '@/domain/game'
import type { FolderSaveGroup } from '@/games/import-folder'
import type { SaveProfile } from '@/storage/profiles'
import { CheckboxIndicator, CheckboxRoot } from 'reka-ui'
import { useMeasuredList } from '@/composables/measured-list'
import { AppError } from '@/domain/errors'
import { planProgressImport } from '@/domain/import-progress'
import { loadCatalog } from '@/games/catalog'
import { readBotwHeroPath, readTotkHeroPath } from '@/games/hero-path'
import { readDroppedFiles } from '@/games/import-drop'
import { inspectSaveFolder } from '@/games/import-folder'
import { readSave } from '@/games/read-save'
import { currentLocale, tr as t } from '@/modules/i18n'
import { backupSchema, isBackupTargetCompatible, restoreBackup } from '@/storage/backup'
import { db, listAnnotations, saveProfile } from '@/storage/profiles'
import SelectField from './select-field.vue'

type ImportSource = 'file' | 'folder'
const props = defineProps<{ profiles: SaveProfile[], activeId: string }>()
const emit = defineEmits<{ imported: [profileId: string] }>()

const fileInput = ref<HTMLInputElement>()
const folderInput = ref<HTMLInputElement>()
const source = ref<ImportSource>('file')
const backup = shallowRef<ReturnType<typeof backupSchema.parse>>()
const backupTargets = ref<Record<string, string>>({})
const backupReplacements = ref<Record<string, string>>({})
const singleSave = shallowRef<GameSnapshot>()
const groups = shallowRef<FolderSaveGroup[]>([])
const selected = ref<Record<string, string>>({})
const host = ref<HTMLElement>()
const backupList = ref<HTMLElement>()
const groupList = ref<HTMLElement>()
const scrollElement = () => host.value?.closest<HTMLElement>('.settings-page') ?? undefined
const backupVirtual = useMeasuredList(backupList, () => backup.value?.profiles ?? [], () => 240, { scrollElement })
const groupVirtual = useMeasuredList(groupList, () => groups.value, () => 200, { scrollElement })
const visibleBackups = computed(() => backupVirtual.indices.value.map(index => ({ profile: backup.value!.profiles[index], index })))
const visibleGroups = computed(() => groupVirtual.indices.value.map(index => ({ group: groups.value[index], index })))
const targets = ref<Record<string, string>>({})
const modes = ref<Record<string, string>>({})
const previews = shallowRef<Record<string, ReturnType<typeof planProgressImport>>>({})
const previewing = ref(false)
let parsedFiles = new WeakMap<File, Promise<GameSnapshot>>()
const enabled = ref<Record<string, boolean>>({})
const error = shallowRef<AppError>()
const busy = ref(false)
const dragDepth = ref(0)
const compact = useMediaQuery('(max-width: 760px)')
const count = computed(() => groups.value.filter(group => enabled.value[group.id]).length)
const gameLabel = (group: FolderSaveGroup) => group.game === 'botw' ? t('game.botw') : t('game.totk')
const modeLabel = (group: FolderSaveGroup) => group.mode === 'master' ? t('game.master-mode') : t('game.normal-mode')
const backupAction = computed(() => {
  const targetsList = backup.value?.profiles.map(profile => backupTargets.value[profile.id]) ?? []
  return targetsList.every(target => target === 'new') ? t('import.backup-copy-action') : targetsList.every(target => target !== 'new') ? t('import.backup-replace-action') : t('import.backup-import')
})

function options(group: FolderSaveGroup) {
  const compatible = props.profiles.filter(profile => profile.game === group.game && (group.mode === 'unknown' || profile.mode === group.mode || (!profile.snapshot && profile.mode === 'unknown')))
  return [{ value: 'new', label: t('import.create-profile') }, ...compatible.map(profile => ({ value: profile.id, label: t('import.update-profile', { name: profile.name }) }))]
}
function backupOptions(profile: Pick<SaveProfile, 'game' | 'mode'>) {
  return props.profiles.filter(target => isBackupTargetCompatible(profile, target)).map(target => ({ value: target.id, label: target.name }))
}
function backupReplacement(profile: Pick<SaveProfile, 'id'>) {
  return props.profiles.find(target => target.id === backupReplacements.value[profile.id])
}
function changeBackupReplacement(profileId: string, targetId: string) {
  backupReplacements.value[profileId] = targetId
  backupTargets.value[profileId] = targetId
}
function chooseFile(from: ImportSource = 'file') {
  const input = from === 'folder' ? folderInput.value : fileInput.value
  if (!input || busy.value)
    return
  source.value = from
  input.value = ''
  input.click()
}
function clearSelection() {
  if (busy.value)
    return
  error.value = undefined
  backup.value = undefined
  groups.value = []
  dragDepth.value = 0
}

function dragEnter(event: DragEvent) {
  if (event.dataTransfer?.types.includes('Files'))
    dragDepth.value++
}
function dragLeave(event: DragEvent) {
  if (event.dataTransfer?.types.includes('Files'))
    dragDepth.value = Math.max(0, dragDepth.value - 1)
}
function dragOver(event: DragEvent) {
  if (event.dataTransfer)
    event.dataTransfer.dropEffect = busy.value ? 'none' : 'copy'
}

async function drop(event: DragEvent) {
  dragDepth.value = 0
  if (busy.value || !event.dataTransfer?.types.includes('Files'))
    return
  busy.value = true
  error.value = undefined
  try {
    const { files, source: droppedSource } = await readDroppedFiles(event.dataTransfer)
    busy.value = false
    if (!files.length)
      throw new AppError(droppedSource === 'folder' ? 'error.folder-no-save' : 'error.save-unrecognized')
    await readFiles(files, droppedSource)
  }
  catch (e) {
    error.value = AppError.from(e, 'error.save-read')
  }
  finally {
    busy.value = false
  }
}

async function parseSave(file: File, path: string) {
  if (file.size > 8_000_000)
    throw new AppError('error.save-too-large')
  if (!parsedFiles.has(file))
    parsedFiles.set(file, file.arrayBuffer().then(buffer => readSave(buffer, path)))
  return parsedFiles.get(file)!
}

watch(() => [groups.value, { ...selected.value }, { ...targets.value }, { ...enabled.value }, { ...modes.value }], async (_, __, cleanup) => {
  let cancelled = false
  cleanup(() => {
    cancelled = true
  })
  previewing.value = true
  previews.value = {}
  try {
    const entries = await Promise.all(groups.value.filter(group => enabled.value[group.id] && targets.value[group.id] !== 'new').map(async (group) => {
      const target = props.profiles.find(profile => profile.id === targets.value[group.id])
      const candidate = group.candidates.find(item => item.path === selected.value[group.id])
      if (!target || !candidate)
        throw new AppError('error.import-target-missing')
      const mode = group.mode === 'unknown' ? target.mode : group.mode
      const [snapshot, catalog, annotations] = await Promise.all([parseSave(candidate.file, candidate.path), loadCatalog(group.game, mode), listAnnotations(target.id)])
      return [group.id, planProgressImport(snapshot, catalog, annotations, target.snapshot)] as const
    }))
    if (!cancelled)
      previews.value = Object.fromEntries(entries)
  }
  catch (e) {
    if (!cancelled)
      error.value = AppError.from(e, 'error.save-read')
  }
  finally {
    if (!cancelled)
      previewing.value = false
  }
})

async function previewBackup(file: File) {
  if (file.size > 30_000_000)
    throw new AppError('error.backup-too-large')
  try {
    return backupSchema.parse(JSON.parse(await file.text()))
  }
  catch {
    throw new AppError('error.backup-invalid')
  }
}

async function choose(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  await readFiles(files, input === folderInput.value ? 'folder' : 'file')
}

async function readFiles(files: File[], from: ImportSource) {
  const file = files[0]
  if (!file || busy.value)
    return
  const fromFolder = from === 'folder'
  source.value = from
  busy.value = true
  error.value = undefined
  groups.value = []
  backup.value = undefined
  backupTargets.value = {}
  backupReplacements.value = {}
  singleSave.value = undefined
  parsedFiles = new WeakMap()
  try {
    let found: FolderSaveGroup[] = []
    if (fromFolder) {
      found = await inspectSaveFolder(files)
      if (!found.length)
        throw new AppError('error.folder-no-save')
    }
    else if (file.name.toLowerCase().endsWith('.json')) {
      backup.value = await previewBackup(file)
      if (!backup.value.profiles.length) {
        backup.value = undefined
        throw new AppError('error.backup-empty')
      }
      backupTargets.value = Object.fromEntries(backup.value.profiles.map((profile) => {
        const compatible = props.profiles.filter(target => isBackupTargetCompatible(profile, target))
        const target = compatible.find(target => target.id === profile.id)
          ?? (backup.value!.profiles.length === 1 ? compatible.find(target => target.id === props.activeId) : undefined)
        backupReplacements.value[profile.id] = target?.id ?? compatible[0]?.id ?? ''
        return [profile.id, target?.id ?? 'new']
      }))
    }
    else {
      const snapshot = await parseSave(file, file.name)
      singleSave.value = snapshot
      const mode = snapshot.game === 'totk' ? 'normal' : 'unknown'
      found = [{ id: file.name, root: '', game: snapshot.game, mode, candidates: [{ file, path: file.name, game: snapshot.game, mode, savedAt: file.lastModified }] }]
    }
    groups.value = found
    selected.value = Object.fromEntries(found.map(group => [group.id, group.candidates[0]!.path]))
    enabled.value = Object.fromEntries(found.map(group => [group.id, true]))
    targets.value = Object.fromEntries(found.map(group => [group.id, options(group).some(option => option.value === props.activeId) ? props.activeId : 'new']))
    modes.value = Object.fromEntries(found.map(group => [group.id, 'normal']))
  }
  catch (e) {
    error.value = AppError.from(e, 'error.save-read')
  }
  finally {
    busy.value = false
  }
}

async function save() {
  if (busy.value || previewing.value || (!backup.value && count.value === 0))
    return
  busy.value = true
  error.value = undefined
  try {
    if (backup.value) {
      const [first] = await restoreBackup(backup.value, backupTargets.value)
      clearSelection()
      if (first)
        emit('imported', first)
    }
    else {
      const imports = await Promise.all(groups.value.filter(group => enabled.value[group.id]).map(async (group) => {
        const candidate = group.candidates.find(item => item.path === selected.value[group.id])!
        const snapshot = singleSave.value ?? await parseSave(candidate.file, candidate.path)
        const pathBuffers = await Promise.all((candidate.pathFiles ?? []).map(file => file.arrayBuffer()))
        const heroPath = pathBuffers.length ? snapshot.game === 'botw' ? readBotwHeroPath(pathBuffers) : readTotkHeroPath(pathBuffers[0]!) : undefined
        const selectedTarget = targets.value[group.id] ?? 'new'
        if (selectedTarget !== 'new') {
          const target = props.profiles.find(profile => profile.id === selectedTarget)
          if (!target)
            throw new AppError('error.import-target-missing')
          const mode = group.mode === 'unknown' ? target.mode : group.mode
          const catalog = await loadCatalog(snapshot.game, mode)
          return { group, mode, snapshot, heroPath, catalog, targetId: selectedTarget, name: target.name }
        }
        const mode = group.mode === 'unknown' ? modes.value[group.id] === 'master' ? 'master' : 'normal' : group.mode
        return { group, mode, snapshot, heroPath, targetId: undefined, name: undefined }
      }))
      const id = await db.transaction('rw', [db.profiles, db.annotations], async () => {
        let last: SaveProfile | undefined
        for (const { group, mode, snapshot, heroPath, catalog, targetId, name } of imports) {
          const defaultName = [gameLabel(group), modeLabel({ ...group, mode })].join(' · ')
          last = await saveProfile(snapshot, name ?? defaultName, targetId, mode, catalog, heroPath)
        }
        return last?.id
      })
      clearSelection()
      if (id)
        emit('imported', id)
    }
  }
  catch (e) {
    error.value = AppError.from(e, 'error.save-failed')
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div
    ref="host"
    class="import-panel"
    :class="{ 'is-dragging': dragDepth > 0 }"
    :aria-busy="busy"
    @dragenter.prevent="dragEnter"
    @dragover.prevent="dragOver"
    @dragleave.prevent="dragLeave"
    @drop.prevent.stop="drop"
  >
    <input ref="fileInput" type="file" accept=".sav,.json,application/json" :disabled="busy" hidden tabindex="-1" aria-hidden="true" @change="choose">
    <input ref="folderInput" type="file" webkitdirectory multiple :disabled="busy" hidden tabindex="-1" aria-hidden="true" @change="choose">

    <form v-if="backup || groups.length" class="import-review-form" @submit.prevent="save">
      <div v-if="backup" ref="backupList" class="backup-profiles">
        <div aria-hidden="true" :style="{ height: `${backupVirtual.window.value.top}px` }" />
        <div v-for="{ profile, index } in visibleBackups" :key="profile.id" :data-virtual-index="index" :style="{ marginBottom: index < backup.profiles.length - 1 ? '20px' : 0 }" class="backup-import-profile">
          <p class="backup-summary">
            <strong>{{ profile.name }}</strong>
            <span>{{ t('import.backup-marks', { count: backup.annotations.filter(annotation => annotation.profileId === profile.id && annotation.status && !annotation.pointId.startsWith('custom:')).length }) }}</span>
          </p>
          <fieldset class="backup-choices" :aria-label="t('import.target')" :disabled="busy">
            <label v-if="backupReplacement(profile)" class="backup-choice" :class="{ 'is-selected': backupTargets[profile.id] !== 'new' }">
              <input v-model="backupTargets[profile.id]" type="radio" :name="`backup-target-${profile.id}`" :value="backupReplacements[profile.id]">
              <span>
                <strong>{{ t(backupReplacements[profile.id] === activeId ? 'import.backup-replace-current' : 'import.backup-replace-existing') }}</strong>
                <small>{{ t('import.backup-replace-description', { name: backupReplacement(profile)!.name }) }}</small>
              </span>
            </label>
            <label class="backup-choice" :class="{ 'is-selected': backupTargets[profile.id] === 'new' }">
              <input v-model="backupTargets[profile.id]" type="radio" :name="`backup-target-${profile.id}`" value="new">
              <span>
                <strong>{{ t('import.backup-copy') }}</strong>
                <small>{{ t('import.backup-copy-description') }}</small>
              </span>
            </label>
          </fieldset>
          <details v-if="backupOptions(profile).length > 1" class="backup-other-target">
            <summary>{{ t('import.backup-other-target') }}</summary>
            <SelectField :model-value="backupReplacements[profile.id]" :label="t('import.target')" :options="backupOptions(profile)" :disabled="busy" @update:model-value="changeBackupReplacement(profile.id, $event)" />
          </details>
        </div>
        <div aria-hidden="true" :style="{ height: `${backupVirtual.window.value.bottom}px` }" />
      </div>

      <div v-if="groups.length" ref="groupList">
        <div aria-hidden="true" :style="{ height: `${groupVirtual.window.value.top}px` }" />
        <div v-for="{ group, index } in visibleGroups" :key="group.id" :data-virtual-index="index" :style="{ marginBottom: index < groups.length - 1 ? '14px' : 0 }" class="folder-save-group">
          <label class="folder-save-heading">
            <CheckboxRoot v-if="source === 'folder'" :model-value="enabled[group.id]" class="checkbox" :disabled="busy" @update:model-value="enabled[group.id] = $event === true"><CheckboxIndicator>✓</CheckboxIndicator></CheckboxRoot>
            <strong>{{ gameLabel(group) }}<template v-if="group.mode !== 'unknown'"> · {{ modeLabel(group) }}</template></strong>
          </label>
          <span class="folder-save-path">{{ selected[group.id] }}</span>
          <small v-if="source === 'folder'">{{ new Date(group.candidates.find(item => item.path === selected[group.id])!.savedAt).toLocaleString(currentLocale, { hour12: false }) }}</small>
          <details v-if="group.candidates.length > 1">
            <summary>{{ t('import.select-other-save') }} · {{ group.candidates.length }}</summary>
            <SelectField v-model="selected[group.id]" :label="t('import.file')" :options="group.candidates.map(candidate => ({ value: candidate.path, label: candidate.path }))" :disabled="busy" />
          </details>
          <SelectField v-if="options(group).length > 1" v-model="targets[group.id]" :label="t('import.target')" :options="options(group)" :disabled="busy" />
          <SelectField v-if="group.game === 'botw' && group.mode === 'unknown' && targets[group.id] === 'new'" v-model="modes[group.id]" :label="t('game.mode')" :options="[{ value: 'normal', label: t('game.normal-mode') }, { value: 'master', label: t('game.master-mode') }]" :disabled="busy" />
          <div v-if="previews[group.id]" class="import-preview" aria-live="polite">
            <span>{{ t('import.newly-complete', { count: previews[group.id]!.completed }) }}</span>
            <span>{{ t('import.newly-incomplete', { count: previews[group.id]!.incomplete }) }}</span>
            <span>{{ t('import.replace-manual', { count: previews[group.id]!.replaced }) }}</span>
            <span v-if="previews[group.id]!.preserved">{{ t('import.keep-manual', { count: previews[group.id]!.preserved }) }}</span>
          </div>
        </div>

        <div aria-hidden="true" :style="{ height: `${groupVirtual.window.value.bottom}px` }" />
      </div>
      <p v-if="error" role="alert" class="error-message">
        {{ t(error.key, error.values) }}
      </p>

      <div class="dialog-actions">
        <button type="button" class="button secondary" :disabled="busy" @click="clearSelection">
          {{ t('common.cancel') }}
        </button>
        <button class="button primary" type="submit" :disabled="busy || previewing || (!backup && count === 0)">
          {{ busy || previewing ? t('common.processing') : backup ? backupAction : count === 1 && groups.some(group => enabled[group.id] && targets[group.id] !== 'new') ? t('import.update-progress') : source === 'folder' ? t('import.save-count', { count }) : t('import.save') }}
        </button>
      </div>
    </form>

    <template v-else>
      <div v-if="compact" class="import-mobile-stack">
        <p class="import-mobile-hint">
          {{ t(busy ? 'common.loading' : 'import.supported-files') }}
        </p>
        <div class="import-mobile-choices">
          <button type="button" class="import-mobile-choice" :disabled="busy" @click="chooseFile()">
            <span class="import-choice-icon" aria-hidden="true">
              <span class="i-lucide:file-up" />
            </span>
            <strong>{{ t('import.choose-file') }}</strong>
            <span class="i-lucide:chevron-right import-choice-arrow" aria-hidden="true" />
          </button>
          <button type="button" class="import-mobile-choice" :disabled="busy" @click="chooseFile('folder')">
            <span class="import-choice-icon" aria-hidden="true">
              <span class="i-lucide:folder-open" />
            </span>
            <strong>{{ t('import.choose-folder') }}</strong>
            <span class="i-lucide:chevron-right import-choice-arrow" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div v-else class="import-drop-zone" :class="{ 'is-dragging': dragDepth > 0 }">
        <span class="import-drop-icon" aria-hidden="true">
          <span :class="busy ? 'i-lucide:loader-circle import-spin' : 'i-lucide:upload'" />
        </span>
        <div class="import-drop-copy">
          <strong>{{ t(busy ? 'common.loading' : dragDepth > 0 ? 'import.drop-release' : 'import.drop-files') }}</strong>
          <span class="import-file-types">{{ t('import.supported-files') }}</span>
        </div>
        <div class="import-picker-actions">
          <button type="button" class="import-action" :disabled="busy" @click="chooseFile()">
            <span class="i-lucide:file-up" aria-hidden="true" />
            <span>{{ t('import.choose-file') }}</span>
          </button>
          <button type="button" class="import-action" :disabled="busy" @click="chooseFile('folder')">
            <span class="i-lucide:folder-open" aria-hidden="true" />
            <span>{{ t('import.choose-folder') }}</span>
          </button>
        </div>
      </div>
      <p v-if="error" role="alert" class="error-message">
        {{ t(error.key, error.values) }}
      </p>
    </template>
  </div>
</template>

<style scoped>
.import-panel {
  display: grid;
  gap: 14px;
}
.import-panel .error-message {
  margin: 0;
}
.import-review-form {
  display: grid;
  gap: 14px;
}
.import-drop-zone {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px 20px;
  border: 1px dashed #8f97a34d;
  border-radius: 8px;
  background: #171a1d78;
  transition:
    border-color 140ms ease,
    background-color 140ms ease;
}
.import-drop-zone.is-dragging {
  border-color: var(--gold);
  background: #d1bb8612;
}
.import-drop-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: 1px solid #8f97a32b;
  border-radius: 10px;
  background: #abb1ba10;
  color: var(--muted);
  transition:
    border-color 140ms ease,
    background-color 140ms ease,
    color 140ms ease;
}
.import-drop-icon > span {
  width: 19px;
  height: 19px;
}
.import-drop-zone.is-dragging .import-drop-icon {
  border-color: #d1bb8666;
  background: #d1bb8618;
  color: var(--gold);
}
.import-drop-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
  margin-right: auto;
}
.import-drop-copy strong {
  color: var(--ink);
  font-size: 14px;
  font-weight: 500;
}
.import-file-types {
  color: var(--muted);
  font-size: 12px;
}
.import-picker-actions {
  display: flex;
  flex: none;
  gap: 8px;
  transition: opacity 140ms ease;
}
.import-drop-zone.is-dragging .import-picker-actions {
  opacity: 0.4;
  pointer-events: none;
}
.import-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 36px;
  padding: 7px 12px;
  border: 1px solid #8f97a340;
  border-radius: var(--radius-control);
  background: #292d33;
  color: #dfe3e8;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  transition:
    border-color 140ms ease,
    background-color 140ms ease,
    color 140ms ease;
}
.import-action > [class*='i-'] {
  flex: none;
  width: 15px;
  height: 15px;
  color: #9da4ae;
  transition: color 140ms ease;
}
.import-action:hover:not(:disabled) {
  border-color: #d1bb8678;
  background: #31363d;
  color: #efe8cf;
}
.import-action:hover:not(:disabled) > [class*='i-'] {
  color: var(--gold);
}
.import-action:focus-visible,
.import-mobile-choice:focus-visible {
  outline: 2px solid var(--gold);
  outline-offset: 2px;
}
.import-action:disabled,
.import-mobile-choice:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.import-mobile-stack {
  display: grid;
  gap: 10px;
}
.import-mobile-hint {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
}
.import-mobile-choices {
  display: grid;
  gap: 10px;
}
.import-mobile-choice {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 54px;
  padding: 11px 14px;
  border: 1px solid #8f97a33d;
  border-radius: 8px;
  background: #1b1e23;
  color: var(--ink);
  text-align: left;
}
.import-choice-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid #8f97a32b;
  border-radius: 7px;
  background: #abb1ba10;
  color: #d5c18f;
}
.import-choice-icon > span {
  width: 16px;
  height: 16px;
}
.import-mobile-choice strong {
  flex: 1;
  font-size: 14px;
  font-weight: 500;
}
.import-choice-arrow {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--muted);
}
.backup-summary {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin: 0 0 12px;
  font-size: 14px;
}
.backup-summary strong {
  overflow-wrap: anywhere;
}
.backup-summary > span {
  color: var(--muted);
}
.backup-choices {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  border: 0;
}
.backup-choice {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: 8px;
  cursor: pointer;
}
.backup-choice.is-selected {
  border-color: var(--gold);
  background: color-mix(in srgb, var(--gold) 7%, transparent);
}
.backup-choice input {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  margin: 3px 0 0;
  accent-color: var(--gold);
}
.backup-choice > span {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.backup-choice strong {
  color: var(--ink);
  font-size: 14px;
}
.backup-choice small {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.5;
}
.backup-other-target {
  margin-top: 10px;
  color: var(--muted);
  font-size: 13px;
}
.backup-other-target summary {
  cursor: pointer;
}
.backup-other-target :deep(.filter-trigger) {
  width: 100%;
  margin-top: 10px;
}
.import-spin {
  animation: import-spin 1s linear infinite;
}
@keyframes import-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
