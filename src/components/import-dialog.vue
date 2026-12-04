<script setup lang="ts">
import type { GameSnapshot } from '@/domain/game'
import type { FolderSaveGroup } from '@/games/import-folder'
import type { SaveProfile } from '@/storage/profiles'
import { CheckboxIndicator, CheckboxRoot, DialogClose, DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { AppError } from '@/domain/errors'
import { planProgressImport } from '@/domain/import-progress'
import { loadCatalog } from '@/games/catalog'
import { readBotwHeroPath, readTotkHeroPath } from '@/games/hero-path'
import { inspectSaveFolder } from '@/games/import-folder'
import { readSave } from '@/games/read-save'
import { currentLocale, tr as t } from '@/modules/i18n'
import { backupSchema, isBackupTargetCompatible, restoreBackup } from '@/storage/backup'
import { db, listAnnotations, saveProfile } from '@/storage/profiles'
import AtlasSelect from './atlas-select.vue'

type ImportSource = 'file' | 'folder'
const props = defineProps<{ profiles: SaveProfile[], activeId: string }>()
const emit = defineEmits<{ selected: [], imported: [profileId: string] }>()
const open = defineModel<boolean>('open', { required: true })
const fileInput = ref<HTMLInputElement>()
const folderInput = ref<HTMLInputElement>()
const source = ref<ImportSource>('file')
const filename = ref('')
const backup = shallowRef<ReturnType<typeof backupSchema.parse>>()
const backupTargets = ref<Record<string, string>>({})
const backupReplacements = ref<Record<string, string>>({})
const singleSave = shallowRef<GameSnapshot>()
const groups = shallowRef<FolderSaveGroup[]>([])
const selected = ref<Record<string, string>>({})
const targets = ref<Record<string, string>>({})
const modes = ref<Record<string, string>>({})
const previews = shallowRef<Record<string, ReturnType<typeof planProgressImport>>>({})
const previewing = ref(false)
let parsedFiles = new WeakMap<File, Promise<GameSnapshot>>()
const enabled = ref<Record<string, boolean>>({})
const error = shallowRef<AppError>()
const busy = ref(false)
const count = computed(() => groups.value.filter(group => enabled.value[group.id]).length)
const gameLabel = (group: FolderSaveGroup) => group.game === 'botw' ? t('game.botw') : t('game.totk')
const modeLabel = (group: FolderSaveGroup) => group.mode === 'master' ? t('game.master-mode') : t('game.normal-mode')
const title = computed(() => backup.value ? t('import.backup-import') : source.value === 'folder' ? t('import.folder') : t('import.save'))
const backupAction = computed(() => {
  const targets = backup.value?.profiles.map(profile => backupTargets.value[profile.id]) ?? []
  return targets.every(target => target === 'new') ? t('import.backup-copy-action') : targets.every(target => target !== 'new') ? t('import.backup-replace-action') : t('import.backup-import')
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
defineExpose({ chooseFile })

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
  const file = files[0]
  if (!file || busy.value)
    return
  const fromFolder = input === folderInput.value
  busy.value = true
  emit('selected')
  error.value = undefined
  filename.value = fromFolder ? '' : file.name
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
    open.value = true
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
      if (id)
        emit('imported', id)
    }
    open.value = false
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
  <input ref="fileInput" type="file" accept=".sav,.json,application/json" hidden tabindex="-1" aria-hidden="true" @change="choose">
  <input ref="folderInput" type="file" webkitdirectory multiple hidden tabindex="-1" aria-hidden="true" @change="choose">
  <span v-if="busy && !open" class="import-reading" role="status">{{ t('common.loading') }}</span>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="dialog-overlay" />
      <DialogContent class="dialog-content folder-import" :aria-describedby="undefined" @interact-outside="busy && $event.preventDefault()" @escape-key-down="busy && $event.preventDefault()">
        <DialogTitle>{{ title }}</DialogTitle>
        <form v-if="backup || groups.length" @submit.prevent="save">
          <div v-if="backup" class="backup-profiles">
            <div v-for="profile in backup.profiles" :key="profile.id" class="backup-import-profile">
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
                <AtlasSelect :model-value="backupReplacements[profile.id]" :label="t('import.target')" :options="backupOptions(profile)" :disabled="busy" @update:model-value="changeBackupReplacement(profile.id, $event)" />
              </details>
            </div>
          </div>
          <div v-for="group in groups" :key="group.id" class="folder-save-group">
            <label class="folder-save-heading">
              <CheckboxRoot v-if="source === 'folder'" :model-value="enabled[group.id]" class="checkbox" :disabled="busy" @update:model-value="enabled[group.id] = $event === true"><CheckboxIndicator>✓</CheckboxIndicator></CheckboxRoot>
              <strong>{{ gameLabel(group) }}<template v-if="group.mode !== 'unknown'"> · {{ modeLabel(group) }}</template></strong>
            </label>
            <span class="folder-save-path">{{ selected[group.id] }}</span>
            <small v-if="source === 'folder'">{{ new Date(group.candidates.find(item => item.path === selected[group.id])!.savedAt).toLocaleString(currentLocale, { hour12: false }) }}</small>
            <details v-if="group.candidates.length > 1">
              <summary>{{ t('import.select-other-save') }} · {{ group.candidates.length }}</summary>
              <AtlasSelect v-model="selected[group.id]" :label="t('import.file')" :options="group.candidates.map(candidate => ({ value: candidate.path, label: candidate.path }))" :disabled="busy" />
            </details>
            <AtlasSelect v-if="options(group).length > 1" v-model="targets[group.id]" :label="t('import.target')" :options="options(group)" :disabled="busy" />
            <AtlasSelect v-if="group.game === 'botw' && group.mode === 'unknown' && targets[group.id] === 'new'" v-model="modes[group.id]" :label="t('game.mode')" :options="[{ value: 'normal', label: t('game.normal-mode') }, { value: 'master', label: t('game.master-mode') }]" :disabled="busy" />
            <div v-if="previews[group.id]" class="import-preview" aria-live="polite">
              <span>{{ t('import.newly-complete', { count: previews[group.id]!.completed }) }}</span>
              <span>{{ t('import.newly-incomplete', { count: previews[group.id]!.incomplete }) }}</span>
              <span>{{ t('import.replace-manual', { count: previews[group.id]!.replaced }) }}</span>
              <span v-if="previews[group.id]!.preserved">{{ t('import.keep-manual', { count: previews[group.id]!.preserved }) }}</span>
            </div>
          </div>
          <p v-if="error" role="alert" class="error-message">
            {{ t(error.key, error.values) }}
          </p>
          <div class="dialog-actions">
            <button type="button" class="button secondary" :disabled="busy" @click="backup ? open = false : chooseFile(source)">
              {{ t(backup ? 'common.cancel' : source === 'folder' ? 'import.reselect-folder' : 'import.reselect-file') }}
            </button>
            <button class="button primary" type="submit" :disabled="busy || previewing || (!backup && count === 0)">
              {{ busy || previewing ? t('common.processing') : backup ? backupAction : count === 1 && groups.some(group => enabled[group.id] && targets[group.id] !== 'new') ? t('import.update-progress') : source === 'folder' ? t('import.save-count', { count }) : t('import.save') }}
            </button>
          </div>
        </form>
        <template v-else>
          <p v-if="filename">
            {{ filename }}
          </p>
          <p v-if="error" role="alert" class="error-message">
            {{ t(error.key, error.values) }}
          </p>
          <button class="button primary" :disabled="busy" @click="chooseFile(source)">
            {{ t(source === 'folder' ? 'import.reselect-folder' : 'import.reselect-file') }}
          </button>
        </template>
        <DialogClose class="dialog-close icon-button" :disabled="busy" :aria-label="t('import.close')">
          <span class="i-lucide:x" aria-hidden="true" />
        </DialogClose>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.backup-import-profile + .backup-import-profile {
  margin-top: 24px;
}
.backup-summary {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin: 0 0 14px;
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
.backup-choice:focus-within {
  outline: 2px solid var(--gold);
  outline-offset: 2px;
}
.backup-choice input {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  min-height: 0;
  margin: 3px 0 0;
  padding: 0;
  accent-color: var(--gold);
}
.backup-choice > span {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.backup-choice strong {
  color: var(--ink);
  font-size: 15px;
}
.backup-choice small {
  color: var(--muted);
  font-size: 14px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.backup-other-target {
  margin-top: 12px;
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
</style>
