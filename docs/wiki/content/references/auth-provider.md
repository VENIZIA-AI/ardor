---
title: Auth provider
description: DefaultAuthProvider and DefaultAuthService (sign-in contract, storage keys, options, hooks, session hooks, guest apps, and no-sign-in apps).
---

# Auth provider

`DefaultAuthProvider` connects react-admin authentication to your backend through the REST data provider, storing tokens, identity, and roles in `localStorage` via `DefaultAuthService`. `BaseArdorApplication` binds all three defaults; your app binds only the options:

```ts
import {
  configuration,
  CoreBindings,
  type IRestDataProviderOptions,
  provide,
  type TAuthProviderOptions,
} from '@venizia/ardor';

@configuration()
export class AuthConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: 'https://api.example.com', noAuth: { paths: ['/auth/sign-in'] } };
  }

  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  authProviderOptions(): TAuthProviderOptions {
    return {
      use: true,
      paths: { signIn: '/auth/sign-in', checkAuth: '/auth/whoami', afterLogin: '/' },
    };
  }
}
```

To replace the provider, bind a subclass at `CoreBindings.DEFAULT_AUTH_PROVIDER` in `bindContext()` with `.toProvider(MyAuthProvider).setScope(BindingScopes.SINGLETON)`.

## Exports

| Export | Kind | Purpose |
| --- | --- | --- |
| `DefaultAuthProvider` | class | react-admin auth provider implementing `IAuthProvider` |
| `DefaultAuthService` | class | Manages auth tokens, identity, and permissions in `localStorage` |
| `TAuthProviderOptions` | type | `{ use: false }` or `{ use: true } & IAuthProviderOptions` |
| `IAuthProviderOptions` | interface | Route paths under `paths` |
| `IAuthProvider` / `TReactAdminAuthProvider` | interface / type | Extended (`getRoles`, `refreshToken`) and standard react-admin auth contracts |
| `ILoginParams` / `ISignInSession` | interface | Login form input and parsed session (`userId`, `token`, `roles`) |
| `SessionClearReasons`, `TSessionClearReason` | class, type | `logout`, `unauthorized`, `rejected`, `external` |
| `IAuthRejection` | interface | `redirectTo`, `logoutUser`, `message` |
| `LocalStorageKeys` | class | `KEY_AUTH_TOKEN`, `KEY_AUTH_IDENTITY`, `KEY_AUTH_PERMISSION` |
| `CoreBindings` | class | `DEFAULT_AUTH_PROVIDER`, `AUTH_PROVIDER_OPTIONS`, `DEFAULT_AUTH_SERVICE` |

## Options

`CoreBindings.AUTH_PROVIDER_OPTIONS` takes `TAuthProviderOptions`:

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `use` | `boolean` | required | `true` enables sign-in; `false` or unbound disables it |
| `paths` | `object` | `undefined` | Optional route settings |
| `paths.signIn` | `string` | `'/auth/sign-in'` | Route `login` POSTs credentials to |
| `paths.checkAuth` | `string` | not called | Route `checkAuth` GETs to validate the stored token |
| `paths.afterLogin` | `string \| false` | `'/'` | `redirectTo` after login (`false` keeps the page) |

Omitting `paths.checkAuth` accepts any stored token locally without a network request and starts session hooks for an unannounced stored session. `paths.afterLogin` sits inside `paths`, not at top level.

## The sign-in contract

- **Route:** `POST` to `paths.signIn` via `restDataProvider.send()`. Must also be listed in `noAuth.paths`.
- **Request body** (built by `buildSignInBody({ params })`):

```json
{
  "identifier": { "scheme": "username", "value": "alice" },
  "credential": { "scheme": "basic", "value": "secret123" }
}
```

- **Response** (parsed by `readSignInSession({ data })`):
  1. `{ userId: string | number, roles?: Array<string | { identifier?: string; name?: string }>, token: { value: string, type: string } }` (recommended).
  2. `{ token: string }` or `{ token: { value: string, type?: string } }` (`type` defaults to `'Bearer'`); `userId` comes from `userId` or `sub` JWT claims and `roles` from the `roles` claim.
  Missing token or `userId` throws and saves nothing.
- **Storage** (`DefaultAuthService.saveAuth()`):

| Key | Constant | Stored value |
| --- | --- | --- |
| `@app/auth/token` | `LocalStorageKeys.KEY_AUTH_TOKEN` | `JSON.stringify({ value, type, provider, userId })` |
| `@app/auth/identity` | `LocalStorageKeys.KEY_AUTH_IDENTITY` | `JSON.stringify({ userId, username, referenceId, provider })` |
| `@app/auth/permission` | `LocalStorageKeys.KEY_AUTH_PERMISSION` | `JSON.stringify(roles)` |

