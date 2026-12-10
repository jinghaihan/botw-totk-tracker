import { NotesConnectionError } from '../../src/domain/zelda-notes-protocol'

export const accountClient = '71b963c1b7b6d119'
export const accountCallback = `npf${accountClient}://auth`
export const notesOrigin = 'https://api.lp1.87abc152.srv.nintendo.net'
const helperOrigin = 'https://nxapi-znca-api.fancy.org.uk'
const helperAuthOrigin = 'https://nxapi-auth.fancy.org.uk'
const coralOrigin = 'https://api-lp1.znc.srv.nintendo.net'
const applicationVersion = '3.5.0'
const compatibility = 'd8fAZDPzwimzQ7c6'

export interface AccountSession { token: string, helperConsent: true, notesCookieHash?: string }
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
      const response = await fetcher(url, { ...init, cache: 'no-store', redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25_000)]) : AbortSignal.timeout(25_000) })
      if (!response.ok)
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
    return { token: result.session_token, helperConsent: true }
  }

  async function openNotes(session: AccountSession) {
    if (!clientId)
      throw new NotesConnectionError('client-not-configured')
    if (!session.helperConsent)
      throw new NotesConnectionError('consent-required')
    const tokens = await post('https://accounts.nintendo.com/connect/1.0.0/api/token', {
      client_id: accountClient,
      session_token: session.token,
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer-session-token',
    })
    if (typeof tokens.access_token !== 'string' || typeof tokens.id_token !== 'string')
      throw new NotesConnectionError('auth-error')
    const user = await json('https://api.accounts.nintendo.com/2.0.0/users/me', { headers: { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/json' } })
    if (typeof user.id !== 'string' || typeof user.country !== 'string' || typeof user.language !== 'string')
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
    const account = await serviceToken('/v4/Account/Login', tokens.id_token, '1', {
      naIdToken: tokens.id_token,
      language: user.language,
      timestamp: 0,
      requestId: '',
      f: '',
    }, { na_id: user.id })
    if (typeof account.webApiServerCredential?.accessToken !== 'string' || account.user?.id === undefined)
      throw new NotesConnectionError('auth-error')
    const game = await serviceToken('/v4/Game/GetWebServiceToken', account.webApiServerCredential.accessToken, '2', {
      id: 5935781783175168,
      registrationToken: '',
      f: '',
      requestId: '',
      timestamp: 0,
    }, { na_id: user.id, coral_user_id: String(account.user.id) })
    if (typeof game.accessToken !== 'string')
      throw new NotesConnectionError('auth-error')
    // Let Chrome's cookie jar receive Set-Cookie; never send it to the website.
    const query = new URLSearchParams({ lang: user.language, na_country: user.country, na_lang: user.language })
    await send(`${notesOrigin}/?${query}`, {
      credentials: 'include',
      headers: {
        'x-gamewebtoken': game.accessToken,
        'x-appplatform': 'android',
        'x-appcolorscheme': 'DARK',
        'x-nso-internal-manual-redirect': '1',
        'X-NACountry': user.country,
        'Accept-Language': user.language,
      },
    })
  }

  async function readPage() {
    const response = await send(`${notesOrigin}/botw/complete-guide`, { credentials: 'include', headers: { Accept: 'text/html' } })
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
