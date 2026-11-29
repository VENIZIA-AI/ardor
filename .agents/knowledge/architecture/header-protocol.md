---
type: Concept
title: Request header protocol
description: Documents the headers ARDOR's network request service attaches to outgoing HTTP calls, how each one is derived, and how list totals are read back.
resource: packages/kernel/src/common/constants.ts
tags: [headers, network-request, kernel, i18n, auth, tracing]
---

ARDOR's `DefaultNetworkRequestService` (in the kernel package) builds every outbound request with a consistent set of headers. These come from IGNIS's `HTTP.Headers` (`@venizia/ignis-helpers/common`), so the header names themselves are never hand-typed at call sites.

Header names are case-insensitive. The service keeps its headers in a `Headers` object and merges every source with IGNIS's `HttpHeaders.merge` (`@venizia/ignis-helpers/core`), which sets each entry in order, so a later source, or a later spelling of one name inside a source, REPLACES an earlier one: custom headers over the timezone pair, the per-request `x-request-*` headers over any custom header of the same name. A plain object spread kept `X-Request-Count` beside `x-request-count`, and `fetch` sent the two joined as `"1, 0"`, which no server parses; `new Headers({ ... })` joins two spellings the same way, so the service never builds one from a record. `removeHeaders({ keys })` deletes by name in any case. `setHeaders` and `removeHeaders` throw on a name that is not a valid header name.

## timezone and timezone-offset

Two headers report the client's time context on every request:

- `timezone` - the IANA zone name, computed once via `Intl.DateTimeFormat().resolvedOptions().timeZone` and stored as `App.TIMEZONE`.
- `timezone-offset` - the numeric UTC offset in hours, computed as `-(new Date().getTimezoneOffset() / 60)` and stored as `App.TIMEZONE_OFFSET`.

Both are computed once at module load (`App` class fields), not per request, so they reflect the browser's timezone at boot time.

## Authorization and x-auth-provider

When a call requires auth, the service asks its protected hook `resolveAuthToken()` - by default `authService.getAuth()` when the service has an `authService` (the keys of its application `id`), else the static `DefaultNetworkRequestService.readAuthTokenFromStorage()` (the unscoped key; `createAuthTokenReader({ id })` reads the key of an application `id`), both delegates of `AuthTokenStore.read()` (the one reader of the stored token, shared with `DefaultAuthService.getAuth()`), which reads `localStorage` under `LocalStorageKeys.KEY_AUTH_TOKEN` and answers `undefined` where there is no `localStorage` or the value does not parse. Overriding `resolveAuthToken()` is the one way to supply a token from somewhere else. It sends:

- `authorization: <type> <value>` where type defaults to `Bearer` if the stored token has no explicit type (`App.TOKEN_TYPE`).
- `x-auth-provider` - the provider name recorded alongside the token, letting the backend know which auth strategy issued it. It is omitted when the token names no provider, rather than sent as the string `undefined`.

If no valid token is found, the service throws a 401 error before the request is sent rather than sending an unauthenticated call. Paths that are exempt from this requirement are governed by the no-auth path logic - see [No-auth paths](/architecture/no-auth-paths.md) and [Auth recovery](/architecture/auth-recovery.md) for what happens when a token has expired mid-flight.

## x-request-channel

Identifies the client platform on every request so the backend can distinguish web traffic from other channels. It defaults to `RequestChannel.WEB` (`100_WEB`), the only channel currently defined, and is overridden by `IRestDataProviderOptions.requestTracingChannel` when that is a non-empty string.

## x-request-count and x-response-count

These two headers carry count semantics:

- `x-request-count` tells the backend whether to compute a total count alongside the data. Values come from `RequestCountData`: `DATA_ONLY` (`'0'`) returns just the list, `DATA_WITH_COUNT` (`'1'`) asks for both data and count.
- `x-response-count` is read back only for non-list request types: when the call did not ask for `DATA_WITH_COUNT`, its value is read by `NetworkResponseReader.parseCount` into the result's `count`; a missing header, or one that is not a non-negative whole number in digits (`12abc`, `1.5`, `-1`, `12, 12`), gives `count: undefined`. List totals never use it - they come from `content-range` (see below) - see [Data provider pipeline](/architecture/data-provider-pipeline.md).

