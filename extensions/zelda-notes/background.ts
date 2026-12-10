import type { NotesErrorCode, NotesReply, NotesRequest, NotesStatus } from '../../src/domain/zelda-notes-protocol'
import type { AccountSession, PendingLogin } from './auth'
import { readZeldaNotesPage } from '../../src/domain/zelda-notes-page'
import { notesChannel, NotesConnectionError, notesErrors, notesRequestSchema } from '../../src/domain/zelda-notes-protocol'
import { accountCallback, createLogin, createNintendoClient, notesOrigin, readLoginCallback } from './auth'
import { allowedWebsite } from './origins'

declare const __NXAPI_CLIENT_ID__: string
const clientId = __NXAPI_CLIENT_ID__
const sessionKey = 'zelda-notes:account-session'
const pendingKey = 'zelda-notes:pending-login'
const errorKey = 'zelda-notes:auth-error'
let active: AbortController | undefined
let revision = 0
let acceptingCallback = false
let handlingRequest = false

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
  const local = await chrome.storage.local.get(sessionKey)
  const transient = await chrome.storage.session.get([pendingKey, errorKey])
  const pending = transient[pendingKey] as PendingLogin | undefined
  const authenticating = !!pending && pending.expires > Date.now()
  const error = transient[errorKey] as NotesErrorCode | undefined
  return { configured: !!clientId, authenticated: !!local[sessionKey], authenticating, ...(error && notesErrors.includes(error) ? { error } : {}) }
}

async function handle(request: NotesRequest) {
  await ready
  if (request.command === 'status')
    return status()
  if (request.command === 'logout') {
    revision++
    active?.abort()
    await chrome.storage.local.remove(sessionKey)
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
    const current = revision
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
  const saved = await chrome.storage.local.get(sessionKey)
  const session = saved[sessionKey] as AccountSession | undefined
  if (!session)
    throw new NotesConnectionError('login-required')
  const current = revision
  const controller = new AbortController()
  active = controller
  const client = createNintendoClient(clientId, controller.signal)
  async function renew() {
    await client.openNotes(session!)
    const cookie = await chrome.cookies.get({ url: notesOrigin, name: 'a5_token' })
    if (!cookie)
      throw new NotesConnectionError('notes-unavailable')
    const hash = await cookieHash(cookie.value)
    if (revision !== current)
      throw new NotesConnectionError('login-cancelled')
    session!.notesCookieHash = hash
    await chrome.storage.local.set({ [sessionKey]: session })
    if (revision !== current) {
      await chrome.storage.local.remove(sessionKey)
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
      snapshot = readZeldaNotesPage(await client.readPage())
    }
    catch (error) {
      if (errorCode(error) !== 'notes-unavailable')
        throw error
      await renew()
      snapshot = readZeldaNotesPage(await client.readPage())
    }
    if (revision !== current)
      throw new NotesConnectionError('login-cancelled')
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
    await chrome.storage.local.set({ [sessionKey]: session })
    if (current !== revision) {
      await chrome.storage.local.remove(sessionKey)
      return
    }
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
