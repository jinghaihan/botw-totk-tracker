import type { AccountSession } from '../extensions/zelda-notes/auth'
import type { NotesReply } from '@/domain/zelda-notes-protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notesChannel } from '@/domain/zelda-notes-protocol'
import { accountCallback } from '../extensions/zelda-notes/auth'
import manifest from '../extensions/zelda-notes/manifest.json'

const client = vi.hoisted(() => ({ exchangeCode: vi.fn(), openNotes: vi.fn(), readPage: vi.fn() }))
vi.mock('../extensions/zelda-notes/auth', async original => ({
  ...await original<typeof import('../extensions/zelda-notes/auth')>(),
  createNintendoClient: () => client,
}))
const sessionKey = (id: string) => `zelda-notes:account-session:${id}`
const session = (id: string, nickname = id): AccountSession => ({ id, nickname, token: `private-token-${id}`, helperConsent: true })
function area() {
  const data: Record<string, unknown> = {}
  return {
    data,
    get: vi.fn(async (keys: string | string[] | null) => structuredClone(keys === null ? data : Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter(key => key in data).map(key => [key, data[key]])))),
    set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(data, structuredClone(values)) }),
    remove: vi.fn(async (keys: string | string[]) => { for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key] }),
    setAccessLevel: vi.fn(async () => {}),
  }
}
function page(value: number) {
  const flags = { hiddenKorok: Array.from({ length: 116 }).fill(0), location: Array.from({ length: 44 }).fill(0), enemyDefeated: Array.from({ length: 12 }).fill(0) }
  flags.hiddenKorok[0] = value
  return `<script>self.__next_f.push(${JSON.stringify([1, `1:${JSON.stringify({ completeFlagType: flags })}\n`])})</script>`
}
async function background() {
  const local = area()
  const transient = area()
  let cookie: { name: string, value: string, path: string, storeId: string } | null = null
  const setCookie = (value: string) => {
    cookie = { name: 'a5_token', value, path: '/', storeId: '0' }
  }
  let receive!: (request: unknown, sender: unknown, respond: (reply: NotesReply) => void) => boolean
  let navigate!: (details: { url: string, tabId: number, frameId: number }) => void
  const removeTab = vi.fn(async () => {})
  let install!: (details: { reason: string }) => Promise<void>
  const query = vi.fn()
  const executeScript = vi.fn()
  vi.stubGlobal('__NXAPI_CLIENT_ID__', 'registered-project-client')
  vi.stubGlobal('chrome', {
    storage: { local, session: transient },
    cookies: { get: vi.fn(async () => structuredClone(cookie)), remove: vi.fn(async () => { cookie = null }) },
    runtime: {
      id: 'our-extension',
      getManifest: () => manifest,
      onInstalled: { addListener: (listener: typeof install) => { install = listener } },
      onMessage: { addListener: (listener: typeof receive) => { receive = listener } },
    },
    scripting: { executeScript },
    tabs: { query, create: vi.fn(async () => ({ id: 7 })), update: vi.fn(async () => {}), remove: removeTab, onRemoved: { addListener: vi.fn() } },
    webNavigation: { onBeforeNavigate: { addListener: (listener: typeof navigate) => {
      navigate = listener
    } }, onErrorOccurred: { addListener: vi.fn() } },
  })
  client.openNotes.mockImplementation(async (account: AccountSession) => {
    setCookie(account.id)
  })
  client.readPage.mockImplementation(async () => page(cookie?.value === 'account-a' ? 8 : 16))
  await import('../extensions/zelda-notes/background')
  const sender = { id: 'our-extension', frameId: 0, tab: { url: 'http://localhost:5173/' } }
  async function request(command: string, options: Record<string, unknown> = {}) {
    const reply = await new Promise<NotesReply>((resolve) => {
      receive({ channel: notesChannel, direction: 'request', id: crypto.randomUUID(), command, ...options }, sender, resolve)
    })
    await new Promise<void>(resolve => queueMicrotask(resolve))
    return reply
  }
  async function signIn(account: AccountSession) {
    client.exchangeCode.mockResolvedValueOnce(account)
    const started = await request('login', { allowAuthenticationHelper: true })
    expect(started.ok).toBe(true)
    const pending = transient.data['zelda-notes:pending-login'] as { state: string }
    navigate({ url: `${accountCallback}#state=${pending.state}&session_token_code=owned-code`, tabId: 7, frameId: 0 })
    await vi.waitFor(() => expect(local.data[sessionKey(account.id)]).toEqual(account))
    await vi.waitFor(() => expect(transient.data['zelda-notes:pending-login']).toBeUndefined())
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  return { local, transient, request, signIn, setCookie, cookie: () => cookie, removeTab, receive, sender, install, query, executeScript }
}
beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
})
afterEach(() => vi.unstubAllGlobals())

