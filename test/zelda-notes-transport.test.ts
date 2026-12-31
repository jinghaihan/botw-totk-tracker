import type { AccountSession } from '../extensions/zelda-notes/auth'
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

  it('only accepts the production origin and local development ports', () => {
    expect(allowedWebsite('https://botw-totk-tracker.netlify.app/?view=route')).toBe(true)
    expect(allowedWebsite('http://127.0.0.1:5180')).toBe(true)
    expect(allowedWebsite('http://localhost:5180')).toBe(true)
    expect(allowedWebsite('http://localhost:5173')).toBe(true)
    expect(allowedWebsite('http://127.0.0.1:4173')).toBe(true)
    expect(allowedWebsite('http://localhost:1234')).toBe(true)
    for (const url of ['https://botw-totk-tracker.netlify.app.attacker.test', 'http://botw-totk-tracker.netlify.app', 'http://localhost.attacker.test:5173', 'https://unrelated.netlify.app', 'file:///index.html'])
      expect(allowedWebsite(url)).toBe(false)
  })

  it('does not provide an arbitrary fetch command or accept a supplied token/URL', () => {
    const request: NotesRequest = { channel: notesChannel, direction: 'request', id: crypto.randomUUID(), command: 'read-progress', accountId: 'account-a' }
    expect(notesRequestSchema.safeParse(request).success).toBe(true)
    for (const extra of [{ game: '../other' }, { url: 'https://example.com' }, { id: 'u', nickname: 'Link', token: 'secret' }, { command: 'fetch' }])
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

  it('resolves the stable account ID and nickname from Nintendo after exchanging a login code', async () => {
    const replies = [
      { session_token: 'session-secret' },
      { access_token: 'short-lived-token', id_token: 'short-lived-id-token' },
      { id: 'stable-account-id', nickname: 'Link', country: 'JP', language: 'en-US' },
    ]
    const urls: string[] = []
    const client = createNintendoClient('registered-project-client', undefined, (async (url) => {
      urls.push(String(url))
      return new Response(JSON.stringify(replies.shift()))
    }) as typeof fetch)
    await expect(client.exchangeCode('login-code', 'verifier')).resolves.toMatchObject({ id: 'stable-account-id', nickname: 'Link', token: 'session-secret', helperConsent: true })
    expect(urls.at(-1)).toBe('https://api.accounts.nintendo.com/2.0.0/users/me')
    expect(urls.some(url => url.includes('fancy.org.uk'))).toBe(false)
  })

  it('refuses to refresh Notes for a different account identity', async () => {
    const replies = [{ access_token: 'a', id_token: 'i' }, { id: 'other-account', nickname: 'Zelda', country: 'JP', language: 'en-US' }]
    const client = createNintendoClient('registered-project-client', undefined, (async () => new Response(JSON.stringify(replies.shift()))) as typeof fetch)
    await expect(client.openNotes({ id: 'expected-account', nickname: 'Link', token: 'secret', helperConsent: true })).rejects.toThrow('auth-error')
  })

  it('reuses a valid account-specific Notes token without repeating helper authorization', async () => {
    const session: AccountSession = {
      id: 'account-a',
      nickname: 'Link',
      token: 'session-secret',
      helperConsent: true,
      notes: { value: 'cached-web-token', accountId: 'account-a', expiresAt: Date.now() + 60_000, country: 'JP', language: 'en-US' },
    }
    const calls: { url: string, init?: RequestInit }[] = []
    const client = createNintendoClient('registered-project-client', undefined, (async (url, init) => {
      calls.push({ url: String(url), init })
      return new Response('<html>Notes</html>')
    }) as typeof fetch)
    await client.openNotes(session)
    await client.openNotes(session)
    expect(calls).toHaveLength(2)
    expect(calls.every(call => new URL(call.url).origin === 'https://api.lp1.87abc152.srv.nintendo.net')).toBe(true)
    expect(calls[0].init).toMatchObject({ headers: { 'x-gamewebtoken': 'cached-web-token' } })
  })

  it('allows the Notes bootstrap redirect without following it to another destination', async () => {
    const session: AccountSession = {
      id: 'account-a',
      nickname: 'Link',
      token: 'secret',
      helperConsent: true,
      notes: { value: 'web-token', accountId: 'account-a', expiresAt: Date.now() + 60_000, country: 'JP', language: 'en-US' },
    }
    const calls: RequestInit[] = []
    const client = createNintendoClient('registered-project-client', undefined, (async (_, init) => {
      calls.push(init!)
      return { ok: false, type: 'opaqueredirect' } as Response
    }) as typeof fetch)
    await expect(client.openNotes(session)).resolves.toBeUndefined()
    expect(calls).toMatchObject([{ credentials: 'include', redirect: 'manual' }])
  })

  it('reuses valid Nintendo and Coral credentials when only the Notes service token has expired', async () => {
    const expiresAt = Date.now() + 60_000
    const session: AccountSession = {
      id: 'account-a',
      nickname: 'Link',
      token: 'session-secret',
      helperConsent: true,
      account: { accessToken: 'na-access', idToken: 'na-id', expiresAt, user: { id: 'account-a', nickname: 'Link', country: 'JP', language: 'en-US' } },
      coral: { value: 'coral-access', userId: '42', expiresAt },
      notes: { value: 'expired-web-token', accountId: 'account-a', expiresAt: 0, country: 'JP', language: 'en-US' },
    }
    const replies = [
      { token_endpoint: 'https://nxapi-auth.fancy.org.uk/token' },
      { access_token: 'helper-token' },
      { encrypted_token_request: btoa('encrypted-game-request') },
      'encrypted-response',
      { status: 0, result: { accessToken: 'new-web-token', expiresIn: 600 } },
      '<html>Notes</html>',
    ]
    const calls: { url: string, init?: RequestInit }[] = []
    const client = createNintendoClient('registered-project-client', undefined, (async (url, init) => {
      calls.push({ url: String(url), init })
      const body = replies.shift()
      return new Response(typeof body === 'string' ? body : JSON.stringify(body))
    }) as typeof fetch)
    await client.openNotes(session)
    expect(replies).toHaveLength(0)
    expect(calls.some(call => call.url.includes('accounts.nintendo.com') || call.url.endsWith('/Account/Login'))).toBe(false)
    expect(session.notes).toMatchObject({ value: 'new-web-token', accountId: 'account-a' })
    expect(session.notes!.expiresAt).toBeGreaterThan(Date.now())
    for (const call of calls.filter(call => call.url.includes('fancy.org.uk')))
      expect(call.init?.headers).toHaveProperty('User-Agent', expect.stringContaining('botw-totk-tracker/'))
  })

  it('keeps the long-lived session token away from the authentication helper', async () => {
    const calls: { url: string, init?: RequestInit }[] = []
    const responses = [
      { access_token: 'short-lived-na-token', id_token: 'short-lived-id-token' },
      { id: 'owned-user', nickname: 'Link', country: 'JP', language: 'en-US' },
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
    await client.openNotes({ id: 'owned-user', nickname: 'Link', token: 'long-lived-session-secret', helperConsent: true })
    expect(responses).toHaveLength(0)
    for (const call of calls.filter(call => call.url.includes('fancy.org.uk')))
      expect(String(call.init?.body)).not.toContain('long-lived-session-secret')
    expect(calls.at(-1)?.init).toMatchObject({ credentials: 'include', headers: { 'x-gamewebtoken': 'short-lived-game-token' } })
  })

  it('rejects helper metadata redirecting credential exchange to another origin', async () => {
    const replies = [{ access_token: 'a', id_token: 'i' }, { id: 'u', nickname: 'Link', country: 'JP', language: 'en-US' }, { token_endpoint: 'https://attacker.test/token' }]
    const urls: string[] = []
    const client = createNintendoClient('registered-client', undefined, (async (url) => {
      urls.push(String(url))
      return new Response(JSON.stringify(replies.shift()))
    }) as typeof fetch)
    await expect(client.openNotes({ id: 'u', nickname: 'Link', token: 'secret', helperConsent: true })).rejects.toThrow('helper-unavailable')
    expect(urls.some(url => url.includes('attacker.test'))).toBe(false)
  })
})
