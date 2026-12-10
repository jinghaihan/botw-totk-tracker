import type { InjectionKey } from 'vue'
import type { NotesErrorCode, NotesStatus } from '@/domain/zelda-notes-protocol'
import { computed, inject, ref, shallowRef } from 'vue'
import { NotesConnectionError } from '@/domain/zelda-notes-protocol'

export interface ZeldaNotesAccount {
  id: string
  nickname: string
}

/**
 * Future multi-account extension status shape.
 * Compatible with the current single-session `NotesStatus` response.
 */
type MultiAccountNotesStatus = NotesStatus & {
  accounts?: ZeldaNotesAccount[]
}

export type ZeldaNotesConnectionPhase = 'checking' | 'missing' | 'unconfigured' | 'connected'

function resolveErrorCode(error: unknown): NotesErrorCode {
  return error instanceof NotesConnectionError ? error.code : 'invalid-response'
}

function normalizeAccounts(status: MultiAccountNotesStatus): ZeldaNotesAccount[] {
  if (Array.isArray(status.accounts))
    return status.accounts
  if (status.authenticated)
    return [{ id: 'default', nickname: 'Nintendo' }]
  return []
}

/**
 * Shared UI state & transport boundary for Zelda Notes accounts and sync.
 * Transport status/login/logout delegate to `window.zeldaNotes`.
 * Multi-account session storage and progress mapping/writes are left as clean
 * integration points for the sync implementation step.
 */
export function createZeldaNotesSync() {
  const checking = ref(false)
  const busy = ref(false)
  const initialized = ref(false)
  const available = ref(false)
  const configured = ref(false)
  const authenticating = ref(false)
  const accounts = shallowRef<ZeldaNotesAccount[]>([])
  const errorCode = shallowRef<NotesErrorCode>()
  const syncPendingProfileId = ref<string>()

  const phase = computed<ZeldaNotesConnectionPhase>(() => {
    if (checking.value && !initialized.value)
      return 'checking'
    if (!available.value)
      return 'missing'
    if (!configured.value)
      return 'unconfigured'
    return 'connected'
  })

  function applyStatus(next: MultiAccountNotesStatus) {
    initialized.value = true
    available.value = true
    configured.value = next.configured
    authenticating.value = next.authenticating
    accounts.value = normalizeAccounts(next)
    errorCode.value = next.error
  }

  async function refreshStatus(silent = false) {
    if (busy.value)
      return
    if (!silent) {
      checking.value = true
      errorCode.value = undefined
    }
    try {
      const bridge = window.zeldaNotes
      if (!bridge) {
        initialized.value = true
        available.value = false
        configured.value = false
        authenticating.value = false
        accounts.value = []
        return
      }
      const next = await bridge.status() as MultiAccountNotesStatus
      applyStatus(next)
    }
    catch (error) {
      initialized.value = true
      const code = resolveErrorCode(error)
      if (code === 'extension-unavailable') {
        available.value = false
        configured.value = false
        authenticating.value = false
        accounts.value = []
        errorCode.value = undefined
      }
      else {
        errorCode.value = code
      }
    }
    finally {
      checking.value = false
    }
  }

  async function addAccount() {
    if (busy.value)
      return
    busy.value = true
    errorCode.value = undefined
    syncPendingProfileId.value = undefined
    try {
      const next = await window.zeldaNotes.login({ allowAuthenticationHelper: true }) as MultiAccountNotesStatus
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
    if (busy.value)
      return
    busy.value = true
    errorCode.value = undefined
    syncPendingProfileId.value = undefined
    try {
      // TODO(zelda-notes-multi-account): pass `{ accountId }` once extension logout accepts accountId.
      const logout = window.zeldaNotes.logout as (options?: { accountId?: string }) => Promise<MultiAccountNotesStatus>
      const next = await logout({ accountId })
      applyStatus(next)
    }
    catch (error) {
      errorCode.value = resolveErrorCode(error)
    }
    finally {
      busy.value = false
    }
  }

  async function syncProfile(profileId: string, _accountId: string): Promise<boolean> {
    if (busy.value)
      return false
    errorCode.value = undefined
    // TODO(zelda-notes-sync): call `window.zeldaNotes.readProgress({ accountId })`,
    // map via `mapZeldaNotesProgress()`, merge into `profileId`, and update `zeldaNotesSyncedAt`.
    syncPendingProfileId.value = profileId
    return false
  }

  function clearNotice() {
    syncPendingProfileId.value = undefined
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
    authenticating,
    accounts,
    errorCode,
    syncPendingProfileId,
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
