---
title: No-auth paths and token recovery
description: Declaring no-auth endpoints, the one-refresh-one-retry 401 recovery contract, custom refreshToken hooks, and where tokens live.
---

# No-auth paths and token recovery

`noAuth.paths` and `noAuth.regex` list endpoints that legitimately run without a token. Do not use them to silence a `401`: authenticated paths rely on the recovery contract (one refresh per burst, one retry, then `onAuthFailure`).

## Quick Reference

| Export | Kind | Role |
| --- | --- | --- |
| `DefaultNetworkRequestService` | class | Checks no-auth, attaches tokens, runs 401 recovery (`refreshToken`, `onAuthFailure`, `resolveAuthToken`, `isNoAuthPath`) |
| `DefaultRestDataProvider` | class | Override `createNetworkService()` to return your subclass |
| `INoAuthOptions` / `TNoAuthPathRegex` | interface / type | `paths` and `regex` (string, `RegExp`, or array of either) |
| `IAuthRecoveryOptions` | interface | `{ refreshTokenPath?: string }` |
| `DefaultAuthService` | class | `saveAuth`, `getAuth`, `getUser`, `cleanUp` |
| `LocalStorageKeys` | class | `KEY_AUTH_TOKEN` |

## Why a missing token throws

If a request is not a no-auth path, `getRequestHeader({ resource })` calls `getRequestAuthorizationHeader()`, which calls `resolveAuthToken()` and throws `401` (`[dataProvider][getAuthHeader] Invalid auth token to fetch!`) **before sending** when no token exists. The sign-in path (and any cookie-based refresh path) must therefore be declared as no-auth.

## Declaring no-auth paths

`noAuth` is fixed at construction (no setters). `isNoAuthPath({ resource, paths })` checks:

1. `noAuth.paths`: exact string match against `resource`.
2. `noAuth.regex`: tests each pattern against `resource` and `paths.join('/')`. String patterns use `new RegExp`; invalid strings are logged and dropped. `lastIndex` is reset before each test.

To send no token at all (an API with no sign-in), set `noAuth: { regex: /./ }`. That also turns off 401 recovery.

```ts
import { DefaultNetworkRequestService } from '@venizia/ardor';

export const requests = new DefaultNetworkRequestService({
  name: 'api',
  baseURL: 'https://api.example.com',
  noAuth: { paths: ['/auth/sign-in', '/auth/refresh'], regex: [/^\/public\//] },
});
```

For rules the lists cannot express, override `protected isNoAuthPath({ resource, paths })`. Note that `getRequestHeader` passes only `{ resource }`, so regexes matching joined `paths` apply only where `paths` are passed (such as `AuthRecoveryHelper.canRecover`).

## The recovery contract

`IAuthRecoveryOptions` holds `{ refreshTokenPath?: string }` (a request to this path never triggers a refresh). Protected hooks on `DefaultNetworkRequestService`:

- `refreshToken(): Promise<boolean>`: return `true` once refreshed, `false` when there is nothing to refresh, or throw when refresh failed.
- `onAuthFailure(): Promise<void>`: runs once when `refreshToken` threw.
- `refresh(): Promise<boolean>`: public entry point sharing one call per 401 burst.

Guarantees:

- **Only when helpful.** `AuthRecoveryHelper.canRecover({ paths })` returns `false` for no-auth paths and paths holding `refreshTokenPath` as whole path segments (query and hash stripped). Without `refreshTokenPath` (or an auth service) and without an override, `refreshToken` resolves `false` and the `401` stands.
- **One refresh per burst, one retry.** Concurrent `401`s await the same refresh; `true` retries each once with the new token. No loop.
- **Same origin only.** A `401` from another origin than `baseURL` surfaces unchanged.
- **No stream retries.** A `ReadableStream` body cannot be sent twice and rejects with a message saying so; use `FormData`, `Blob`, or a string.
- **Contained failure.** A thrown `refreshToken` runs `onAuthFailure` once, resolves `refresh()` to `false`, and surfaces the original `401`. Errors thrown by `onAuthFailure` are logged and swallowed.

`refreshTokenPath` and `noAuth.paths` are separate guards: always set `refreshTokenPath` to prevent refresh loops; add the refresh path to `noAuth.paths` only if the server identifies the session without the expired token (for example, by cookie).

## The default refresh

When `authRecovery.refreshTokenPath` is set and `CoreBindings.DEFAULT_AUTH_SERVICE` is bound, no subclass is needed. The default `refreshToken` POSTs to `refreshTokenPath` with no body and saves the new token through `authService`:

