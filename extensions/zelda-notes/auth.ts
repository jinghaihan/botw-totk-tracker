import type { GameId } from '../../src/domain/game'
import { NotesConnectionError } from '../../src/domain/zelda-notes-protocol'

export const accountClient = '71b963c1b7b6d119'
export const accountCallback = `npf${accountClient}://auth`
export const notesOrigin = 'https://api.lp1.87abc152.srv.nintendo.net'
const helperOrigin = 'https://nxapi-znca-api.fancy.org.uk'
const helperAuthOrigin = 'https://nxapi-auth.fancy.org.uk'
const coralOrigin = 'https://api-lp1.znc.srv.nintendo.net'
const applicationVersion = '3.6.0'
const compatibility = 'd8fAZDPzwimzQ7c6'
declare const __PROJECT_VERSION__: string
const projectAgent = `botw-totk-tracker/${typeof __PROJECT_VERSION__ === 'string' ? __PROJECT_VERSION__ : 'development'} (+https://github.com/jinghaihan/botw-totk-tracker/issues)`

interface NintendoUser { id: string, nickname: string, country: string, language: string }
interface SessionCredentials {
  token: string
  helperConsent: true
  account?: { accessToken: string, idToken: string, expiresAt: number, user: NintendoUser }
}
export interface AccountSession extends SessionCredentials {
  id: string
  nickname: string
  notesCookieHash?: string
  coral?: { value: string, userId: string, expiresAt: number }
  notes?: { value: string, accountId: string, expiresAt: number, country: string, language: string }
}
export interface PendingLogin { state: string, verifier: string, tabId: number, expires: number }
const base64 = (data: Uint8Array) => btoa(Array.from(data, byte => String.fromCharCode(byte)).join(''))
const unbase64 = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const random = () => base64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export async function createLogin() {
  const verifier = random()
  const state = random()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  const challenge = base64(hash).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const params = new URLSearchParams({
    client_id: accountClient,
    redirect_uri: accountCallback,
    scope: 'openid user user.birthday user.screenName',
    response_type: 'session_token_code',
    session_token_code_challenge: challenge,
    session_token_code_challenge_method: 'S256',
    state,
    theme: 'login_form',
  })
  return { url: `https://accounts.nintendo.com/connect/1.0.0/authorize?${params}`, state, verifier }
}

export function readLoginCallback(url: string, tabId: number, pending: PendingLogin, now = Date.now()) {
  const parsed = new URL(url)
  if (parsed.origin !== 'null' || parsed.protocol !== `npf${accountClient}:` || parsed.hostname !== 'auth' || parsed.pathname || parsed.search || tabId !== pending.tabId)
    throw new NotesConnectionError('invalid-callback')
  if (now >= pending.expires)
    throw new NotesConnectionError('login-expired')
  const params = new URLSearchParams(parsed.hash.slice(1))
  if (params.get('state') !== pending.state)
    throw new NotesConnectionError('invalid-callback')
  if (params.has('error'))
    throw new NotesConnectionError('login-cancelled')
  const code = params.get('session_token_code')
  if (!code || code.length > 4096)
    throw new NotesConnectionError('invalid-callback')
  return code
}

