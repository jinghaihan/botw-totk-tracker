<script setup lang="ts">
import type { GameId, GameMode } from '@/domain/game'
import type { SaveProfile } from '@/storage/profiles'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { compactLayout } from '@/composables/compact-layout'
import { useMeasuredList } from '@/composables/measured-list'
import { useStorageProtection } from '@/composables/storage-protection'
import { useZeldaNotesSync } from '@/composables/zelda-notes-sync'
import { AppError } from '@/domain/errors'
import { currentLocale, setLocale, tr as t } from '@/modules/i18n'
import { downloadBackup } from '@/storage/backup'
import { createProfile, deleteProfile, renameProfile, setProfileMode, setProfileNotesAccount } from '@/storage/profiles'
import ImportPanel from './import-panel.vue'
import ProfileImport from './profile-import.vue'
import SelectField from './select-field.vue'
import StorageProtection from './storage-protection.vue'

const props = defineProps<{ profiles: SaveProfile[], activeId: string, game: GameId, mode: GameMode, finishImport: (id: string, activate?: boolean) => Promise<void> }>()
const emit = defineEmits<{ changed: [], created: [profileId: string], select: [profileId: string] }>()

const compact = useMediaQuery(compactLayout)
const extensionDownload = `${import.meta.env.BASE_URL}downloads/zelda-notes-extension.zip`
const unlinkedAccount = '__none__'

const notes = useZeldaNotesSync()
const protection = useStorageProtection()
const importPanel = ref<InstanceType<typeof ImportPanel>>()
const page = ref<HTMLElement>()
const profileList = ref<HTMLElement>()
const accountList = ref<HTMLElement>()
const profileVirtual = useMeasuredList(profileList, () => props.profiles, () => 110, { scrollElement: () => page.value })
const accountVirtual = useMeasuredList(accountList, () => notes.accounts.value, () => 58, { scrollElement: () => page.value })
const visibleProfiles = computed(() => profileVirtual.indices.value.map(index => ({ profile: props.profiles[index], index })))
const visibleAccounts = computed(() => accountVirtual.indices.value.map(index => ({ account: notes.accounts.value[index], index })))

const profileError = shallowRef<AppError>()
const profileBusy = ref(false)
const exportingAll = ref(false)
const creating = ref(false)
const createGame = ref<GameId>('botw')
const createMode = ref<GameMode>('normal')
const createName = ref('')
const editing = ref<string>()
const draft = ref('')
const deleting = ref<string>()

const profileImport = ref<InstanceType<typeof ProfileImport>>()
const dragTarget = ref<string>()
const updatedId = ref<string>()
const secondaryActions = computed(() => [
  { label: t('profile.rename'), icon: 'i-lucide:pencil', run: startEdit },
  { label: t('profile.export-one'), icon: 'i-lucide:download', run: (profile: SaveProfile) => exportOne(profile.id) },
  { label: t('common.delete'), icon: 'i-lucide:trash-2', danger: true, run: (profile: SaveProfile) => {
    deleting.value = deleting.value === profile.id ? undefined : profile.id
  } },
])

function dragOver(event: DragEvent, profile: SaveProfile) {
  if (event.dataTransfer?.types.includes('Files') && !profileBusy.value && editing.value !== profile.id) {
    event.dataTransfer.dropEffect = 'copy'
    dragTarget.value = profile.id
  }
}
function dragLeave(event: DragEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null))
    dragTarget.value = undefined
}
function dropSave(event: DragEvent, profile: SaveProfile) {
  dragTarget.value = undefined
  if (event.dataTransfer?.types.includes('Files') && !profileBusy.value && editing.value !== profile.id)
    profileImport.value?.drop(profile, event.dataTransfer)
}
function onUpdated(id: string) {
  // The updated profile moves to the top when the parent reloads the list.
  watch(() => props.profiles, (profiles) => {
    profileVirtual.scrollTo(profiles.findIndex(profile => profile.id === id))
  }, { once: true, flush: 'post' })
  updatedId.value = id
  deleting.value = undefined
  profileError.value = undefined
  void props.finishImport(id, false)
}

const localeOptions = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'ja-JP', label: '日本語' },
  { value: 'ko-KR', label: '한국어' },
  { value: 'en-US', label: 'English' },
]

