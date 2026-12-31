/// <reference types="chrome" />
import type { NotesErrorCode, NotesReply, NotesRequest, NotesStatus } from '../../src/domain/zelda-notes-protocol'
import type { AccountSession, PendingLogin } from './auth'
import { readZeldaNotesPage } from '../../src/domain/zelda-notes-page'
import { notesChannel, NotesConnectionError, notesErrors, notesRequestSchema } from '../../src/domain/zelda-notes-protocol'
import { accountCallback, createLogin, createNintendoClient, notesOrigin, readLoginCallback } from './auth'
import { allowedWebsite } from './origins'

declare const __NXAPI_CLIENT_ID__: string
const clientId = __NXAPI_CLIENT_ID__
const sessionPrefix = 'zelda-notes:account-session:'
const sessionKey = (id: string) => `${sessionPrefix}${id}`
const pendingKey = 'zelda-notes:pending-login'
const errorKey = 'zelda-notes:auth-error'
let active: AbortController | undefined
let revision = 0
let acceptingCallback = false
let handlingRequest = false
let accountWrites = Promise.resolve()

function updateAccounts(work: () => Promise<void>) {
  const result = accountWrites.then(work)
  accountWrites = result.catch(() => {})
  return result
}

// Content scripts can communicate, but cannot read the credential store.
const ready = Promise.all([
  chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
  chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
])

function errorCode(error: unknown): NotesErrorCode {
  return error instanceof NotesConnectionError ? error.code : error instanceof Error && notesErrors.includes(error.message as NotesErrorCode) ? error.message as NotesErrorCode : 'network-error'
}
async function cookieHash(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}
async function clearNotesCookie() {
  const cookie = await chrome.cookies.get({ url: notesOrigin, name: 'a5_token' })
  if (cookie)
    await chrome.cookies.remove({ url: notesOrigin + cookie.path, name: cookie.name, storeId: cookie.storeId })
}
async function status(): Promise<NotesStatus> {
  await accountWrites
  const local = await chrome.storage.local.get(null)
  const accounts = Object.entries(local).flatMap(([key, value]) => {
    const session = value as Partial<AccountSession> | null
    if (!key.startsWith(sessionPrefix) || !session || typeof session.id !== 'string' || key !== sessionKey(session.id) || typeof session.nickname !== 'string' || typeof session.token !== 'string' || session.helperConsent !== true)
      return []
    return [{ id: session.id, nickname: session.nickname }]
  })
  const transient = await chrome.storage.session.get([pendingKey, errorKey])
  const pending = transient[pendingKey] as PendingLogin | undefined
  const authenticating = acceptingCallback || (!!pending && pending.expires > Date.now())
  const error = transient[errorKey] as NotesErrorCode | undefined
  return { supportsTotk: true, configured: !!clientId, authenticated: accounts.length > 0, accounts, authenticating, ...(error && notesErrors.includes(error) ? { error } : {}) }
}

async function handle(request: NotesRequest) {
  const current = revision
  await ready
  if (request.command === 'status')
    return status()
  if (request.command === 'logout') {
    revision++
    active?.abort()
    await updateAccounts(() => chrome.storage.local.remove(sessionKey(request.accountId)))
    await chrome.storage.session.remove([pendingKey, errorKey])
    await clearNotesCookie()
    return status()
  }
  if (active || acceptingCallback || (await status()).authenticating)
    throw new NotesConnectionError('busy')
  if (request.command === 'login') {
    if (!clientId)
      throw new NotesConnectionError('client-not-configured')
    if (request.allowAuthenticationHelper !== true)
      throw new NotesConnectionError('consent-required')
    const login = await createLogin()
    if (current !== revision)
      throw new NotesConnectionError('login-cancelled')
    // Create the tab before navigation so the pending state exists before any callback.
    const tab = await chrome.tabs.create({ url: 'about:blank' })
    if (tab.id === undefined)
      throw new NotesConnectionError('auth-error')
    if (current !== revision) {
      await chrome.tabs.remove(tab.id).catch(() => {})
      throw new NotesConnectionError('login-cancelled')
    }
    await chrome.storage.session.remove(errorKey)
    await chrome.storage.session.set({ [pendingKey]: { state: login.state, verifier: login.verifier, tabId: tab.id, expires: Date.now() + 10 * 60_000 } satisfies PendingLogin })
    if (current !== revision) {
      await chrome.storage.session.remove(pendingKey)
      await chrome.tabs.remove(tab.id).catch(() => {})
      throw new NotesConnectionError('login-cancelled')
    }
    await chrome.tabs.update(tab.id, { url: login.url })
    return status()
  }
  const game = request.game ?? 'botw'
  const key = sessionKey(request.accountId)
  const saved = await chrome.storage.local.get(key)
  const session = saved[key] as AccountSession | undefined
  if (!session || session.id !== request.accountId)
    throw new NotesConnectionError('login-required')
  if (current !== revision)
    throw new NotesConnectionError('login-cancelled')
  const controller = new AbortController()
  active = controller
  const client = createNintendoClient(clientId, controller.signal)
  async function saveSession() {
    await updateAccounts(async () => {
      if (revision !== current)
        throw new NotesConnectionError('login-cancelled')
      await chrome.storage.local.set({ [key]: session })
    })
  }
  async function renew() {
    try {
      await client.openNotes(session!)
    }
    finally {
      // Keep valid tokens even when the Notes bootstrap fails, so a later
      // explicit sync does not repeat Nintendo and helper authorization.
      await saveSession()
    }
    const cookie = await chrome.cookies.get({ url: notesOrigin, name: 'a5_token' })
    if (!cookie)
      throw new NotesConnectionError('notes-unavailable')
    const hash = await cookieHash(cookie.value)
    if (revision !== current)
      throw new NotesConnectionError('login-cancelled')
    session!.notesCookieHash = hash
    await saveSession()
    if (revision !== current) {
      throw new NotesConnectionError('login-cancelled')
    }
  }
  try {
    const cookie = await chrome.cookies.get({ url: notesOrigin, name: 'a5_token' })
    // A cookie left by a different Nintendo account is not our authenticated session.
    if (!cookie || await cookieHash(cookie.value) !== session.notesCookieHash)
      await renew()
    let snapshot
    try {
      snapshot = readZeldaNotesPage(await client.readPage(game), game)
    }
    catch (error) {
      if (errorCode(error) !== 'notes-unavailable')
        throw error
      await renew()
      snapshot = readZeldaNotesPage(await client.readPage(game), game)
    }
    if (revision !== current)
      throw new NotesConnectionError('login-cancelled')
    const latestCookie = await chrome.cookies.get({ url: notesOrigin, name: 'a5_token' })
    if (!latestCookie || await cookieHash(latestCookie.value) !== session.notesCookieHash)
      throw new NotesConnectionError('notes-unavailable')
    return snapshot
  }
  finally {
    if (active === controller)
      active = undefined
  }
}

