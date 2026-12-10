import type { NotesRequest } from '@/domain/zelda-notes-protocol'
import { describe, expect, it } from 'vitest'
import { readZeldaNotesPage } from '@/domain/zelda-notes-page'
import { notesChannel, notesRequestSchema, parseNotesResult } from '@/domain/zelda-notes-protocol'
import { accountCallback, createLogin, createNintendoClient, readLoginCallback } from '../extensions/zelda-notes/auth'
import { allowedWebsite } from '../extensions/zelda-notes/origins'

function page(bytes = new Uint8Array(116)) {
  const object = { completeFlagType: { hiddenKorok: '$b', location: '$c', enemyDefeated: '$d' } }
  const text = new TextEncoder().encode(`:N1760000000\n1:${JSON.stringify(object)}\n`)
  const binary = (id: string, data: Uint8Array) => [new TextEncoder().encode(`${id}:o${data.length.toString(16)},`), data]
  const pieces = [text, ...binary('b', bytes), ...binary('c', new Uint8Array(44)), ...binary('d', new Uint8Array(12))]
  const joined = new Uint8Array(pieces.reduce((n, a) => n + a.length, 0))
  let at = 0
  for (const piece of pieces) {
    joined.set(piece, at)
    at += piece.length
  }
  const encoded = btoa(Array.from(joined, byte => String.fromCharCode(byte)).join(''))
  return `<script>self.__next_f.push(${JSON.stringify([3, encoded])})</script>`
}

describe('zelda Notes read-only transport', () => {
  it('decodes binary Flight rows with embedded colons, newlines and high bytes', () => {
    const bytes = new Uint8Array(116)
    bytes.set([10, 58, 255, 128])
    const snapshot = readZeldaNotesPage(page(bytes))
    expect(snapshot).toMatchObject({ game: 'botw', mode: 'unknown', flags: { hiddenKorok: Array.from(bytes) } })
    expect(Object.keys(snapshot).sort()).toEqual(['flags', 'game', 'mode', 'schemaVersion'])
  })

  it('fails closed for login pages, truncated/changed bitsets and executable script contents', () => {
    expect(() => readZeldaNotesPage('<html>Sign in</html>')).toThrow('notes-unavailable')
    expect(() => readZeldaNotesPage(page(new Uint8Array(115)))).toThrow('invalid-progress')
    expect(() => readZeldaNotesPage('<script>self.__next_f.push(alert(1))</script>')).toThrow('invalid-progress')
    expect(() => readZeldaNotesPage(page().replace('3,', '1,'))).toThrow()
    expect(() => readZeldaNotesPage('x'.repeat(8 * 1024 * 1024 + 1))).toThrow('invalid-progress')
  })

  it('only accepts the production origin and the explicit local development port', () => {
    expect(allowedWebsite('https://botw-totk-tracker.netlify.app/?view=route')).toBe(true)
    expect(allowedWebsite('http://127.0.0.1:5180')).toBe(true)
    expect(allowedWebsite('http://localhost:5180')).toBe(true)
    for (const url of ['https://botw-totk-tracker.netlify.app.attacker.test', 'http://botw-totk-tracker.netlify.app', 'http://localhost:1234', 'https://unrelated.netlify.app', 'file:///index.html'])
      expect(allowedWebsite(url)).toBe(false)
  })

  it('does not provide an arbitrary fetch command or accept a supplied token/URL', () => {
    const request: NotesRequest = { channel: notesChannel, direction: 'request', id: crypto.randomUUID(), command: 'read-progress' }
    expect(notesRequestSchema.safeParse(request).success).toBe(true)
    for (const extra of [{ url: 'https://example.com' }, { token: 'secret' }, { command: 'fetch' }])
      expect(notesRequestSchema.safeParse({ ...request, ...extra }).success).toBe(false)
    expect(() => parseNotesResult('read-progress', { ...readZeldaNotesPage(page()), cookie: 'secret' })).toThrow()
  })

  it('binds login results to the PKCE attempt, expected tab, state, callback and expiry', async () => {
    const first = await createLogin()
    const second = await createLogin()
    expect(first.verifier).not.toBe(second.verifier)
    const url = new URL(first.url)
    expect(url.searchParams.get('state')).toBe(first.state)
    expect(url.searchParams.get('session_token_code_challenge_method')).toBe('S256')
    const pending = { state: first.state, verifier: first.verifier, tabId: 7, expires: 1000 }
    const callback = `${accountCallback}#state=${first.state}&session_token_code=owned-code`
    expect(readLoginCallback(callback, 7, pending, 100)).toBe('owned-code')
    for (const [value, tab, now] of [[callback, 8, 100], [callback, 7, 1000], [callback.replace(first.state, second.state), 7, 100], [callback.replace('://auth', '://auth/other'), 7, 100]] as const)
      expect(() => readLoginCallback(value, tab, pending, now)).toThrow()
  })

  it('keeps the long-lived session token away from the authentication helper', async () => {
    const calls: { url: string, init?: RequestInit }[] = []
    const responses = [
      { access_token: 'short-lived-na-token', id_token: 'short-lived-id-token' },
      { id: 'owned-user', country: 'JP', language: 'en-US' },
      { token_endpoint: 'https://nxapi-auth.fancy.org.uk/token' },
      { access_token: 'helper-token' },
      { encrypted_token_request: btoa('encrypted-login') },
      'encrypted-response',
      { status: 0, result: { user: { id: 42 }, webApiServerCredential: { accessToken: 'short-lived-coral-token' } } },
      { encrypted_token_request: btoa('encrypted-game-request') },
      'encrypted-response',
      { status: 0, result: { accessToken: 'short-lived-game-token' } },
      '<html>Notes</html>',
    ]
    const client = createNintendoClient('our-registered-public-client', undefined, (async (url, init) => {
      calls.push({ url: String(url), init })
      const body = responses.shift()
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 })
    }) as typeof fetch)
    await client.openNotes({ token: 'long-lived-session-secret', helperConsent: true })
    expect(responses).toHaveLength(0)
    for (const call of calls.filter(call => call.url.includes('fancy.org.uk')))
      expect(String(call.init?.body)).not.toContain('long-lived-session-secret')
    expect(calls.at(-1)?.init).toMatchObject({ credentials: 'include', headers: { 'x-gamewebtoken': 'short-lived-game-token' } })
  })

  it('rejects helper metadata redirecting credential exchange to another origin', async () => {
    const replies = [{ access_token: 'a', id_token: 'i' }, { id: 'u', country: 'JP', language: 'en-US' }, { token_endpoint: 'https://attacker.test/token' }]
    const urls: string[] = []
    const client = createNintendoClient('registered-client', undefined, (async (url) => {
      urls.push(String(url))
      return new Response(JSON.stringify(replies.shift()))
    }) as typeof fetch)
    await expect(client.openNotes({ token: 'secret', helperConsent: true })).rejects.toThrow('helper-unavailable')
    expect(urls.some(url => url.includes('attacker.test'))).toBe(false)
  })
})
