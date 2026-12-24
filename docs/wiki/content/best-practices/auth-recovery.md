---
title: No-auth paths and token recovery
description: Declaring no-auth endpoints, the one-refresh-one-retry 401 recovery contract, custom refreshToken hooks, and where tokens live.
---

# No-auth paths and token recovery

`noAuth.paths` and `noAuth.regex` list endpoints that legitimately run without a token. Do not use them to silence a `401`: authenticated routes rely on the recovery contract (one refresh per burst, one retry, then `onAuthFailure`).

## Why a missing token throws

On any non-no-auth path, `getRequestHeader({ resource })` calls `resolveAuthToken()` and throws `401` (`[dataProvider][getAuthHeader] Invalid auth token to fetch!`) **before sending** when no token exists. Declare the sign-in path (and any cookie-based refresh path) in `noAuth`.

## Declaring no-auth paths

`noAuth` is fixed at construction:

1. `noAuth.paths`: exact string match against `resource`.
2. `noAuth.regex`: tests against `resource` and `paths.join('/')` (`lastIndex` is reset before each test). String patterns compile with `new RegExp`; invalid strings are logged and dropped (never throws), so prefer `RegExp` literals.

Set `noAuth: { regex: /./ }` to send no token at all (an API with no sign-in); that also disables 401 recovery. For custom rules, override `protected isNoAuthPath({ resource, paths })`. Note that `getRequestHeader` passes only `{ resource }`, so regexes matching joined `paths` apply only where `paths` are passed (such as `AuthRecoveryHelper.canRecover`).

## The recovery contract

`IAuthRecoveryOptions` holds `{ refreshTokenPath?: string }`. Protected hooks on `DefaultNetworkRequestService`:

- `refreshToken(): Promise<boolean>`: return `true` after saving a new token, `false` when nothing can refresh, or throw when refresh failed.
- `onAuthFailure(): Promise<void>`: runs once when `refreshToken` threw.
- `refresh(): Promise<boolean>`: public entry point sharing one refresh per 401 burst per session key.

Guarantees:

- **Only when helpful.** `AuthRecoveryHelper.canRecover({ paths })` returns `false` for no-auth paths and paths holding `refreshTokenPath` as whole path segments (query and hash stripped). Without `refreshTokenPath` (or an auth service) and without an override, `refreshToken` resolves `false` and the `401` stands.
- **One refresh per burst, one retry.** Concurrent `401`s await the same refresh; `true` retries each once with the new token. No loop.
- **Same origin only.** A `401` from another origin than `baseURL` surfaces unchanged.
- **No stream retries.** A `ReadableStream` body cannot be sent twice and rejects; use `FormData`, `Blob`, or a string.
- **Contained failure.** A thrown `refreshToken` runs `onAuthFailure` once (errors inside `onAuthFailure` are logged and swallowed), resolves `refresh()` to `false`, and leaves the original `401`.

`refreshTokenPath` and `noAuth.paths` are separate guards: always set `refreshTokenPath` to prevent a refresh request from waiting on itself; add it to `noAuth.paths` only if the server identifies the session without the expired token (for example, by cookie).

## The default refresh

When `authRecovery.refreshTokenPath` is set and `CoreBindings.DEFAULT_AUTH_SERVICE` is bound, no subclass is needed. The default `refreshToken` POSTs to `refreshTokenPath` with no body and saves the new token through `authService`:

- **Request:** carries the expired token unless the path is in `noAuth.paths`.
- **Response shape:** reads `{ token: { value, type } }` or `{ token: '<jwt>' }`. Override `readRefreshedToken({ data })` for another shape.
- **Preserved fields:** stored `username`, `referenceId`, `provider`, and `roles` stay untouched. Session hooks run once after saving.
- **Failure:** a missing token throws, runs `onAuthFailure`, and leaves the `401`. If `onAuthFailure` signs the user out, `checkError` redirects to sign-in.
- **Custom store:** if `resolveAuthToken` reads a store other than `localStorage`, override `refreshToken` too.

### When the user changes during a refresh

- **Session changed in flight:** if the user signed out or another user signed in while the refresh ran, nothing is saved, `onAuthFailure` does not run, and the `401` stands.
- **Same user, newer token:** if another tab refreshed or the user signed in again, that token is kept and the request retries with it.
- **`401` after the user left:** rejects with `401` and `normalized.code` set to `SESSION_CHANGED_CODE` (same for `getDataSourceAuth` repositories).
- **Handling `SESSION_CHANGED_CODE`:** `DefaultAuthProvider.checkError` resolves for that code so the new session stays. Custom `checkError` overrides must do the same.
- **Re-check on user switch:** the session is checked again after refresh and after retry. The next user's `401` never waits for the previous user's refresh.

## Wiring a custom refresh