describe('extension detection in existing tabs', () => {
  it.each(['install', 'update'])('attaches only to supported tracker tabs on %s even if another tab closes', async (reason) => {
    const app = await background()
    app.query.mockResolvedValue([
      { id: 1, url: 'http://localhost:5173/' },
      { id: 2, url: 'https://accounts.nintendo.com/' },
      { id: 3, url: 'https://botw-totk-tracker.netlify.app/?view=settings' },
      { id: 4 },
    ])
    app.executeScript.mockRejectedValueOnce(new Error('Tab closed'))
    await app.install({ reason })
    expect(app.query).toHaveBeenCalledWith({ url: manifest.content_scripts[0].matches })
    expect(app.executeScript.mock.calls).toEqual([
      [{ target: { tabId: 1 }, files: ['content.js'] }],
      [{ target: { tabId: 3 }, files: ['content.js'] }],
    ])
  })
})

describe('multi-account extension sessions', () => {
  it('lists only account identities and never returns stored credentials', async () => {
    const app = await background()
    app.local.data[sessionKey('account-a')] = session('account-a', 'Link')
    app.local.data[sessionKey('account-b')] = session('account-b', 'Zelda')
    app.local.data.unrelated = { token: 'another-secret' }
    const result = await app.request('status')
    expect(result).toMatchObject({ ok: true, data: { authenticated: true, accounts: [{ id: 'account-a', nickname: 'Link' }, { id: 'account-b', nickname: 'Zelda' }] } })
    expect(JSON.stringify(result)).not.toMatch(/private-token|another-secret|helperConsent|notesCookieHash/)
  })

  it('upserts a signed-in identity without removing other accounts', async () => {
    const app = await background()
    app.local.data[sessionKey('account-a')] = session('account-a')
    await app.signIn(session('account-b', 'Zelda'))
    await app.signIn({ ...session('account-b', 'Renamed'), token: 'refreshed-token' })
    expect(app.local.data[sessionKey('account-a')]).toEqual(session('account-a'))
    expect(Object.keys(app.local.data)).toHaveLength(2)
    expect(await app.request('status')).toMatchObject({ ok: true, data: { accounts: [{ id: 'account-a' }, { id: 'account-b', nickname: 'Renamed' }] } })
    expect(app.removeTab).toHaveBeenCalledTimes(2)
  })

  it('uses each account session to replace the shared cookie when switching accounts', async () => {
    const app = await background()
    const a = session('account-a')
    const b = session('account-b')
    app.local.data[sessionKey(a.id)] = a
    app.local.data[sessionKey(b.id)] = b
    app.setCookie('unrelated-account')
    expect(await app.request('read-progress', { accountId: a.id })).toMatchObject({ ok: true, data: { flags: { hiddenKorok: [8, ...Array.from({ length: 115 }).fill(0)] } } })
    expect(await app.request('read-progress', { accountId: b.id })).toMatchObject({ ok: true, data: { flags: { hiddenKorok: [16, ...Array.from({ length: 115 }).fill(0)] } } })
    expect(client.openNotes.mock.calls.map(([account]) => account.id)).toEqual([a.id, b.id])
    expect(await app.request('read-progress', { accountId: b.id })).toMatchObject({ ok: true })
    expect(client.openNotes).toHaveBeenCalledTimes(2)
    expect(await app.request('read-progress', { accountId: 'missing' })).toMatchObject({ ok: false, error: 'login-required' })
  })

  it('removes only the requested account and clears the current Notes cookie', async () => {
    const app = await background()
    app.local.data[sessionKey('account-a')] = session('account-a')
    app.local.data[sessionKey('account-b')] = session('account-b')
    app.setCookie('account-a')
    expect(await app.request('logout', { accountId: 'account-a' })).toMatchObject({ ok: true, data: { authenticated: true, accounts: [{ id: 'account-b' }] } })
    expect(app.local.data[sessionKey('account-a')]).toBeUndefined()
    expect(app.local.data[sessionKey('account-b')]).toEqual(session('account-b'))
    expect(app.cookie()).toBeNull()
  })

  it('rejects a snapshot if another login replaced the cookie during the read', async () => {
    const app = await background()
    app.local.data[sessionKey('account-a')] = session('account-a')
    client.readPage.mockImplementationOnce(async () => {
      app.setCookie('other-account')
      return page(16)
    })
    expect(await app.request('read-progress', { accountId: 'account-a' })).toMatchObject({ ok: false, error: 'notes-unavailable' })
  })

  it('retains newly issued tokens after a failed Notes bootstrap for a later explicit sync', async () => {
    const app = await background()
    app.local.data[sessionKey('account-a')] = session('account-a')
    client.openNotes.mockImplementationOnce(async (account: AccountSession) => {
      account.notes = { value: 'cached-web-token', accountId: account.id, expiresAt: Date.now() + 60_000, country: 'JP', language: 'en-US' }
      throw new Error('network-error')
    })
    expect(await app.request('read-progress', { accountId: 'account-a' })).toMatchObject({ ok: false, error: 'network-error' })
    expect(app.local.data[sessionKey('account-a')]).toMatchObject({ notes: { value: 'cached-web-token', accountId: 'account-a' } })
    expect(client.openNotes).toHaveBeenCalledTimes(1)
    expect(client.readPage).not.toHaveBeenCalled()
  })

  it('discards a pending read after logout without deleting other accounts', async () => {
    const app = await background()
    app.local.data[sessionKey('account-a')] = session('account-a')
    app.local.data[sessionKey('account-b')] = session('account-b')
    let release!: (html: string) => void
    client.readPage.mockReturnValueOnce(new Promise<string>((resolve) => {
      release = resolve
    }))
    const reading = app.request('read-progress', { accountId: 'account-a' })
    await vi.waitFor(() => expect(client.readPage).toHaveBeenCalledTimes(1))
    await app.request('logout', { accountId: 'account-a' })
    release(page(8))
    expect(await reading).toMatchObject({ ok: false, error: 'login-cancelled' })
    expect(app.local.data[sessionKey('account-a')]).toBeUndefined()
    expect(app.local.data[sessionKey('account-b')]).toEqual(session('account-b'))
  })

  it('does not accept missing account IDs, arbitrary URLs or untrusted senders', async () => {
    const app = await background()
    const respond = vi.fn()
    const request = { channel: notesChannel, direction: 'request', id: crypto.randomUUID(), command: 'read-progress' }
    expect(app.receive(request, app.sender, respond)).toBe(false)
    expect(app.receive({ ...request, accountId: 'account-a', url: 'https://unrelated.test' }, app.sender, respond)).toBe(false)
    expect(app.receive({ ...request, accountId: 'account-a' }, { ...app.sender, tab: { url: 'https://unrelated.test' } }, respond)).toBe(false)
    expect(respond).not.toHaveBeenCalled()
  })
})

it('routes TOTK reads to the correct guide and rejects a BOTW page in its place', async () => {
  const app = await background()
  app.local.data[sessionKey('account-a')] = session('account-a')
  expect(await app.request('status')).toMatchObject({ data: { supportsTotk: true } })
  const request = { accountId: 'account-a', game: 'totk' }
  expect(await app.request('read-progress', request)).toMatchObject({ ok: false, error: 'invalid-progress' })
  expect(client.readPage).toHaveBeenCalledWith('totk')
  const field = (length: number) => Array.from<number>({ length }).fill(0)
  const completeFlagType = { hiddenKorok: field(100), korokCarry: field(16), location: field(200), enemyDefeated: field(36) }
  client.readPage.mockResolvedValueOnce(`<script>self.__next_f.push(${JSON.stringify([1, `1:${JSON.stringify({ completeFlagType })}\n`])})</script>`)
  expect(await app.request('read-progress', request)).toMatchObject({ ok: true, data: { game: 'totk', mode: 'normal', flags: { korokCarry: field(13) } } })
})