function profileSubtitle(profile: SaveProfile) {
  const game = t(profile.game === 'botw' ? 'game.botw' : 'game.totk')
  if (profile.game !== 'botw' || profile.mode === 'unknown')
    return game
  return `${game} · ${t(profile.mode === 'master' ? 'game.master-mode' : 'game.normal-mode')}`
}

function accountOptions(profile: SaveProfile) {
  const list = [{ value: unlinkedAccount, label: t('notes.account-none') }]
  for (const account of notes.accounts.value)
    list.push({ value: account.id, label: account.nickname })
  if (profile.zeldaNotesAccountId && !notes.accounts.value.some(account => account.id === profile.zeldaNotesAccountId))
    list.push({ value: profile.zeldaNotesAccountId, label: t('notes.account-offline') })
  return list
}

function showAccountBinding(profile: SaveProfile) {
  return !compact.value && profile.game === 'botw' && (notes.accounts.value.length > 0 || Boolean(profile.zeldaNotesAccountId))
}

function formatSyncedAt(value?: string) {
  if (!value)
    return t('notes.never-synced')
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? t('notes.never-synced') : t('notes.last-synced', { time: date.toLocaleString(currentLocale.value, { hour12: false }) })
}

async function runProfileAction(work: () => Promise<void>) {
  if (profileBusy.value)
    return
  profileBusy.value = true
  profileError.value = undefined
  try {
    await work()
  }
  catch (e) {
    profileError.value = AppError.from(e, 'error.operation-failed')
  }
  finally {
    profileBusy.value = false
  }
}

function startCreate() {
  creating.value = true
  createGame.value = props.game
  createMode.value = props.game === 'botw' && props.mode === 'master' ? 'master' : 'normal'
  createName.value = ''
  editing.value = undefined
  deleting.value = undefined
  profileError.value = undefined
}

function create() {
  return runProfileAction(async () => {
    const mode = createGame.value === 'botw' ? createMode.value : 'normal'
    const defaultName = createGame.value === 'botw'
      ? `${t('game.botw')} · ${t(mode === 'master' ? 'game.master-mode' : 'game.normal-mode')}`
      : t('game.totk')
    const created = await createProfile(createGame.value, createName.value.trim() || defaultName, mode)
    creating.value = false
    emit('created', created.id)
  })
}

function startEdit(profile: SaveProfile) {
  editing.value = profile.id
  draft.value = profile.name
  deleting.value = undefined
  profileError.value = undefined
}

function saveRename(profile: SaveProfile) {
  return runProfileAction(async () => {
    await renameProfile(profile.id, draft.value)
    editing.value = undefined
    emit('changed')
  })
}

function changeMode(profile: SaveProfile, mode: string) {
  return runProfileAction(async () => {
    await setProfileMode(profile.id, mode === 'master' ? 'master' : 'normal')
    emit('changed')
  })
}

function changeAccount(profile: SaveProfile, accountId: string) {
  return runProfileAction(async () => {
    await setProfileNotesAccount(profile.id, accountId === unlinkedAccount ? undefined : accountId)
    emit('changed')
  })
}

function removeProfile(profile: SaveProfile) {
  return runProfileAction(async () => {
    await protection.checkpoint()
    await deleteProfile(profile.id)
    if (props.profiles.length === 1)
      protection.acknowledgeEmpty()
    deleting.value = undefined
    emit('changed')
  })
}

function exportOne(profileId: string) {
  return runProfileAction(() => downloadBackup(profileId))
}

async function exportAll() {
  if (exportingAll.value || !props.profiles.length)
    return
  exportingAll.value = true
  profileError.value = undefined
  try {
    await downloadBackup()
  }
  catch (e) {
    profileError.value = AppError.from(e, 'error.operation-failed')
  }
  finally {
    exportingAll.value = false
  }
}

function onWindowFocus() {
  if (!compact.value && notes.authenticating.value && !document.hidden)
    void notes.refreshStatus('silent')
}

useEventListener(window, 'focus', onWindowFocus)
useEventListener(document, 'visibilitychange', onWindowFocus)

onMounted(() => {
  if (!compact.value)
    void notes.refreshStatus('initial')
})
</script>

