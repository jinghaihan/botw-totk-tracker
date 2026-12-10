# Zelda Notes browser transport

This development extension connects the website to the signed-in user's BOTW
Zelda Notes data. This increment stops at receiving a validated snapshot in the
website. It has no popup, settings screen, results display, mapping invocation,
profile mutation, checkbox updates, or shrine-discovery state.

## Build and load

Run `pnpm extension:build`. Load `.local/zelda-notes-extension` using **Load
unpacked** at `chrome://extensions` with Developer mode enabled. A portable ZIP
is also written to `.local/zelda-notes-extension.zip`. Keep the extracted folder
in place. Rebuild and reload the extension after changing it, then refresh the
website so its content script is re-injected.

The website's import dialog offers this ZIP with a short purpose and installation
description. Both `pnpm dev` and `pnpm build` generate the archive in
`public/downloads/zelda-notes-extension.zip`; the generated file is gitignored and
is included in the static website build. Downloading it does not sign in or
change progress.

The website origins are restricted to
`https://botw-totk-tracker.netlify.app` and the local development server on port
5180 (`pnpm dev --host 127.0.0.1 --port 5180 --strictPort`). An unrelated site,
subdomain, iframe, or different localhost port cannot use the bridge.

## One-time project authentication configuration

The Nintendo Switch app authentication flow uses the public nxapi authentication
helper. Register this project's own **public** client at
<https://nxapi-auth.fancy.org.uk/oauth/clients>, configure its project information,
and enable scopes `ca:gf ca:er ca:dr`. No client secret is embedded or requested.

Set `NXAPI_AUTH_CLIENT_ID` when building, or put this in the ignored file
`.local/zelda-notes-extension.config.json`:

```json
{ "nxapiClientId": "YOUR_REGISTERED_PUBLIC_CLIENT_ID" }
```

The build can produce a transport-only artifact without a client ID, but its
status reports `configured: false` and starting a new login fails with
`client-not-configured`. Do not distribute that artifact as a working login.
Configuration is a maintainer task; individual users do not register clients.

## Website API

`window.zeldaNotes` is installed when the application starts. It exposes four
Promise-based operations:

```ts
await window.zeldaNotes.status()
await window.zeldaNotes.login({ allowAuthenticationHelper: true })
// Login opens Nintendo's official page. Check status after authorization.
await window.zeldaNotes.status()
const snapshot = await window.zeldaNotes.readProgress()
await window.zeldaNotes.logout()
```

`login` starts the interactive flow; it does not wait for the user to finish.
Status reports `configured`, `authenticated`, `authenticating`, and an optional
sanitized error code. Authorization attempts expire after ten minutes and are
bound to their tab, random state, and PKCE verifier. Closing the tab cancels the
attempt. Navigation events may be delivered more than once; a callback is
consumed only once. If an account authorization expires, log in again.

Callers must explain the helper disclosure and obtain consent before passing
`allowAuthenticationHelper: true`. The helper receives the Nintendo Account ID,
short-lived account/service tokens, and encrypted Nintendo protocol messages.
Nintendo passwords and the long-lived account session token are not sent to the
helper. This dependency does not disappear merely because requests run in an
extension. The helper is a third-party service; it is not operated by Nintendo
or this project.

`readProgress` obtains the last server-synchronized snapshot; this is not a live
console/SSE connection. It returns the existing `ZeldaNotesSnapshot` shape with
mode `unknown`. No UI or progress writes are triggered. The website can call
the existing mapping utilities later, but the transport does not do so.

## Credential and transport boundaries

Only the extension background owns account credentials. Storage access is
restricted to trusted extension contexts. The browser's cookie jar owns the
Notes cookie. The content script and website receive only validated progress or
status/error responses. Requests cannot provide arbitrary URLs or credentials.
Cookie/HTML/token contents are never logged or included in error messages.
The cookie fingerprint is bound to the extension's account session. A cookie
left by a different account triggers fresh service authorization rather than
returning that account's data. Signing in again clears the previous Notes cookie.

The decoder reads JSON and length-prefixed byte rows from the authenticated
page's React Flight payload, without executing downloaded scripts. Missing,
ambiguous, oversized or incompatible data fails closed; it is never interpreted
as an empty playthrough. No progress is persisted by this transport.

## Upstream references

- [nxapi authentication documentation](https://github.com/samuelthomas2774/nxapi#nxapi-auth-authentication)
- [nxapi helper authentication API](https://github.com/samuelthomas2774/nxapi-znca-api/blob/docs/docs/api-auth.md)
- [Chrome cross-origin requests](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests)

The transport is an independently implemented client of those protocols. It does
not bundle nxapi, another application's authentication client identity, or its
source code.
