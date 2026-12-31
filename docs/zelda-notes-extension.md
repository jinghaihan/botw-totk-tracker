# Zelda Notes browser transport

This development extension connects the website to each signed-in user's BOTW and TOTK
Zelda Notes data. Credentials stay in the extension. The website binds a local
profile to an account and explicitly maps and merges its official progress.
The extension has no popup or settings screen of its own.

## Build and load

Run `pnpm extension:build`. Load `.local/zelda-notes-extension` using **Load
unpacked** at `chrome://extensions` with Developer mode enabled. A portable ZIP
is also written to `.local/zelda-notes-extension.zip`. Keep the extracted folder
in place. Rebuild and reload the extension after changing it. On installation
or update, the extension uses Chrome's scripting permission to attach its bridge
to already-open tracker tabs. Select **Check again** in Settings without reloading
the website. If detection still fails, check that the extension is enabled and
has site access, then reload the page.

The website's settings page offers this ZIP with a short purpose and installation
description. Netlify and CI run `pnpm extension:build` before the website build,
which copies `public/downloads/zelda-notes-extension.zip` into
`dist/downloads/zelda-notes-extension.zip`. The archive is gitignored; ordinary
`pnpm dev` and `pnpm build` do not generate it. Downloading it does not sign in or
change progress.

The website origins are restricted to
`https://botw-totk-tracker.netlify.app` and HTTP development servers on `localhost`
or `127.0.0.1` (including Vite's default and fallback ports). An unrelated site,
subdomain or iframe cannot use the bridge.

Version 0.2.0 adds TOTK. To update, replace the files in the existing extension
folder, then reload the extension in Chrome. Keep the same folder to preserve
the extension identity. Older builds can still sync BOTW. The website checks
`supportsTotk` before requesting TOTK progress.

## One-time project authentication configuration

The Nintendo Switch app authentication flow uses the public nxapi authentication
helper. Builds use this project's registered public client ID with scopes
`ca:gf ca:er ca:dr`. No client secret is embedded or requested. Forks can register
their own public client at <https://nxapi-auth.fancy.org.uk/oauth/clients>.

To override the public project ID, set `NXAPI_AUTH_CLIENT_ID` when building
or put this in the ignored local file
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
const { accounts } = await window.zeldaNotes.status()
const snapshot = await window.zeldaNotes.readProgress({ accountId: accounts[0].id, game: 'totk' })
await window.zeldaNotes.logout({ accountId: accounts[0].id })
```

`login` starts the interactive flow; it does not wait for the user to finish.
Status reports `configured`, `authenticated`, `authenticating`, an `accounts`
list containing only stable Nintendo account IDs and nicknames, and an optional
sanitized error code. Signing in upserts that account without removing the others;
logout removes only the selected account and clears the shared Notes cookie.
Authorization attempts expire after ten minutes and are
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
mode `normal` for TOTK and `unknown` for BOTW. Omitting the game selects BOTW. The transport never writes local progress. Explicit website sync
updates only comparable mapped points in the selected, linked profile,
preserving its local save, hero path and unrelated manual marks. Completed quests
can check their shared task records; incomplete quests never clear manual checks.
Shrine visits update a separate discovery field without changing completion or
chest marks. Discovered shrines use amber icons; completed shrines use blue.
Sync checks current local progress before writing. Regressions in comparable records
open a conflict dialog; all conflicts default to keeping local progress. Only selected
entries adopt official records, and closing the dialog cancels the sync without
changing progress or its sync timestamp. Shrine discovery and clearance remain
distinct, and unfinished quests do not contradict accepted tasks. Confirmation
rechecks current progress in the same transaction as the write.

Syncing updates the profile's sync timestamp and refreshes the app only after the database transaction commits.

## Credential and transport boundaries

Only the extension background owns account credentials. Storage access is
restricted to trusted extension contexts. The browser's cookie jar owns the
Notes cookie. The content script and website receive only validated progress or
status/error responses. Requests cannot provide arbitrary URLs or credentials.
Cookie/HTML/token contents are never logged or included in error messages.
Each cookie fingerprint is bound to its account session. A cookie left by a
different account triggers service authorization using the selected account's
session token. A cookie changed during the read invalidates its result. Signing
in again clears the previous Notes cookie. Reload older development builds and
sign in again to populate the new account-specific credential records.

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