async function callback(details: { url: string, tabId: number, frameId: number }) {
  if (details.frameId !== 0 || !details.url.startsWith(accountCallback) || acceptingCallback)
    return
  acceptingCallback = true
  const current = revision
  const controller = new AbortController()
  try {
    await ready
    const data = await chrome.storage.session.get(pendingKey)
    const pending = data[pendingKey] as PendingLogin | undefined
    if (!pending || pending.tabId !== details.tabId)
      return
    active = controller
    const code = readLoginCallback(details.url, details.tabId, pending)
    // Consume this attempt once, before exchanging any credentials.
    await chrome.storage.session.remove(pendingKey)
    const session = await createNintendoClient(clientId, controller.signal).exchangeCode(code, pending.verifier)
    if (current !== revision)
      return
    await clearNotesCookie()
    if (current !== revision)
      return
    const key = sessionKey(session.id)
    await updateAccounts(async () => {
      if (current === revision)
        await chrome.storage.local.set({ [key]: session })
    })
    if (current !== revision)
      return
    await chrome.storage.session.remove(errorKey)
    await chrome.tabs.remove(pending.tabId).catch(() => {})
  }
  catch (error) {
    if (current === revision) {
      await chrome.storage.session.remove(pendingKey)
      await chrome.storage.session.set({ [errorKey]: errorCode(error) })
    }
  }
  finally {
    acceptingCallback = false
    if (active === controller)
      active = undefined
  }
}

// Declarative content scripts only run on navigation. The settings tab that
// offered the download is usually already open when Chrome loads the extension.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install' && reason !== 'update')
    return
  const matches = chrome.runtime.getManifest().content_scripts?.[0]?.matches
  if (!matches?.length)
    return
  const tabs = await chrome.tabs.query({ url: matches })
  // A tab can close or lose site access between query and injection.
  await Promise.allSettled(tabs.map(async ({ id, url }) => {
    if (id !== undefined && url && allowedWebsite(url))
      await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] })
  }))
})

chrome.webNavigation.onBeforeNavigate.addListener(details => void callback(details))
chrome.webNavigation.onErrorOccurred.addListener(details => void callback(details))
chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.get(pendingKey).then(async (data) => {
    if ((data[pendingKey] as PendingLogin | undefined)?.tabId !== tabId)
      return
    await chrome.storage.session.remove(pendingKey)
    await chrome.storage.session.set({ [errorKey]: 'login-cancelled' })
  })
})

chrome.runtime.onMessage.addListener((input, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.tab?.url || !allowedWebsite(sender.tab.url))
    return false
  const parsed = notesRequestSchema.safeParse(input)
  if (!parsed.success)
    return false
  const request = parsed.data
  const respond = (result: { ok: true, data: unknown } | { ok: false, error: NotesErrorCode }) => {
    const reply: NotesReply = { channel: notesChannel, direction: 'response', id: request.id, ...result }
    sendResponse(reply)
  }
  const exclusive = request.command !== 'status' && request.command !== 'logout'
  if (exclusive && handlingRequest) {
    respond({ ok: false, error: 'busy' })
    return false
  }
  if (exclusive)
    handlingRequest = true
  void handle(request).then(data => respond({ ok: true, data }), error => respond({ ok: false, error: errorCode(error) })).finally(() => {
    if (exclusive)
      handlingRequest = false
  })
  return true
})
