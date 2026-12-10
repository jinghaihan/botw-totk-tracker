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
    const reading = connection.readProgress()
    const data = { schemaVersion: 1, game: 'botw', flags: { hiddenKorok: [1] } }
    page.reply(data, { source: {} })
    page.reply(data, { origin: 'https://unrelated.test' })
    expect(page.listeners.size).toBe(1)
    page.reply(data)
    await expect(reading).resolves.toEqual({ ...data, mode: 'unknown' })
    expect(page.listeners.size).toBe(0)
    expect(page.requests).toMatchObject([{ command: 'read-progress' }])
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

  it('rejects credential-bearing replies without exposing a raw validation error', async () => {
    const page = website()
    const reading = createZeldaNotesConnection(page.target).readProgress()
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
    const data = { configured: true, authenticated: false, authenticating: true }
    page.reply(data)
    await expect(second).resolves.toEqual(data)
    expect(page.listeners.size).toBe(1)
    page.reply(undefined, { data: { channel: notesChannel, direction: 'response', id: firstId, ok: false, error: 'busy' } })
    await expect(first).rejects.toMatchObject({ code: 'busy' })
    expect(page.listeners.size).toBe(0)
  })
})