- **Request:** carries the expired token unless the path is in `noAuth.paths`.
- **Response shape:** reads `{ token: { value, type } }` or `{ token: '<jwt>' }`. Override `readRefreshedToken({ data })` for another shape.
- **Preserved fields:** stored `username`, `referenceId`, `provider`, and roles stay untouched. Session hooks run once after saving the new token.
- **Failure:** a missing token fails the refresh, runs `onAuthFailure`, and leaves the `401`. If `onAuthFailure` signs the user out, `checkError` redirects to sign-in.
- **Custom store:** if `resolveAuthToken` reads a store other than `localStorage`, override `refreshToken` too.

### When the user changes during a refresh

- **Session changed in flight:** if the user signed out or another user signed in while the refresh ran, nothing is saved, `onAuthFailure` does not run, and the `401` stands.
- **Same user, newer token:** if another tab refreshed or the user signed in again, that token is kept and the request retries with it.
- **`401` after the user left:** rejects with `401` and `normalized.code` set to `SESSION_CHANGED_CODE`. Repository `getDataSourceAuth` calls do the same.
- **Handling `SESSION_CHANGED_CODE`:** `DefaultAuthProvider.checkError` resolves for that code so the new session stays. Custom `checkError` overrides must do the same.
- **Re-check on user switch:** the session is checked again after refresh and after retry. The next user's `401` never waits for the previous user's refresh.

## Wiring the refresh

Write a subclass only when the default refresh does not fit (custom body, different response shape, or custom token store):

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import {
  App,
  DefaultNetworkRequestService,
  DefaultRestDataProvider,
  type IResponseSchema,
  RequestTypes,
} from '@venizia/ardor';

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

Bind `AppRestDataProvider` under `CoreBindings.DEFAULT_REST_DATA_PROVIDER` as a **singleton** (via `@provide` in a `@configuration()` class listed in `artifacts()`, or `.toProvider(AppRestDataProvider).setScope(BindingScopes.SINGLETON)` in `bindContext()`). `DefaultAuthProvider.refreshToken()` already calls `restDataProvider.getNetworkService().refresh()`, so `useRefreshToken` and `401` bursts share one refresh.

## Where tokens live

Browser storage is not a security boundary; see [the sign-in contract](../references/auth-provider#the-sign-in-contract).

By default, `resolveAuthToken()` returns `authService.getAuth()`; with no auth service it reads the `localStorage` key `LocalStorageKeys.KEY_AUTH_TOKEN` as `{ value, type?, provider? }` (`type` defaults to `Bearer`), and returns `undefined` when the value is missing or not valid JSON. The auth service scopes the key by the app `id` when one is set. Override `resolveAuthToken()` to read another store or keep the token in memory.

Share the token, headers, and refresh with an `HTTPDataSource` via `dataProvider.getDataSourceAuth()` (which also sets `errorRootKey: 'error'`):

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

- **Must be a singleton:** A bare `bind().toProvider()` without `.setScope(BindingScopes.SINGLETON)` is transient, giving the datasource a separate network service and refresh state.
- **Aborts and timeouts:** Aborting one call never cancels a shared refresh; the aborted call simply skips retry and rejects with `AbortError` (`checkError` ignores it). When `timeout` is set, the refresh request receives its own timeout.
- **One writer, one clearer:** Only `saveAuth` (from `login` or `refreshToken`) writes the token, and only `cleanUp` (from `logout` or `checkError` on `401` without `logoutUser: false`) clears it.

## Common pitfalls

- **Putting an authenticated route in `noAuth.paths` on `401`.** Hides expired tokens instead of refreshing them.
- **Omitting `paths.signIn` or `refreshTokenPath`.** Missing `signIn` fails with `Invalid auth token to fetch!`; missing `refreshTokenPath` prevents recovery or loops refreshes.
- **Returning `true` without saving a new token.** Retries with the expired token and fails with `401` again.
- **Overriding `refreshToken` on `DefaultAuthProvider`.** Put refresh logic on the network service so `401`s and `useRefreshToken` share it.
- **Invalid string in `noAuth.regex`.** Logged and silently dropped; prefer a `RegExp` literal.
- **Storing tokens under a custom key.** Invisible to the default `resolveAuthToken()`.
- **Forgetting to bind your `DefaultRestDataProvider` subclass.** Overriding `createNetworkService()` does nothing until it is bound at `CoreBindings.DEFAULT_REST_DATA_PROVIDER`.

## Related

- [Network](../references/network): `DefaultNetworkRequestService` and request helpers
- [Data provider](../references/data-provider): `createNetworkService()` and `IRestDataProviderOptions`
- [Auth provider](../references/auth-provider): `DefaultAuthProvider` and `IAuthProviderOptions`
- [Services and repositories](./services): calling APIs from services and repositories
