import type { NotesRequest } from '@/domain/zelda-notes-protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { notesChannel } from '@/domain/zelda-notes-protocol'
import { createZeldaNotesConnection } from '@/games/zelda-notes-connection'

afterEach(() => vi.useRealTimers())

function website() {
  const listeners = new Set<(event: MessageEvent) => void>()
  const requests: NotesRequest[] = []
  const target = {
    location: { origin: 'http://127.0.0.1:5180' },
    addEventListener: (_: string, listener: (event: MessageEvent) => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: (event: MessageEvent) => void) => listeners.delete(listener),
    postMessage: (data: NotesRequest, origin: string) => {
      expect(origin).toBe(target.location.origin)
      requests.push(data)
    },
  }
  function reply(data: unknown, overrides: Record<string, unknown> = {}) {
    for (const listener of listeners) {
      listener({ source: target, origin: target.location.origin, data: { channel: notesChannel, direction: 'response', id: requests.at(-1)?.id, ok: true, data }, ...overrides } as unknown as MessageEvent)
    }
  }
  return { target: target as unknown as Window, requests, reply, listeners }
}

describe('website extension connection', () => {
  it('accepts progress only from the matching same-window, same-origin reply', async () => {
    const page = website()
    const connection = createZeldaNotesConnection(page.target)
    const reading = connection.readProgress({ accountId: 'account-a' })
    const data = { schemaVersion: 1, game: 'botw', flags: { hiddenKorok: [1] } }
    page.reply(data, { source: {} })
    page.reply(data, { origin: 'https://unrelated.test' })
    expect(page.listeners.size).toBe(1)
    page.reply(data)
    await expect(reading).resolves.toEqual({ ...data, mode: 'unknown' })
    expect(page.listeners.size).toBe(0)
    expect(page.requests).toMatchObject([{ command: 'read-progress', accountId: 'account-a' }])
  })

  it('reports a missing extension and removes its listener', async () => {
    vi.useFakeTimers()
    const page = website()
    const checking = createZeldaNotesConnection(page.target).status()
    const rejection = expect(checking).rejects.toMatchObject({ code: 'extension-unavailable' })
    await vi.advanceTimersByTimeAsync(2000)
    await rejection
    expect(page.listeners.size).toBe(0)
  })

  it('accepts the current bridge after a stale extension reports it is unavailable', async () => {
    const page = website()
    const connection = createZeldaNotesConnection(page.target)
    const status = { configured: true, authenticated: false, authenticating: false, accounts: [] }
    const checking = connection.status()
    page.reply(undefined, { data: { ...page.requests[0], direction: 'response', ok: false, error: 'extension-unavailable' } })
    page.reply(status)
    await expect(checking).resolves.toEqual(status)

    const login = connection.login({ allowAuthenticationHelper: true })
    const action = page.requests[1]
    page.reply(undefined, { data: { ...action, direction: 'response', ok: false, error: 'extension-unavailable' } })
    expect(page.requests.map(request => request.command)).toEqual(['status', 'login', 'status'])
    page.reply(status)
    page.reply(undefined, { data: { ...action, direction: 'response', ok: true, data: { ...status, authenticating: true } } })
    await expect(login).resolves.toMatchObject({ authenticating: true })
    expect(page.listeners.size).toBe(0)
  })

  it('rejects credential-bearing replies without exposing a raw validation error', async () => {
    const page = website()
    const reading = createZeldaNotesConnection(page.target).readProgress({ accountId: 'account-a' })
    page.reply({ schemaVersion: 1, game: 'botw', flags: {}, token: 'secret' })
    await expect(reading).rejects.toMatchObject({ code: 'invalid-response', message: 'invalid-response' })
    expect(page.listeners.size).toBe(0)
  })

  it('does not cross-resolve concurrent requests', async () => {
    const page = website()
    const connection = createZeldaNotesConnection(page.target)
    const first = connection.status()
    const firstId = page.requests[0].id
    const second = connection.status()
    const data = { configured: true, authenticated: false, authenticating: true, accounts: [] }
    page.reply(data)
    await expect(second).resolves.toEqual(data)
    expect(page.listeners.size).toBe(1)
    page.reply(undefined, { data: { channel: notesChannel, direction: 'response', id: firstId, ok: false, error: 'busy' } })
    await expect(first).rejects.toMatchObject({ code: 'busy' })
    expect(page.listeners.size).toBe(0)
  })

  it('passes the selected account through logout and validates account lists without credentials', async () => {
    const page = website()
    const connection = createZeldaNotesConnection(page.target)
    const removing = connection.logout({ accountId: 'account-a' })
    const status = { configured: true, authenticated: true, authenticating: false, accounts: [{ id: 'account-b', nickname: 'Zelda' }] }
    page.reply(status)
    await expect(removing).resolves.toEqual(status)
    expect(page.requests[0]).toMatchObject({ command: 'logout', accountId: 'account-a' })
    const checking = connection.status()
    page.reply({ ...status, accounts: [{ id: 'account-b', nickname: 'Zelda', token: 'secret' }] })
    await expect(checking).rejects.toMatchObject({ code: 'invalid-response' })
  })
})