## x-request-extra and x-response-extra

`x-request-extra` asks a route for list extras, built by IGNIS's `HttpExtraRequest.toHeader` from a `TExtraRequest`: `name`, `name(key,key)` for a group, `-name` to switch a default off, `-*` first to switch every default off. The data provider sends it only when the call asks (`meta.extra`); `getRequestProps({ extra })` adds it. `x-response-extra` marks a body that is `{ data, extra }` and names what was computed; without it the body is read as before. A cross-origin server must allow the first and expose the second.

## x-request-id

Every request is tagged with a tracing id under `x-request-id`. The id is built by the protected hook `buildRequestTracingId({ applicationInfo })`, by default `<applicationInfo.name>_<uuid>` - a fresh random v4-shaped id per request, prefixed with the application name, not derived from the request; a subclass of the service overrides it. The channel (`x-request-channel`) is data: `requestTracingChannel`, `web` unless configured. Either way logs and traces can be correlated end to end between client and backend without the client owning a stateful counter.

The id comes from `uuidV4()` in `@venizia/ignis-helpers/uuid`, which uses `crypto.randomUUID` where that exists and `crypto.getRandomValues` where it does not. `randomUUID` is secure-context-only, so on a plain-http origin such as `http://<lan-ip>` it is `undefined` - and because EVERY request carries this header, calling it directly used to throw before anything was sent: the whole app failed, not one call. The shared helper is the reason this is not solved twice; at 398 B gzip it also measured SMALLER than the local fallback it replaced.

## content-type by payload type

The `content-type` header is chosen from the request's declared `payload.type`, using `RequestBodyTypes`: `none`, `form-data`, `x-www-form-urlencoded`, `json`, or `binary`. `x-www-form-urlencoded` sets `application/x-www-form-urlencoded`. `form-data` sets no `content-type`, so `fetch` writes the multipart boundary itself. Every other case - `json`, `none`, `binary`, or no `payload.type` - sends `content-type: application/json`. How each body is encoded (a `binary` body goes as its bytes), and how the response `content-type` decides between JSON and a `Blob`, are in [Network layer](/architecture/network-layer.md).

## x-locale

The `x-locale` header carries the active UI locale. It is opt-in: nothing is sent until the application mounts `useRequestHeaderLocale`, which pushes react-admin's current locale through `setHeaders({ headers })` - see [i18n](/architecture/i18n.md) for the mechanism.

## setHeaders / removeHeaders

The network request service keeps its header set mutable at runtime: `setHeaders({ headers })` merges new key-value pairs into the internal `headers` object (through `HttpHeaders.merge`, so a name in another case replaces the stored one), and `removeHeaders({ keys })` strips specific keys out. This is how locale (and any static custom header) is updated after the service has already been constructed, without recreating the whole client. It cannot change `authorization` on an authenticated path: stored headers are spread first, then the computed `authorization` and `x-auth-provider` overwrite them. Update the token through the stored session, or override `resolveAuthToken()` to read it from elsewhere.

## content-range and totals

Responses use `content-range` in the `unit start-end/total` format (for example `items 0-9/42`). List totals (`getList`, `getManyReference`) come from this header alone, read with IGNIS `HttpResponseReader.parseContentRange`: `unit start-end/total` and the empty page `unit */total` give the total, and a missing or malformed header gives the number of returned rows. An unknown total (`items 0-9/*`), a bare number and an empty string are malformed; before 2026-10-10 the first and last parsed to `NaN` and the bare number to itself. No `pageInfo` is produced. `CountRestDataProvider` ignores both headers and takes `total` from the `count` field of the `/{resource}/count` response body. `content-disposition` marks a response as a file and carries its filename - see [Network layer](/architecture/network-layer.md) for how it is decoded.