With `IApplicationInfo.id`, keys are scoped to `@app/auth/<id>/*` (see [Two applications on one origin](./binding-keys#two-applications-on-one-origin)). `username` defaults to `params.username ?? ''`; `provider` and `referenceId` default to `''`. Omitting `roles` keeps stored permissions untouched.

> [!WARNING]
> Browser-stored roles can be edited by the user. `getRoles` and `canAccess` only control UI visibility; the backend must enforce every permission on every request.

## Auth provider methods

`DefaultAuthProvider.value()` binds each method before handing it to react-admin:

| Method | Behavior and return value |
| --- | --- |
| `login(params)` | POSTs to `signInPath`, parses via `readSignInSession()`, calls `beforeSaveSession()` and `saveSession()`. Returns `{ ...response, redirectTo }` (`afterLoginPath`, default `'/'`, or `false`). |
| `logout(params)` | Clears the auth and store keys for this application. |
| `checkAuth(params)` | Checks the stored token and optionally sends a `GET` request to `paths.checkAuth`. |
| `getIdentity(params)` | Reads `authService.getUser()`, rejects if `userId` is missing. Returns `{ id: userId, userId, username, referenceId, provider }`. |
| `getPermissions(params)` | No-op returning `undefined`. |
| `getRoles(params)` | Returns `Promise<Set<string>>` from `authService.getRoles()` (UI only). |
| `refreshToken()` | Calls `restDataProvider.getNetworkService().refresh()`; returns `Promise<boolean>`. |
| `canAccess(params)` | Delegates to `CoreBindings.PERMISSION_PROVIDER` when bound; otherwise omitted so react-admin allows access. |

Notes for `logout` and `checkAuth`:

- `logout` calls `authService.cleanUp()` to clear `keys.prefixes.auth`. Without an application `id`, keys of applications that have one are kept.
- `logout` also calls `clearStoredData()` to sweep `keys.prefixes.store` in `localStorage` and `sessionStorage`.
- When `checkAuth` finds no token or no data, it runs `onSessionCleared` and rejects with `unauthenticatedRejection({ reason: 'rejected' })`. ra-core then calls `logout` to clear the stored keys.
- `checkAuth` does not sign anyone out while another tab is switching users.
- Errors from `paths.checkAuth` are rethrown unchanged, except `SESSION_CHANGED_CODE`. That error resolves when a session is stored now or another tab is switching users.

### checkError(params)

Reads status from `params.status` (`HttpError`) or `params.statusCode` (`ApplicationError`):

- **401:** Rejects with `unauthenticatedRejection({ reason: 'unauthorized' })` (default `{ redirectTo: loginPagePath }`) and clears the session (`cleanUp()` + `clearStoredData()`) unless the rejection sets `logoutUser: false`.
- **403:** Rejects with `{ redirectTo: unauthorizedPagePath, logoutUser: false }`.
- **Other statuses and `SESSION_CHANGED_CODE`:** Resolves unchanged. A bare 401 without `SESSION_CHANGED_CODE` still ends the session.

## Overridable hooks

### Path and timeout getters

| Property | Default | Purpose |
| --- | --- | --- |
| `signInPath` | `paths.signIn ?? '/auth/sign-in'` | API route for sign-in |
| `afterLoginPath` | `paths.afterLogin ?? '/'` | Redirect after login |
| `loginPagePath` | `'/login'` | Redirect on 401 or auth failure |
| `unauthorizedPagePath` | `'/access-denied'` | Redirect on 403 (`ArdorApplication` mounts `accessDenied` here) |
| `sessionHookTimeout` | `10000` | Max ms before a session hook logs a timeout and execution continues (must be `> 0` and `<= 2147483647`) |

### Overridable methods

- `buildSignInBody({ params }) => unknown`: builds the sign-in request payload.
- `readSignInSession({ data }) => ISignInSession`: parses the response or JWT claims.
- `decodeJwtClaims({ jwt }) => Record<string, unknown> | undefined`: base64-decodes JWT payload without verifying signature.
- `readRoleNames({ roles }) => Array<string>`: extracts strings or `identifier` / `name`.
- `resolveUsername({ params }) => string`: defaults to `params?.username ?? ''`.
- `beforeSaveSession({ session, params }) => Promise<void>`: throwing rejects login and saves nothing.
- `saveSession({ session, username }) => void`: calls `authService.saveAuth(...)`.
- `unauthenticatedRejection({ reason }) => IAuthRejection`: defaults to `{ redirectTo: this.loginPagePath }`.
- `onSessionStarted({ token, user }) => void | Promise<void>`: runs on session start or token change.
- `onSessionCleared({ reason }) => void | Promise<void>`: runs when an announced session ends.

## Session hooks

Override `onSessionStarted` and `onSessionCleared` to keep sockets or per-user caches in step with auth:

```ts
import {
  DefaultAuthProvider,
  type IAuthTokenRecord,
  type IStoredAuthUser,
  type TSessionClearReason,
} from '@venizia/ardor';

declare const socket: {
  connect(opts: { token: string }): Promise<void>;
  disconnect(opts: { reason: string }): void;
};

export class SocketAuthProvider extends DefaultAuthProvider {
  protected override async onSessionStarted(opts: { token: IAuthTokenRecord; user: IStoredAuthUser }): Promise<void> {
    await socket.connect({ token: opts.token.value });
  }

  protected override onSessionCleared(opts: { reason: TSessionClearReason }): void {
    socket.disconnect({ reason: opts.reason });
  }
}
```

- **When they fire:** `onSessionStarted` runs after `login`, first `checkAuth` of a stored session, or a `saveAuth` with a new token (such as refresh). `onSessionCleared` runs after `logout`, 401 in `checkError`, rejected `checkAuth`, external `cleanUp`, or cross-tab sign-out/clear (`reason: 'external'`). Repeated checks or identical tokens stay silent.
- **Arguments:** `token` (`value`, `type`), `user` (`userId`, `username`, `referenceId`, `provider`, or `{ userId, username }` without store), `reason` (`SessionClearReasons.LOGOUT | UNAUTHORIZED | REJECTED | EXTERNAL`).
- **Order and concurrency:** `logout` and 401 clear storage before calling the hook; rejected `checkAuth` does not clear storage itself. Hooks are awaited in order before the provider call settles.
- **Failures and timeouts:** Thrown/rejected hooks are logged and ignored. Hooks that exceed `sessionHookTimeout` are logged and allowed to run in the background while the next hook may start (put your own timeout on `connect`).
- **Invalid `sessionHookTimeout`:** `sessionHookTimeout` must be above `0` and at most `2147483647`. Any other value stops startup.
- **Do not call provider methods inside a hook.** Calling `this.logout()` or `this.refreshToken()` queues behind the hook until `sessionHookTimeout`.
- **Other tabs:** Signing out in another tab ends the session in this tab too.
- **Direct storage writes:** A direct `localStorage` write in the same tab does not fire session hooks.
- **Manual instances:** Call `dispose()` on any provider you create and discard yourself.

## Guest apps

Override `unauthenticatedRejection` so a 401 does not log the user out or redirect:

```ts
import { DefaultAuthProvider, type IAuthRejection, SessionClearReasons, type TSessionClearReason } from '@venizia/ardor';

export class GuestAuthProvider extends DefaultAuthProvider {
  protected override unauthenticatedRejection(opts: { reason: TSessionClearReason }): IAuthRejection {
    return opts.reason === SessionClearReasons.UNAUTHORIZED
      ? { logoutUser: false, message: false }
      : { redirectTo: false, message: false };
  }
}
```

| Rejects | Value | Effect in ra-core |
| --- | --- | --- |
| `checkAuth` | `redirectTo: false` | No redirect after logout |
| `checkAuth` | `message: false` | No notification |
| `checkError` (401) | `logoutUser: false` | Skips `logout`; redirects only if `redirectTo` is set |
| `checkError` (401) | `message: false` | No "not authorized" notification |

`{ message: false }` alone still redirects to `/login`. With `logoutUser: false`, the revoked token stays stored and keeps going out on every request, so clear or replace it yourself (for example in `onAuthFailure`).

## An application with no sign-in

Bind `AUTH_PROVIDER_OPTIONS` to `{ use: false }` (or leave it unbound) and set `noAuth: { regex: /./ }` on `IRestDataProviderOptions`. Binding a custom `DEFAULT_AUTH_PROVIDER` without `AUTH_PROVIDER_OPTIONS` fails at start. Routes with `access` fail at mount; see [who can open a custom route](./permission#who-can-open-a-custom-route).

```ts
import { configuration, CoreBindings, type IRestDataProviderOptions, provide, type TAuthProviderOptions } from '@venizia/ardor';

@configuration()
export class PublicConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: 'https://api.example.com', noAuth: { regex: /./ } };
  }

  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  authProviderOptions(): TAuthProviderOptions {
    return { use: false };
  }
}
```

## Related

- [Add sign-in](../guides/tutorials/add-sign-in): step-by-step tutorial
- [Auth recovery](../best-practices/auth-recovery): token refresh and 401 recovery
- [Permission provider](./permission): role-based access control
- [REST data provider](./data-provider): options and data fetching
