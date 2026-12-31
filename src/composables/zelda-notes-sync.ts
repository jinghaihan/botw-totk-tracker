import type { InjectionKey } from 'vue'
import type { GameId } from '@/domain/game'
import type { NotesAccount, NotesErrorCode, NotesStatus } from '@/domain/zelda-notes-protocol'
import type { ZeldaNotesConflict, ZeldaNotesSyncDecision } from '@/domain/zelda-notes-sync'
import type { ZeldaNotesSyncInput } from '@/storage/zelda-notes'
import { computed, inject, ref, shallowRef } from 'vue'
import { NotesConnectionError } from '@/domain/zelda-notes-protocol'
import { loadCatalog } from '@/games/catalog'
import { loadZeldaNotesMapping } from '@/games/zelda-notes'
import { db } from '@/storage/profiles'
import { applyZeldaNotesProgress } from '@/storage/zelda-notes'

export type ZeldaNotesAccount = NotesAccount

export type ZeldaNotesConnectionPhase = 'checking' | 'missing' | 'unconfigured' | 'connected'

function resolveErrorCode(error: unknown): NotesErrorCode {
  return error instanceof NotesConnectionError ? error.code : 'invalid-response'
}

/** Shared account state and explicit, profile-scoped progress synchronization. */
export function createZeldaNotesSync(options: { onSynced?: (profileId: string) => void | Promise<unknown>, beforeSync?: () => Promise<void> } = {}) {
  const checking = ref(false)
  let statusRevision = 0
  const busy = ref(false)
  const initialized = ref(false)
  const available = ref(false)
  const configured = ref(false)
  const supportsTotk = ref(false)
  const authenticating = ref(false)
  const accounts = shallowRef<ZeldaNotesAccount[]>([])
  const errorCode = shallowRef<NotesErrorCode>()
  const syncedProfileId = ref<string>()
  const pendingSync = shallowRef<{ game: GameId, profileId: string, profileName: string, conflicts: ZeldaNotesConflict[] }>()
  let pendingInput: ZeldaNotesSyncInput | undefined

  const phase = computed<ZeldaNotesConnectionPhase>(() => {
    if (checking.value && !initialized.value)
      return 'checking'
    if (!available.value)
      return 'missing'
    if (!configured.value)
      return 'unconfigured'
    return 'connected'
  })

  function applyStatus(next: NotesStatus) {
    initialized.value = true
    available.value = true
    configured.value = next.configured
    supportsTotk.value = next.supportsTotk === true
    authenticating.value = next.authenticating
    accounts.value = next.accounts
    errorCode.value = next.error
  }

  async function refreshStatus(mode: 'initial' | 'silent' | 'manual' = 'manual') {
    if (busy.value)
      return
    const revision = ++statusRevision
    if (mode !== 'silent') {
      checking.value = true
      errorCode.value = undefined
    }
    try {
      const bridge = window.zeldaNotes
      if (!bridge)
        throw new NotesConnectionError('extension-unavailable')
      const next = await bridge.status()
      if (revision === statusRevision)
        applyStatus(next)
    }
    catch (error) {
      if (revision !== statusRevision)
        return
      initialized.value = true
      const code = resolveErrorCode(error)
      if (code === 'extension-unavailable') {
        available.value = false
        configured.value = false
        supportsTotk.value = false
        authenticating.value = false
        accounts.value = []
        errorCode.value = mode === 'manual' ? code : undefined
      }
      else {
        errorCode.value = code
      }
    }
    finally {
      if (revision === statusRevision)
        checking.value = false
    }
  }

  async function addAccount() {
    if (busy.value || pendingSync.value)
      return
    busy.value = true
    errorCode.value = undefined
    syncedProfileId.value = undefined
    try {
      const next = await window.zeldaNotes.login({ allowAuthenticationHelper: true })
      applyStatus(next)
    }
    catch (error) {
      const code = resolveErrorCode(error)
      if (code === 'extension-unavailable') {
        available.value = false
        accounts.value = []
      }
      errorCode.value = code
    }
    finally {
      busy.value = false
    }
  }

  async function removeAccount(accountId: string) {
    if (busy.value || pendingSync.value)
      return
    busy.value = true
    errorCode.value = undefined
    syncedProfileId.value = undefined
    try {
      const next = await window.zeldaNotes.logout({ accountId })
      applyStatus(next)
    }
    catch (error) {
      errorCode.value = resolveErrorCode(error)
    }
    finally {
      busy.value = false
    }
  }

  async function syncProfile(profileId: string, accountId: string): Promise<boolean> {
    if (busy.value || pendingSync.value)
      return false
    busy.value = true
    errorCode.value = undefined
    syncedProfileId.value = undefined
    try {
      const profile = await db.profiles.get(profileId)
      if (!profile || profile.zeldaNotesAccountId !== accountId)
        throw new NotesConnectionError('invalid-progress')
      if (profile.game === 'totk' && !supportsTotk.value)
        throw new NotesConnectionError('extension-outdated')
      const [snapshot, mapping, catalog] = await Promise.all([
        window.zeldaNotes.readProgress(profile.game === 'totk' ? { accountId, game: 'totk' } : { accountId }),
        loadZeldaNotesMapping(profile.game),
        loadCatalog(profile.game, profile.mode),
      ])
      return await commitSync({ profileId, accountId, mode: profile.mode, snapshot, mapping, catalog })
    }
    catch (error) {
      errorCode.value = resolveErrorCode(error)
      return false
    }
    finally {
      busy.value = false
    }
  }

  async function commitSync(input: ZeldaNotesSyncInput, decision?: ZeldaNotesSyncDecision) {
    await options.beforeSync?.()
    const result = await applyZeldaNotesProgress(input, decision)
    if (result.state === 'conflicts') {
      pendingInput = input
      pendingSync.value = { game: input.snapshot.game, profileId: input.profileId, profileName: result.profileName, conflicts: result.conflicts }
      return false
    }
    pendingInput = undefined
    pendingSync.value = undefined
    await options.onSynced?.(input.profileId)
    syncedProfileId.value = input.profileId
    return true
  }

  async function confirmSync(adoptOfficial: string[]) {
    if (busy.value || !pendingSync.value || !pendingInput)
      return false
    busy.value = true
    errorCode.value = undefined
    try {
      const reviewed = pendingSync.value.conflicts
      const allowed = new Set(reviewed.map(row => row.point.id))
      return await commitSync(pendingInput, { reviewed, adoptOfficial: adoptOfficial.filter(id => allowed.has(id)) })
    }
    catch (error) {
      errorCode.value = resolveErrorCode(error)
      return false
    }
    finally {
      busy.value = false
    }
  }

  function cancelSync() {
    if (busy.value)
      return
    pendingInput = undefined
    pendingSync.value = undefined
    errorCode.value = undefined
  }

  function clearNotice() {
    syncedProfileId.value = undefined
    errorCode.value = undefined
  }

  function accountById(accountId?: string) {
    if (!accountId)
      return undefined
    return accounts.value.find(account => account.id === accountId)
  }

  return {
    phase,
    checking,
    busy,
    initialized,
    available,
    configured,
    supportsTotk,
    authenticating,
    accounts,
    errorCode,
    syncedProfileId,
    pendingSync,
    confirmSync,
    cancelSync,
    refreshStatus,
    addAccount,
    removeAccount,
    syncProfile,
    clearNotice,
    accountById,
  }
}

export type ZeldaNotesSyncContext = ReturnType<typeof createZeldaNotesSync>
export const ZELDA_NOTES_SYNC_KEY: InjectionKey<ZeldaNotesSyncContext> = Symbol('zelda-notes-sync')

export function useZeldaNotesSync() {
  const context = inject(ZELDA_NOTES_SYNC_KEY)
  if (!context)
    throw new Error('useZeldaNotesSync must be called inside a ZeldaNotesSync provider')
  return context
}