<template>
  <div ref="page" class="settings-page">
    <div class="settings-container">
      <header class="settings-heading">
        <h1>{{ t('settings.title') }}</h1>
        <label class="settings-header-language">
          <span class="i-lucide:languages" aria-hidden="true" />
          <SelectField class="settings-lang-select" :model-value="currentLocale" :label="t('mobile.language')" :options="localeOptions" @update:model-value="setLocale" />
        </label>
      </header>

      <section class="settings-section" aria-labelledby="settings-profiles-title">
        <div class="settings-section-head">
          <h2 id="settings-profiles-title">
            {{ t('settings.profiles-section') }}
          </h2>
          <button v-if="!creating" type="button" class="button secondary settings-head-action" :disabled="profileBusy" @click="startCreate">
            <span class="i-lucide:plus" aria-hidden="true" />
            <span>{{ t('profile.create') }}</span>
          </button>
        </div>

        <form v-if="creating" class="settings-card settings-create-form" @submit.prevent="create">
          <div class="settings-create-grid">
            <label class="settings-field">
              <span>{{ t('game.select') }}</span>
              <SelectField
                :model-value="createGame"
                :label="t('game.select')"
                :options="[{ value: 'botw', label: t('game.botw') }, { value: 'totk', label: t('game.totk') }]"
                :disabled="profileBusy"
                @update:model-value="createGame = $event === 'totk' ? 'totk' : 'botw'"
              />
            </label>
            <label v-if="createGame === 'botw'" class="settings-field">
              <span>{{ t('game.mode') }}</span>
              <SelectField
                :model-value="createMode"
                :label="t('game.mode')"
                :options="[{ value: 'normal', label: t('game.normal-mode') }, { value: 'master', label: t('game.master-mode') }]"
                :disabled="profileBusy"
                @update:model-value="createMode = $event === 'master' ? 'master' : 'normal'"
              />
            </label>
            <label class="settings-field settings-field-wide">
              <span>{{ t('profile.name') }}</span>
              <input v-model="createName" maxlength="80" :disabled="profileBusy" :placeholder="createGame === 'botw' ? `${t('game.botw')} · ${t(createMode === 'master' ? 'game.master-mode' : 'game.normal-mode')}` : t('game.totk')">
            </label>
          </div>
          <div class="settings-form-actions">
            <button type="button" class="button secondary" :disabled="profileBusy" @click="creating = false">
              {{ t('common.cancel') }}
            </button>
            <button type="submit" class="button primary" :disabled="profileBusy">
              {{ profileBusy ? t('common.processing') : t('profile.create') }}
            </button>
          </div>
        </form>

        <ProfileImport ref="profileImport" @updated="onUpdated" />
        <ul v-if="profiles.length" ref="profileList" class="settings-profile-list">
          <li role="presentation" aria-hidden="true" :style="{ height: `${profileVirtual.window.value.top}px` }" />
          <li
            v-for="{ profile, index } in visibleProfiles" :key="profile.id" :data-virtual-index="index"
            :style="{ marginBottom: index < profiles.length - 1 ? '10px' : 0 }"
            class="settings-card settings-profile-item"
            :class="{ 'is-active': profile.id === activeId, 'is-dragging': dragTarget === profile.id }"
            @dragover.prevent="dragOver($event, profile)"
            @dragleave="dragLeave"
            @drop.prevent.stop="dropSave($event, profile)"
          >
            <form v-if="editing === profile.id" class="settings-rename-form" @submit.prevent="saveRename(profile)">
              <input v-model="draft" maxlength="80" :disabled="profileBusy" :aria-label="t('profile.name')">
              <button type="submit" class="button primary" :disabled="profileBusy">
                {{ t('common.save') }}
              </button>
              <button type="button" class="button secondary" :disabled="profileBusy" @click="editing = undefined">
                {{ t('common.cancel') }}
              </button>
            </form>

            <template v-else>
              <div class="settings-profile-main">
                <button type="button" class="settings-profile-select" :aria-current="profile.id === activeId ? 'true' : undefined" :disabled="profileBusy" @click="emit('select', profile.id)">
                  <span :class="profile.id === activeId ? 'i-lucide:circle-check' : 'i-lucide:circle'" aria-hidden="true" />
                  <span class="settings-profile-copy">
                    <strong>{{ profile.name }}</strong>
                    <small>{{ profileSubtitle(profile) }}<template v-if="profile.zeldaNotesAccountId"> · {{ formatSyncedAt(profile.zeldaNotesSyncedAt) }}</template></small>
                  </span>
                </button>
                <div class="settings-profile-tools">
                  <SelectField
                    v-if="profile.game === 'botw'"
                    class="settings-compact-select"
                    :model-value="profile.mode === 'master' ? 'master' : 'normal'"
                    :label="t('game.mode')"
                    :options="[{ value: 'normal', label: t('game.normal-mode') }, { value: 'master', label: t('game.master-mode') }]"
                    :disabled="profileBusy"
                    @update:model-value="changeMode(profile, $event)"
                  />
                  <DropdownMenuRoot>
                    <DropdownMenuTrigger class="button secondary profile-import-trigger" :disabled="profileBusy" :aria-label="`${t('import.save')} · ${profile.name}`">
                      <span class="i-lucide:upload" aria-hidden="true" />
                      <span>{{ dragTarget === profile.id ? t('import.drop-release') : t(compact ? 'import.open-picker' : 'import.save') }}</span>
                      <span class="i-lucide:chevron-down" aria-hidden="true" />
                    </DropdownMenuTrigger>
                    <DropdownMenuPortal>
                      <DropdownMenuContent class="select-menu profile-menu" align="end" :side-offset="6" :collision-padding="10">
                        <DropdownMenuItem class="select-item" @select="profileImport?.pick(profile, 'file')">
                          <span class="i-lucide:file-up" aria-hidden="true" />{{ t('import.choose-file') }}
                        </DropdownMenuItem>
                        <DropdownMenuItem class="select-item" @select="profileImport?.pick(profile, 'folder')">
                          <span class="i-lucide:folder-open" aria-hidden="true" />{{ t('import.choose-folder') }}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenuPortal>
                  </DropdownMenuRoot>
                  <DropdownMenuRoot v-if="compact">
                    <DropdownMenuTrigger class="icon-button profile-more" :aria-label="t('mobile.more')" :disabled="profileBusy">
                      <span class="i-lucide:ellipsis" aria-hidden="true" />
                    </DropdownMenuTrigger>
                    <DropdownMenuPortal>
                      <DropdownMenuContent class="select-menu profile-menu" align="end" :side-offset="6" :collision-padding="10">
                        <DropdownMenuItem v-for="action in secondaryActions" :key="action.icon" class="select-item" :class="{ 'settings-danger-icon': action.danger }" @select="action.run(profile)">
                          <span :class="action.icon" aria-hidden="true" />{{ action.label }}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenuPortal>
                  </DropdownMenuRoot>
                  <template v-else>
                    <button v-for="action in secondaryActions" :key="action.icon" type="button" class="icon-button" :class="{ 'settings-danger-icon': action.danger }" :aria-label="action.label" :title="action.label" :disabled="profileBusy" @click="action.run(profile)">
                      <span :class="action.icon" aria-hidden="true" />
                    </button>
                  </template>
                </div>
              </div>

              <div v-if="updatedId === profile.id" class="profile-updated" role="status">
                <span class="i-lucide:circle-check" aria-hidden="true" />
                <span>{{ t('import.updated') }}</span>
                <button v-if="profile.id !== activeId" type="button" @click="emit('select', profile.id)">
                  {{ t('import.activate') }}
                </button>
                <button type="button" class="icon-button" :aria-label="t('import.close')" @click="updatedId = undefined">
                  <span class="i-lucide:x" aria-hidden="true" />
                </button>
              </div>

              <div v-if="showAccountBinding(profile)" class="settings-profile-binding">
                <span class="settings-binding-label">
                  <span class="i-lucide:link" aria-hidden="true" />
                  <span>{{ t('notes.account-label') }}</span>
                </span>
                <SelectField
                  class="settings-binding-select"
                  :model-value="profile.zeldaNotesAccountId ?? unlinkedAccount"
                  :label="t('notes.account-label')"
                  :options="accountOptions(profile)"
                  :disabled="profileBusy"
                  @update:model-value="changeAccount(profile, $event)"
                />
              </div>

              <div v-if="deleting === profile.id" class="settings-delete-confirm">
                <span>{{ t('profile.confirm-delete', { name: profile.name }) }}</span>
                <div>
                  <button type="button" class="button secondary" :disabled="profileBusy" @click="deleting = undefined">
                    {{ t('common.cancel') }}
                  </button>
                  <button type="button" class="button danger" :disabled="profileBusy" @click="removeProfile(profile)">
                    {{ t('common.delete') }}
                  </button>
                </div>
              </div>
            </template>
          </li>
          <li role="presentation" aria-hidden="true" :style="{ height: `${profileVirtual.window.value.bottom}px` }" />
        </ul>

        <div v-else-if="!creating" class="settings-card settings-empty">
          <p>{{ t('profile.empty') }}</p>
        </div>

        <p v-if="profileError" role="alert" class="error-message">
          {{ t(profileError.key, profileError.values) }}
        </p>
      </section>

      <section v-if="!compact" id="settings-notes" class="settings-section" aria-labelledby="settings-notes-title">
        <div class="settings-section-head">
          <div class="settings-section-title-group">
            <h2 id="settings-notes-title">
              {{ t('settings.notes-section') }}
            </h2>
            <span class="settings-badge">{{ t('game.botw') }}</span>
          </div>
          <button v-if="notes.phase.value === 'connected' && !notes.authenticating.value" type="button" class="button secondary settings-head-action" :disabled="notes.busy.value" @click="notes.addAccount()">
            <span class="i-lucide:external-link" aria-hidden="true" />
            <span>{{ notes.accounts.value.length ? t('notes.add-account') : t('notes.login') }}</span>
          </button>
        </div>

        <div class="settings-card settings-notes-card" :aria-busy="notes.busy.value || notes.checking.value">
          <div v-if="notes.phase.value === 'checking'" class="settings-notes-inline" role="status">
            <span class="i-lucide:loader-circle settings-spin" aria-hidden="true" />
            <span>{{ t('notes.checking') }}</span>
          </div>

          <template v-else-if="notes.phase.value === 'missing'">
            <div class="settings-notes-setup">
              <div class="settings-notes-setup-head">
                <span class="settings-icon-badge" aria-hidden="true">
                  <span class="i-lucide:puzzle" />
                </span>
                <div>
                  <strong>{{ t('notes.extension-missing-title') }}</strong>
                  <p>{{ t('notes.extension-missing-description') }}</p>
                </div>
              </div>
              <ol class="settings-steps">
                <li>
                  <span class="settings-step-num" aria-hidden="true">1</span>
                  <span>{{ t('notes.step-download') }}</span>
                </li>
                <li>
                  <span class="settings-step-num" aria-hidden="true">2</span>
                  <span>{{ t('notes.step-load') }}</span>
                </li>
              </ol>
              <div class="settings-form-actions">
                <button type="button" class="button secondary" :disabled="notes.checking.value" @click="notes.refreshStatus()">
                  <span class="i-lucide:refresh-cw" aria-hidden="true" />
                  <span>{{ notes.checking.value ? t('notes.checking') : t('notes.recheck') }}</span>
                </button>
                <a class="button primary" :href="extensionDownload" download="zelda-notes-extension.zip">
                  <span class="i-lucide:download" aria-hidden="true" />
                  <span>{{ t('notes.download-extension') }}</span>
                </a>
              </div>
            </div>
          </template>

          <template v-else-if="notes.phase.value === 'unconfigured'">
            <div class="settings-notes-setup">
              <div class="settings-notes-setup-head">
                <span class="settings-icon-badge is-warn" aria-hidden="true">
                  <span class="i-lucide:circle-alert" />
                </span>
                <div>
                  <strong>{{ t('notes.unconfigured-title') }}</strong>
                  <p>{{ t('notes.unconfigured-description') }}</p>
                </div>
              </div>
              <div class="settings-form-actions">
                <button type="button" class="button secondary" :disabled="notes.checking.value" @click="notes.refreshStatus()">
                  <span class="i-lucide:refresh-cw" aria-hidden="true" />
                  <span>{{ notes.checking.value ? t('notes.checking') : t('notes.recheck') }}</span>
                </button>
              </div>
            </div>
          </template>

          <template v-else>
            <div v-if="notes.authenticating.value" class="settings-auth-banner" role="status">
              <span class="settings-auth-banner-copy">
                <span class="i-lucide:loader-circle settings-spin" aria-hidden="true" />
                <span>{{ t('notes.authenticating') }}</span>
              </span>
              <button type="button" class="button secondary settings-head-action" :disabled="notes.checking.value" @click="notes.refreshStatus()">
                <span class="i-lucide:refresh-cw" aria-hidden="true" />
                <span>{{ t('notes.refresh-status') }}</span>
              </button>
            </div>

            <ul v-if="notes.accounts.value.length" ref="accountList" class="settings-account-list">
              <li role="presentation" aria-hidden="true" :style="{ height: `${accountVirtual.window.value.top}px` }" />
              <li v-for="{ account, index } in visibleAccounts" :key="account.id" :data-virtual-index="index" :style="{ marginBottom: index < notes.accounts.value.length - 1 ? '8px' : 0 }" class="settings-account-row">
                <span class="settings-account-info">
                  <span class="settings-status-dot" aria-hidden="true" />
                  <strong>{{ account.nickname }}</strong>
                </span>
                <button type="button" class="settings-ghost-action" :disabled="notes.busy.value" @click="notes.removeAccount(account.id)">
                  {{ t('notes.remove-account') }}
                </button>
              </li>
              <li role="presentation" aria-hidden="true" :style="{ height: `${accountVirtual.window.value.bottom}px` }" />
            </ul>
            <p v-else-if="!notes.authenticating.value" class="settings-muted-row">
              {{ t('notes.no-accounts') }}
            </p>

            <p class="settings-footnote">
              {{ t('notes.helper-note') }}
              <a href="https://github.com/samuelthomas2774/nxapi-znca-api" target="_blank" rel="noopener noreferrer">nxapi-znca-api</a>
            </p>
          </template>
        </div>

        <p v-if="notes.errorCode.value" role="alert" class="error-message">
          {{ t(`notes.error-${notes.errorCode.value}`) }}
        </p>
      </section>

      <section id="settings-import" class="settings-section" aria-labelledby="settings-import-title">
        <div class="settings-section-head">
          <h2 id="settings-import-title">
            {{ t('settings.import-section') }}
          </h2>
        </div>

        <StorageProtection :has-profiles="!!profiles.length" @preview="importPanel?.preview($event)" />
        <ImportPanel ref="importPanel" :profiles="profiles" :active-id="activeId" :finish-import="finishImport" />

        <div class="settings-card settings-row-card">
          <div>
            <strong>{{ t('settings.export-all') }}</strong>
            <p>{{ t('settings.export-description') }}</p>
          </div>
          <button type="button" class="button secondary" :disabled="exportingAll || !profiles.length" @click="exportAll">
            <span class="i-lucide:save" aria-hidden="true" />
            <span>{{ t('profile.export') }}</span>
          </button>
        </div>
      </section>

      <section class="settings-section" aria-labelledby="settings-about-title">
        <div class="settings-section-head">
          <h2 id="settings-about-title">
            {{ t('settings.about-section') }}
          </h2>
        </div>

        <div class="settings-card settings-general-card">
          <div class="settings-row">
            <span>GitHub</span>
            <a class="settings-link" href="https://github.com/jinghaihan/botw-totk-tracker" target="_blank" rel="noopener noreferrer">
              <span>jinghaihan/botw-totk-tracker</span>
              <span class="i-lucide:external-link" aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.settings-page {
  height: 100%;
  overflow-y: auto;
  overflow-anchor: none;
  padding: 40px 28px 72px;
  background: #1c1e22;
}
.settings-container {
  display: grid;
  gap: 32px;
  max-width: 740px;
  margin: 0 auto;
}
.settings-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.settings-heading h1 {
  margin: 0;
  color: var(--ink);
  font-size: 26px;
  font-weight: 600;
  letter-spacing: -0.02em;
}
.settings-header-language {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
}
.settings-header-language > [class*='i-'] {
  flex: none;
  width: 16px;
  height: 16px;
}
.settings-section {
  display: grid;
  gap: 12px;
}
.settings-section .error-message {
  margin: 0;
}
.settings-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.settings-section-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
}
.settings-section-head h2 {
  margin: 0;
  color: #dcded7;
  font-size: 15px;
  font-weight: 600;
}
.settings-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border: 1px solid #8f97a338;
  border-radius: 999px;
  background: #23262b;
  color: var(--muted);
  font-size: 11px;
  font-weight: 500;
}
.settings-head-action {
  min-height: 32px;
  padding: 5px 11px;
  font-size: 13px;
}
.settings-card {
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #22252a;
}
.settings-create-form {
  display: grid;
  gap: 14px;
}
.settings-create-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.settings-field {
  display: grid;
  gap: 6px;
  color: var(--muted);
  font-size: 12px;
}
.settings-field-wide {
  grid-column: 1 / -1;
}
.settings-field :deep(.filter-trigger),
.settings-field input {
  width: 100%;
}
.settings-field input,
.settings-rename-form input {
  height: var(--control-height);
  padding: 0 10px;
  border: 1px solid #7983923f;
  border-radius: var(--radius-control);
  background: #171a1dd9;
  color: var(--ink);
  font-size: 14px;
}
.settings-form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.settings-form-actions > .button {
  text-decoration: none;
}
.settings-profile-list {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.settings-profile-item {
  display: grid;
  gap: 12px;
  padding: 12px 14px;
}
.settings-profile-item.is-active {
  border-color: #d1bb8666;
}
.settings-profile-item.is-dragging {
  border: 1px dashed var(--gold);
  background: #d1bb861a;
}
.settings-profile-item.is-dragging .settings-profile-copy strong,
.profile-import-trigger[data-state='open'] {
  color: var(--gold);
}
.settings-profile-tools .profile-import-trigger {
  min-height: 30px;
  height: 30px;
  padding: 0 9px;
  gap: 6px;
  margin-left: 4px;
  font-size: 12px;
}
.profile-import-trigger[data-state='open'] {
  background: #d1bb8614;
  border-color: #d1bb8670;
}
.profile-menu {
  min-width: 154px;
}
.profile-menu .select-item {
  justify-content: flex-start;
  gap: 10px;
  padding: 8px 12px;
}
.profile-menu .select-item > span {
  font-size: 15px;
}
.profile-updated {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  color: var(--complete);
  font-size: 13px;
  border-top: 1px solid var(--line);
  padding-top: 8px;
}
.profile-updated button:not(.icon-button) {
  color: var(--gold);
  background: none;
  padding: 6px;
}
.profile-updated .icon-button {
  margin-left: auto;
}
.settings-profile-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.settings-profile-select {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
  padding: 0;
  background: transparent;
  color: var(--ink);
  text-align: left;
}
.settings-profile-select > span:first-child {
  flex: none;
  width: 17px;
  height: 17px;
  color: var(--muted);
}
.settings-profile-select[aria-current='true'] > span:first-child {
  color: var(--gold);
}
.settings-profile-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.settings-profile-copy strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 500;
}
.settings-profile-copy small {
  color: var(--muted);
  font-size: 12px;
}
.settings-profile-tools {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}
:deep(.settings-compact-select) {
  min-height: 30px;
  padding: 4px 8px;
  font-size: 12px;
}
.settings-danger-icon:hover:not(:disabled) {
  color: #d7a58f;
}
.settings-profile-binding {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 10px;
  border-top: 1px solid #8f97a324;
}
.settings-binding-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 12px;
}
.settings-binding-label > [class*='i-'] {
  width: 14px;
  height: 14px;
}
:deep(.settings-binding-select) {
  min-width: 168px;
  min-height: 30px;
  padding: 4px 10px;
  font-size: 12px;
}
.settings-rename-form {
  display: flex;
  align-items: center;
  gap: 8px;
}
.settings-rename-form input {
  flex: 1;
  min-width: 0;
}
.settings-delete-confirm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid #8f97a324;
  color: #d6ac88;
  font-size: 13px;
}
.settings-delete-confirm > div {
  display: flex;
  gap: 8px;
}
.settings-empty p,
.settings-muted-row {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
}
.settings-notes-card {
  display: grid;
  gap: 12px;
}
.settings-notes-inline {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 13px;
}
.settings-notes-setup {
  display: grid;
  gap: 14px;
}
.settings-notes-setup-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.settings-notes-setup-head strong {
  display: block;
  color: var(--ink);
  font-size: 14px;
  font-weight: 500;
}
.settings-notes-setup-head p {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
}
.settings-icon-badge {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 1px solid #8f97a32e;
  border-radius: 8px;
  background: #abb1ba10;
  color: var(--muted);
}
.settings-icon-badge > span {
  width: 17px;
  height: 17px;
}
.settings-icon-badge.is-warn {
  border-color: #bc8e694a;
  background: #69463628;
  color: #d6ac88;
}
.settings-steps {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 12px 0 0;
  border-top: 1px solid #8f97a324;
  list-style: none;
}
.settings-steps li {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  color: #c8cdd4;
  font-size: 12px;
  line-height: 1.6;
}
.settings-step-num {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-top: 1px;
  border: 1px solid #8f97a340;
  border-radius: 999px;
  background: #171a1d;
  color: var(--muted);
  font-size: 11px;
}
.settings-auth-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid #d1bb8645;
  border-radius: 6px;
  background: #d1bb8610;
}
.settings-auth-banner-copy {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: #e6dbb8;
  font-size: 13px;
}
.settings-account-list {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.settings-account-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid #8f97a329;
  border-radius: 6px;
  background: #171a1d78;
}
.settings-account-info {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.settings-account-info strong {
  color: var(--ink);
  font-weight: 500;
}
.settings-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #84b896;
  box-shadow: 0 0 0 3px #84b89624;
}
.settings-ghost-action {
  padding: 4px 8px;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}