export function createNintendoClient(clientId: string, signal?: AbortSignal, fetcher: typeof fetch = fetch) {
  // Origins are fixed: neither the website nor a server response can select a
  // credential-bearing request destination.
  async function send(url: string, init: RequestInit = {}) {
    const origin = new URL(url).origin
    if (![notesOrigin, helperOrigin, helperAuthOrigin, coralOrigin, 'https://accounts.nintendo.com', 'https://api.accounts.nintendo.com'].includes(origin))
      throw new NotesConnectionError('auth-error')
    try {
      if (origin === helperOrigin || origin === helperAuthOrigin)
        init = { ...init, headers: { ...init.headers, 'User-Agent': projectAgent } }
      const response = await fetcher(url, { ...init, cache: 'no-store', redirect: init.redirect ?? 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25_000)]) : AbortSignal.timeout(25_000) })
      const notesRedirect = origin === notesOrigin && init.redirect === 'manual' && response.type === 'opaqueredirect'
      if (!response.ok && !notesRedirect)
        throw new NotesConnectionError(origin === helperOrigin || origin === helperAuthOrigin ? 'helper-unavailable' : origin === notesOrigin ? 'notes-unavailable' : 'auth-error')
      return response
    }
    catch (error) {
      if (error instanceof NotesConnectionError)
        throw error
      throw new NotesConnectionError(signal?.aborted ? 'login-cancelled' : 'network-error')
    }
  }
  async function json(url: string, init?: RequestInit): Promise<any> {
    try {
      return await (await send(url, init)).json()
    }
    catch (error) {
      if (error instanceof NotesConnectionError)
        throw error
      throw new NotesConnectionError('auth-error')
    }
  }
  const post = (url: string, data: unknown, headers: Record<string, string> = {}) => json(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', ...headers }, body: JSON.stringify(data) })

  async function exchangeCode(code: string, verifier: string): Promise<AccountSession> {
    const result = await json('https://accounts.nintendo.com/connect/1.0.0/api/session_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
      body: new URLSearchParams({ client_id: accountClient, session_token_code: code, session_token_code_verifier: verifier }),
    })
    if (typeof result.session_token !== 'string' || !result.session_token)
      throw new NotesConnectionError('auth-error')
    const session: SessionCredentials = { token: result.session_token, helperConsent: true }
    const { user } = await accountDetails(session)
    return { ...session, id: user.id, nickname: user.nickname }
  }

  function expiresAt(seconds: unknown) {
    return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? Date.now() + seconds * 1000 : 0
  }

  async function accountDetails(session: SessionCredentials) {
    const cached = session.account
    if (cached && cached.expiresAt > Date.now())
      return { tokens: { access_token: cached.accessToken, id_token: cached.idToken }, user: cached.user }
    const tokens = await post('https://accounts.nintendo.com/connect/1.0.0/api/token', {
      client_id: accountClient,
      session_token: session.token,
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer-session-token',
    })
    if (typeof tokens.access_token !== 'string' || typeof tokens.id_token !== 'string')
      throw new NotesConnectionError('auth-error')
    const user = await json('https://api.accounts.nintendo.com/2.0.0/users/me', { headers: { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/json' } })
    if (typeof user.id !== 'string' || !user.id || user.id.length > 256 || typeof user.nickname !== 'string' || !user.nickname.trim() || user.nickname.length > 256 || typeof user.country !== 'string' || typeof user.language !== 'string')
      throw new NotesConnectionError('auth-error')
    session.account = { accessToken: tokens.access_token, idToken: tokens.id_token, expiresAt: expiresAt(tokens.expires_in), user: { id: user.id, nickname: user.nickname, country: user.country, language: user.language } }
    return { tokens, user: session.account.user }
  }

  async function openNotes(session: AccountSession) {
    if (!clientId)
      throw new NotesConnectionError('client-not-configured')
    if (!session.helperConsent)
      throw new NotesConnectionError('consent-required')
    const grant = session.notes?.accountId === session.id && session.notes.expiresAt > Date.now() ? session.notes : await issueNotesToken(session)
    const query = new URLSearchParams({ lang: grant.language, na_country: grant.country, na_lang: grant.language })
    // Let Chrome's cookie jar receive Set-Cookie; never send it to the website.
    await send(`${notesOrigin}/?${query}`, {
      credentials: 'include',
      redirect: 'manual',
      headers: {
        'x-gamewebtoken': grant.value,
        'x-appplatform': 'android',
        'x-appcolorscheme': 'DARK',
        'x-nso-internal-manual-redirect': '1',
        'X-NACountry': grant.country,
        'Accept-Language': grant.language,
      },
    })
  }

  async function issueNotesToken(session: AccountSession) {
    const { tokens, user } = await accountDetails(session)
    if (user.id !== session.id)
      throw new NotesConnectionError('auth-error')

    // Use the helper's documented public-client authentication. No client secret
    // or another application's client identity is bundled into the extension.
    const metadata = await json(`${helperAuthOrigin}/.well-known/oauth-authorization-server`)
    const endpoint = new URL(String(metadata.token_endpoint))
    if (endpoint.origin !== helperAuthOrigin)
      throw new NotesConnectionError('helper-unavailable')
    const helperToken = await json(endpoint.href, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
      body: new URLSearchParams({ client_id: clientId, grant_type: 'client_credentials', scope: 'ca:gf ca:er ca:dr' }),
    })
    if (typeof helperToken.access_token !== 'string')
      throw new NotesConnectionError('helper-unavailable')
    const helperHeaders = {
      'Authorization': `Bearer ${helperToken.access_token}`,
      'X-znca-Platform': 'Android',
      'X-znca-Version': applicationVersion,
      'X-znca-Client-Version': compatibility,
    }
    const coralHeaders = {
      'X-Platform': 'Android',
      'X-ProductVersion': applicationVersion,
      'Content-Type': 'application/octet-stream',
      'Accept': 'application/octet-stream,application/json',
    }
    async function serviceToken(path: string, token: string, method: '1' | '2', parameter: Record<string, unknown>, ids: Record<string, string>) {
      const encrypted = await post(`${helperOrigin}/api/znca/f`, {
        hash_method: method,
        token,
        ...ids,
        encrypt_token_request: { url: coralOrigin + path, parameter },
      }, helperHeaders)
      if (typeof encrypted.encrypted_token_request !== 'string')
        throw new NotesConnectionError('helper-unavailable')
      const response = await send(coralOrigin + path, {
        method: 'POST',
        headers: { ...coralHeaders, ...(method === '2' ? { Authorization: `Bearer ${token}` } : {}) },
        body: unbase64(encrypted.encrypted_token_request),
      })
      const payload = new Uint8Array(await response.arrayBuffer())
      if (payload.length > 1024 * 1024)
        throw new NotesConnectionError('auth-error')
      const decrypted = await send(`${helperOrigin}/api/znca/decrypt-response`, {
        method: 'POST',
        headers: { ...helperHeaders, 'Content-Type': 'application/json', 'Accept': 'text/plain' },
        body: JSON.stringify({ data: base64(payload) }),
      })
      let result
      try {
        result = JSON.parse(await decrypted.text())
      }
      catch { throw new NotesConnectionError('auth-error') }
      if (result.status !== 0 || !result.result)
        throw new NotesConnectionError('auth-error')
      return result.result
    }
    let coral = session.coral
    if (!coral || coral.expiresAt <= Date.now()) {
      const account = await serviceToken('/v4/Account/Login', tokens.id_token, '1', {
        naIdToken: tokens.id_token,
        language: user.language,
        timestamp: 0,
        requestId: '',
        f: '',
      }, { na_id: user.id })
      if (typeof account.webApiServerCredential?.accessToken !== 'string' || account.user?.id === undefined)
        throw new NotesConnectionError('auth-error')
      coral = { value: account.webApiServerCredential.accessToken, userId: String(account.user.id), expiresAt: expiresAt(account.webApiServerCredential.expiresIn) }
      session.coral = coral
    }
    const game = await serviceToken('/v4/Game/GetWebServiceToken', coral.value, '2', {
      id: 5935781783175168,
      registrationToken: '',
      f: '',
      requestId: '',
      timestamp: 0,
    }, { na_id: user.id, coral_user_id: coral.userId })
    if (typeof game.accessToken !== 'string')
      throw new NotesConnectionError('auth-error')
    session.notes = { value: game.accessToken, accountId: session.id, expiresAt: expiresAt(game.expiresIn), country: user.country, language: user.language }
    return session.notes
  }

  async function readPage(game: GameId = 'botw') {
    const response = await send(`${notesOrigin}/${game}/complete-guide`, { credentials: 'include', headers: { Accept: 'text/html' } })
    const reader = response.body?.getReader()
    if (!reader)
      throw new NotesConnectionError('notes-unavailable')
    let size = 0
    const parts: Uint8Array[] = []
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done)
          break
        size += value.length
        if (size > 8 * 1024 * 1024)
          throw new NotesConnectionError('invalid-progress')
        parts.push(value)
      }
    }
    finally { await reader.cancel().catch(() => {}) }
    const bytes = new Uint8Array(size)
    let at = 0
    for (const part of parts) {
      bytes.set(part, at)
      at += part.length
    }
    return new TextDecoder().decode(bytes)
  }
  return { exchangeCode, openNotes, readPage }
}