Subclass `DefaultNetworkRequestService` and `DefaultRestDataProvider` only when the default refresh does not fit (custom body, different response shape, or custom token store):

```ts
import {
  App,
  DefaultNetworkRequestService,
  DefaultRestDataProvider,
  type IResponseSchema,
  RequestTypes,
} from '@venizia/ardor';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';

const refreshAnswer: IResponseSchema<{ token: string }> = {
  parse: (data) => {
    if (typeof data !== 'object' || data === null || !('token' in data) || typeof data.token !== 'string') {
      throw getError({ message: '[refreshToken] the response carries no token' });
    }
    return { token: data.token };
  },
};

export class AppNetworkService extends DefaultNetworkRequestService {
  protected override async refreshToken(): Promise<boolean> {
    const { data } = await this.doRequest({
      schema: refreshAnswer,
      type: RequestTypes.SEND,
      method: HTTP.Methods.POST,
      paths: ['/auth/token/refresh'],
      headers: this.getRequestHeader({ resource: '/auth/token/refresh' }),
    });
    const user = this.authService?.getUser();
    if (!this.authService || user?.userId === undefined) return false;

    // Check that userId and token still match the pre-request session if users can switch while refreshing.
    this.authService.saveAuth({
      userId: user.userId,
      username: user.username,
      referenceId: user.referenceId,
      provider: user.provider,
      token: { value: data.token, type: App.TOKEN_TYPE },
    });
    return true;
  }

  protected override async onAuthFailure(): Promise<void> {
    // Runs even outside react-admin; checkError already calls cleanUp() on 401.
  }
}

export class AppRestDataProvider extends DefaultRestDataProvider {
  protected override createNetworkService() {
    return new AppNetworkService({
      name: 'app-network-service',
      baseURL: this.restDataProviderOptions.url,
      noAuth: this.restDataProviderOptions.noAuth,
      headers: this.restDataProviderOptions.headers,
      authRecovery: this.restDataProviderOptions.authRecovery,
      authService: this.authService,
      timeout: this.restDataProviderOptions.timeout, // without it, timeout has no effect
    });
  }
}
```

Bind `AppRestDataProvider` under `CoreBindings.DEFAULT_REST_DATA_PROVIDER` as a **singleton** (`.toProvider(AppRestDataProvider).setScope(BindingScopes.SINGLETON)` in `bindContext()`). Overriding `createNetworkService()` does nothing until it is bound there. `DefaultAuthProvider.refreshToken()` calls `restDataProvider.getNetworkService().refresh()`, so `useRefreshToken` and `401` bursts share one refresh.

## Where tokens live

> [!WARNING]
> Browser storage is not a security boundary. See [the sign-in contract](../references/auth-provider#the-sign-in-contract).

By default, `resolveAuthToken()` returns `authService.getAuth()`; without an auth service it reads `LocalStorageKeys.KEY_AUTH_TOKEN` (`{ value, type?, provider? }`, `type` defaulting to `Bearer`) via `AbstractNetworkRequestService.readAuthTokenFromStorage()` and returns `undefined` when missing or invalid JSON. The auth service scopes that key by `IApplicationInfo.id` when set; `readAuthTokenFromStorage()` only reads the unscoped key. Override `resolveAuthToken()` to read another store or keep tokens in memory.

Share credentials, headers, and refresh with an `HTTPDataSource` via `dataProvider.getDataSourceAuth()` (also sets `errorRootKey: 'error'`):

```ts
import { CoreBindings, datasource, type IDataProvider, inject } from '@venizia/ardor';
import { HTTPDataSource } from '@venizia/ardor/repository';

@datasource()
export class APIDataSource extends HTTPDataSource {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) dataProvider: IDataProvider,
  ) {
    super({ baseURL: '/api', ...dataProvider.getDataSourceAuth() });
  }
}
```

- **Must be a singleton:** A transient `bind().toProvider()` gives the datasource a separate network service and refresh state.
- **Aborts and timeouts:** Aborting one call never cancels a shared refresh; it rejects with `AbortError` (`checkError` ignores it). When `timeout` is set, the refresh request gets its own timeout.
- **One writer, one clearer:** Only `saveAuth` writes the token; only `cleanUp` (from `logout`, or `checkError` on `401` unless `logoutUser: false`) clears it.

## Common pitfalls

- **Returning `true` without saving a new token.** Retries with the expired token and fails with `401` again.
- **Overriding `refreshToken` on `DefaultAuthProvider`.** Put refresh logic on the network service so `401`s and `useRefreshToken` share it.
- **Storing tokens under a custom key.** Invisible to the default `resolveAuthToken()`.

## Related

- [Network](../references/network)
- [Auth provider](../references/auth-provider)
- [Services and repositories](./services)