.settings-ghost-action:hover:not(:disabled) {
  background: #abb1ba14;
  color: #d7a58f;
}
.settings-footnote {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
}
.settings-footnote a {
  color: #c7cfd9;
  text-decoration: underline;
  text-decoration-color: #8f97a366;
  text-underline-offset: 3px;
  transition:
    color 120ms ease,
    text-decoration-color 120ms ease;
}
.settings-footnote a:hover {
  color: var(--gold);
  text-decoration-color: var(--gold);
}
.settings-row-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.settings-row-card strong {
  display: block;
  color: var(--ink);
  font-size: 14px;
  font-weight: 500;
}
.settings-row-card p {
  margin: 3px 0 0;
  color: var(--muted);
  font-size: 12px;
}
.settings-general-card {
  display: grid;
  padding: 4px 16px;
}
.settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 52px;
  color: var(--ink);
  font-size: 14px;
}
.settings-row + .settings-row {
  border-top: 1px solid #8f97a324;
}
:deep(.settings-lang-select) {
  min-width: 148px;
}
.settings-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 13px;
  text-decoration: none;
}
.settings-link:hover {
  color: var(--gold);
}
.settings-link > [class*='i-'] {
  width: 14px;
  height: 14px;
}
.settings-spin {
  animation: settings-spin 1s linear infinite;
}
@keyframes settings-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (min-width: 761px) and ((min-height: 500px) or (pointer: fine)) {
  .settings-profile-tools .profile-import-trigger {
    margin-right: 8px;
  }
}
@media (max-width: 760px), (pointer: coarse) and (max-height: 499px) {
  .settings-page {
    padding: calc(76px + env(safe-area-inset-top)) 16px calc(24px + env(safe-area-inset-bottom));
  }
  .settings-create-grid {
    grid-template-columns: 1fr;
  }
  .settings-profile-main {
    flex-wrap: wrap;
  }
  .settings-profile-tools :deep(.settings-compact-select),
  .settings-profile-tools .profile-import-trigger,
  .settings-profile-tools .profile-more {
    min-height: 44px;
  }
  .settings-profile-tools .profile-more {
    min-width: 44px;
  }
  .settings-profile-tools :deep(.settings-compact-select) {
    flex: 1;
    min-width: 0;
    gap: 5px;
  }
  .settings-profile-tools {
    min-width: 0;
    width: 100%;
    justify-content: flex-end;
  }
}
@media (max-width: 380px) {
  .settings-profile-tools .profile-import-trigger > span:first-child {
    display: none;
  }
}
@media (max-width: 340px) {
  .settings-profile-tools .profile-import-trigger > span:first-child {
    display: inline-block;
  }
  .settings-profile-tools .profile-import-trigger > span:nth-child(2) {
    display: none;
  }
}
</style>
