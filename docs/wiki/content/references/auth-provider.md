---
title: Auth provider
description: DefaultAuthProvider and DefaultAuthService (the sign-in contract, storage keys, options, hooks, session hooks, method table, and an app with no sign-in).
---

# Auth provider

`DefaultAuthProvider` bridges react-admin authentication with the backend API through the REST data provider, storing authentication tokens, identity records, and role sets in `localStorage` via `DefaultAuthService`. `BaseArdorApplication` binds `DefaultAuthProvider`, `DefaultAuthService` and the data provider itself. Your application binds only the options, in a [configuration](../guides/core-concepts/configuration) class: `AUTH_PROVIDER_OPTIONS` with `use: true` turns sign-in on, and `REST_DATA_PROVIDER_OPTIONS` names the sign-in route in `noAuth.paths`.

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
    return {
      url: 'https://api.example.com',
      noAuth: { paths: ['/auth/sign-in'] },
    };
  }

  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  authProviderOptions(): TAuthProviderOptions {
    return {
      use: true,
      paths: {
        signIn: '/auth/sign-in',
        checkAuth: '/auth/whoami',
        afterLogin: '/',
      },
    };
  }
}
```

To replace the provider, subclass it and bind the subclass under `CoreBindings.DEFAULT_AUTH_PROVIDER` in `bindContext()`: `this.bind({ key: CoreBindings.DEFAULT_AUTH_PROVIDER }).toProvider(MyAuthProvider).setScope(BindingScopes.SINGLETON)`. The examples below subclass it.

## Exports

| Export | Kind | Purpose |
| --- | --- | --- |
| `DefaultAuthProvider` | class | react-admin auth provider implementing `IAuthProvider` |
| `DefaultAuthService` | class | Service managing auth tokens, identity, and permissions in `localStorage` |
| `TAuthProviderOptions` | type | `{ use: false }`, or `{ use: true }` with the `IAuthProviderOptions` fields: the value of `AUTH_PROVIDER_OPTIONS` |
| `IAuthProviderOptions` | interface | Configuration options for authentication routes under `paths` |
| `IAuthProvider` | interface | Extended react-admin auth provider including `getRoles` and `refreshToken` |
| `TReactAdminAuthProvider` | type | Standard react-admin auth provider contract |
| `ILoginParams` | interface | What the login form hands to `login`: `username`, `password` and any other form field |
| `ISignInSession` | interface | Parsed sign-in session carrying `userId`, `token`, and `roles` |
| `SessionClearReasons`, `TSessionClearReason` | class, type | Reasons `onSessionCleared` receives: `logout`, `unauthorized`, `rejected`, `external` |
| `IAuthRejection` | interface | What `checkAuth` and `checkError` reject with: `redirectTo`, `logoutUser`, `message` |
| `LocalStorageKeys` | class | `localStorage` key constants: `KEY_AUTH_TOKEN`, `KEY_AUTH_IDENTITY`, `KEY_AUTH_PERMISSION` |
| `CoreBindings` | class | Container keys: `DEFAULT_AUTH_PROVIDER`, `AUTH_PROVIDER_OPTIONS`, `DEFAULT_AUTH_SERVICE` |

## Options

`TAuthProviderOptions` is the value of `AUTH_PROVIDER_OPTIONS`: `use` turns sign-in on, and `IAuthProviderOptions` defines the route paths for authentication operations.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `use` | `boolean` | required | `true` signs in; `false`, or no binding, is an application with no sign-in |
| `paths` | `object` | `undefined` | Endpoint routing settings (the whole object is optional) |
| `paths.signIn` | `string` | `'/auth/sign-in'` | API resource route where `login` sends a `POST` request with credentials |
| `paths.checkAuth` | `string` | not called; the stored token is enough | API resource route where `checkAuth` sends a `GET` request to validate the token against the backend |
| `paths.afterLogin` | `string \| false` | `'/'` | Target redirect path returned in `redirectTo` when `login` succeeds |

When `paths.checkAuth` is omitted, `checkAuth` verifies token existence in `localStorage` without making a network call, and starts the session hooks for a stored session it has not announced. When `paths.afterLogin` is `false`, `login` returns `redirectTo: false` and the page stays (a guest or kiosk shell).

> [!NOTE]
> The post-login redirect is `paths.afterLogin` inside `IAuthProviderOptions` (`CoreBindings.AUTH_PROVIDER_OPTIONS`), not a top-level option.

## The sign-in contract

The default sign-in flow adheres to the IGNIS authentication protocol:

- **Route:** `POST` to `paths.signIn` (default `/auth/sign-in`) sent through `restDataProvider.send()`. The route must also be listed in `noAuth.paths` on `IRestDataProviderOptions` so the request travels without an `Authorization` header.
- **Request Body:** Created by `buildSignInBody({ params })` from login form parameters (`params.username` and `params.password`):

```json
{
  "identifier": {
    "scheme": "username",
    "value": "alice"
  },
  "credential": {
    "scheme": "basic",
    "value": "secret123"
  }
}
```

- **Response:** Processed by `readSignInSession({ data })`. Accepts two formats:
  1. `{ userId: string | number, roles?: Array<string | { identifier?: string; name?: string }>, token: { value: string, type: string } }` (the recommended format).
  2. `{ token: string }` or `{ token: { value: string, type?: string } }`, where `type` defaults to `'Bearer'`. In this format, `userId` is extracted from token claims (`userId` or `sub`), and `roles` is extracted from the `roles` token claim.

If the response lacks a valid token or user identifier, `login` throws an error and no credentials are saved.

- **Storage:** `DefaultAuthService.saveAuth()` persists authentication information in `localStorage`:

| Key | Constant | Stored Content |
| --- | --- | --- |
| `@app/auth/token` | `LocalStorageKeys.KEY_AUTH_TOKEN` | `JSON.stringify({ value, type, provider, userId })` |
| `@app/auth/identity` | `LocalStorageKeys.KEY_AUTH_IDENTITY` | `JSON.stringify({ userId, username, referenceId, provider })` |
| `@app/auth/permission` | `LocalStorageKeys.KEY_AUTH_PERMISSION` | `JSON.stringify(roles)` (array of role name strings) |

With an application `id` in `IApplicationInfo`, the three keys are `@app/auth/<id>/token`, `@app/auth/<id>/identity` and `@app/auth/<id>/permission`; see [Two applications on one origin](./binding-keys#two-applications-on-one-origin).

`username` defaults to `params.username ?? ''`, while `provider` and `referenceId` default to empty strings. When `roles` is omitted in `saveAuth()`, as occurs during token refreshes, the existing stored permissions remain untouched.

> [!WARNING]
> The roles in `@app/auth/permission` are data in the browser: anyone who controls the browser can change them. `getRoles` and `canAccess` are for showing and hiding interface. The backend must check every permission on every request, with the token it receives.

## Auth provider methods

`DefaultAuthProvider.value()` binds each method to the provider instance before handing it to react-admin:

### `login(params)`

- Calls: posts credentials to `signInPath` via `restDataProvider.send()`, parses the session with `readSignInSession()`, runs `beforeSaveSession()`, and persists via `saveSession()`.
- Returns: `Promise<{ ...response, redirectTo: string | false }>`. It redirects to `afterLoginPath` (default `'/'`); the value is `false` when `afterLoginPath` is `false`, and the page stays.

### `logout(params)`

- Calls: `authService.cleanUp()`, clearing the `localStorage` session keys under `keys.prefixes.auth` (`@app/auth/`, or `@app/auth/<id>/` when the application info has an `id`; without an `id` the keys of applications that have one are kept), and `clearStoredData()`, which sweeps `keys.prefixes.store` (`@app/store/`) in `localStorage` and `sessionStorage`.
- Returns: `Promise<void>`

### `checkAuth(params)`

- Calls: `authService.getAuth()`. With no stored token it ends the session and rejects. When `paths.checkAuth` is set, it sends a `GET` request to that path.
- Returns: `Promise<void>`. It resolves when a token is stored and, if `paths.checkAuth` is set, the server returns data.
- Rejects with `unauthenticatedRejection({ reason: 'rejected' })` (by default `{ redirectTo: loginPagePath }`) when no token is stored or the check returns no data. It ends the session, so `onSessionCleared` runs, but it does not clear the stored keys: ra-core calls `logout` after a rejection, and that clears them.
- An error of the `paths.checkAuth` request is rethrown as it is, except one marked `SESSION_CHANGED_CODE` (the session that sent the request has ended since). That one resolves when a session is stored now or another tab is switching users, and rejects as above otherwise.
- With no token while another tab is switching users, it resolves and signs nobody out: the last write of that tab starts the session.

### `checkError(params)`

- Calls: reads HTTP status from `params.status` (react-admin `HttpError`) or `params.statusCode` (`ApplicationError`). On 401, rejects with `unauthenticatedRejection({ reason: 'unauthorized' })` (by default `{ redirectTo: loginPagePath }`) and ends the session (`authService.cleanUp()` and `clearStoredData()`), unless that rejection says `logoutUser: false`. On 403, rejects with `{ redirectTo: unauthorizedPagePath, logoutUser: false }`.
- Returns: `Promise<void>` (resolves for any status other than 401 or 403, and for an error marked `SESSION_CHANGED_CODE`: the network service marks a 401 of a request whose session has ended since, and the signed-in session is left alone. A bare 401 from anywhere else still ends the session)

### `getIdentity(params)`

- Calls: reads stored identity from `authService.getUser()`. Rejects if `userId` is absent.
- Returns: `Promise<UserIdentity>` returning `{ id, userId, username, referenceId, provider }`, with `id` set to `userId`, which react-admin's `UserIdentity` needs

### `getPermissions(params)`

- Calls: the default implementation performs no operation.
- Returns: `Promise<void>` resolving to `undefined`

### `getRoles(params)`

- Calls: reads stored roles from `authService.getRoles()`; they only show or hide interface.
- Returns: `Promise<Set<string>>` containing stored role names

### `refreshToken()`

- Calls: `restDataProvider.getNetworkService().refresh()`. Also invoked by the `useRefreshToken` hook.
- Returns: `Promise<boolean>` (`true` if refreshed, `false` when no refresh is configured)

### `canAccess(params)`

- Calls: `permissionProvider.canAccess({ resource, action, record })` when `CoreBindings.PERMISSION_PROVIDER` is bound in the container.
- Returns: `Promise<boolean>`. When unbound, `canAccess` is omitted from the provider so react-admin permits access by default.

## Overridable hooks

`DefaultAuthProvider` keeps its behavior in protected getters and methods:

### Path and timeout getters

| Property | Signature | Default | Purpose |
| --- | --- | --- | --- |
| `signInPath` | `protected get: string` | `paths.signIn ?? '/auth/sign-in'` | Target API route for sign-in requests |
| `afterLoginPath` | `protected get: string \| false` | `paths.afterLogin ?? '/'` | Redirect destination following successful sign-in |
| `loginPagePath` | `protected get: string` | `'/login'` | Route of login page redirected to on 401 or authentication failure |
| `unauthorizedPagePath` | `protected get: string` | `'/access-denied'` | Route a 403 redirects to; `ArdorApplication` mounts its `accessDenied` page there |
| `sessionHookTimeout` | `protected get: number` | `10000` | Milliseconds a session hook may run before the provider logs it and carries on. Above 0 and at most 2147483647 |

For `sessionHookTimeout`, see [Session hooks](#session-hooks).

`unauthorizedPagePath` is react-admin's own access-denied route, so a 403 and a resource `canAccess` denies end on one page: `AccessDeniedPage`, or the `accessDenied` prop of `ArdorApplication`. An app that mounts its own page at another path overrides the getter. See [ArdorApplication props](./application#props).

### Overridable methods

- **`buildSignInBody(opts)`**: builds the request payload sent to `signInPath`.
  - Signature: `opts: { params: ILoginParams } => unknown`
  - Default: `{ identifier: { scheme: 'username', value: opts.params?.username }, credential: { scheme: 'basic', value: opts.params?.password } }`
- **`readSignInSession(opts)`**: parses the server response into structured session data.
  - Signature: `opts: { data: unknown } => ISignInSession`
  - Default: extracts `{ userId, token, roles }` or reads claims from a JWT string.
- **`decodeJwtClaims(opts)`**: extracts JWT token claims without validating the cryptographic signature.
  - Signature: `opts: { jwt: string } => Record<string, unknown> | undefined`
  - Default: decodes the base64 payload segment of the JWT.
- **`readRoleNames(opts)`**: normalizes varied role response formats into a string array.
  - Signature: `opts: { roles: unknown } => Array<string>`
  - Default: extracts strings or `identifier` / `name` properties.
- **`resolveUsername(opts)`**: determines the username string saved in the user identity.
  - Signature: `opts: { params: ILoginParams } => string`
  - Default: `opts.params?.username ?? ''`
- **`beforeSaveSession(opts)`**: validation hook before persistence; throwing rejects login and saves nothing.
  - Signature: `opts: { session: ISignInSession; params: ILoginParams } => Promise<void>`
  - Default: `Promise.resolve()`
- **`saveSession(opts)`**: saves token, identity, and permissions to `localStorage`.
  - Signature: `opts: { session: ISignInSession; username: string } => void`
  - Default: `authService.saveAuth(...)`
- **`unauthenticatedRejection(opts)`**: what `checkAuth` (`rejected`) and the 401 branch of `checkError` (`unauthorized`) reject with. See [Guest apps](#guest-apps).
  - Signature: `opts: { reason: TSessionClearReason } => IAuthRejection`
  - Default: `{ redirectTo: this.loginPagePath }`
- **`onSessionStarted(opts)`**: runs when a session starts or its token is replaced. See [Session hooks](#session-hooks).
  - Signature: `opts: { token: IAuthTokenRecord; user: IStoredAuthUser } => void | Promise<void>`
  - Default: no-op
- **`onSessionCleared(opts)`**: runs when the announced session ends. See [Session hooks](#session-hooks).
  - Signature: `opts: { reason: TSessionClearReason } => void | Promise<void>`
  - Default: no-op

Subclasses can override any hook to customize authentication:

```ts
import { getError } from '@venizia/ignis-inversion';

import {
  DefaultAuthProvider,
  type ILoginParams,
  type ISignInSession,
} from '@venizia/ardor';

export class CustomAuthProvider extends DefaultAuthProvider {
  protected override get loginPagePath(): string {
    return '/signin';
  }

  protected override buildSignInBody(opts: { params: ILoginParams }): unknown {
    return {
      email: opts.params.email,
      password: opts.params.password,
    };
  }

  protected override resolveUsername(opts: { params: ILoginParams }): string {
    const { email } = opts.params;

    return typeof email === 'string' ? email : '';
  }

  protected override async beforeSaveSession(opts: {
    session: ISignInSession;
    params: ILoginParams;
  }): Promise<void> {
    if (!opts.session.roles.includes('admin')) {
      throw getError({ message: '[signIn] Only administrators may sign in' });
    }
  }
}
```

## Session hooks

To keep a socket or a per-user cache in step with the session, override `onSessionStarted` and `onSessionCleared`. `checkAuth` needs no override for it.

```ts
import {
  DefaultAuthProvider,
  type IAuthTokenRecord,
  type IStoredAuthUser,
  type TSessionClearReason,
} from '@venizia/ardor';

declare const socket: {
  connect: (opts: { token: string }) => Promise<void>;
  disconnect: (opts: { reason: string }) => void;
};

export class SocketAuthProvider extends DefaultAuthProvider {
  protected override async onSessionStarted(opts: {
    token: IAuthTokenRecord;
    user: IStoredAuthUser;
  }): Promise<void> {
    await socket.connect({ token: opts.token.value });
  }

  protected override onSessionCleared(opts: { reason: TSessionClearReason }): void {
    socket.disconnect({ reason: opts.reason });
  }
}
```

Each hook fires once per change of the session. A re-check of the same session stays silent.

- **`onSessionStarted`**
  - Fires after: `login` saved the session; a `checkAuth` confirmed it (the first one of a page that finds a stored session too); a token was saved by anything that calls `DefaultAuthService.saveAuth`, such as your network service's `refreshToken()` on a 401.
  - Does not fire for: a `checkAuth` or a `refreshToken()` that leaves the same user and token.
- **`onSessionCleared`**
  - Fires after: `logout`; the 401 branch of `checkError`; a `checkAuth` that rejects; a `cleanUp` made by other code, or a sign-out or storage clear in another tab, with the reason `external`.
  - Does not fire for: a session that was never announced; a second clear of the same session.

- **The arguments.** `token` is the stored token record (`value`, `type`). `user` is the stored identity (`userId`, `username`, `referenceId`, `provider`), or `{ userId, username }` when your `saveSession` keeps nothing in the store. `reason` is `SessionClearReasons.LOGOUT`, `UNAUTHORIZED`, `REJECTED` or `EXTERNAL`.
- **Order.** `logout` and the 401 branch clear the store first, then call the hook. A rejected `checkAuth` calls the hook but does not clear the store.
- **Async.** The provider awaits a hook before `login`, `logout`, `checkAuth`, `checkError` or `refreshToken()` resolves or rejects. Hook calls run one after the other, so a slow `onSessionStarted` ends before a later `onSessionCleared` begins. A `checkAuth` that finds the session already announced waits for the hook of the call that announced it.
- **Failures.** A hook that throws or rejects is logged and the call carries on. Sign-in and sign-out do not fail because a socket is down.
- **A hook that never settles.** After `sessionHookTimeout` (10 seconds; override the getter) the provider logs it and carries on. The hook itself keeps running, and the next hook may start while it does. Put a timeout on your own `connect` too.
- **A limit no timer takes.** `sessionHookTimeout` is a number above 0 and at most 2147483647. `value()`, which builds the object react-admin gets, throws for anything else (0, a negative number, `NaN`, `Infinity`, a larger number, a text), naming `sessionHookTimeout` and the class. A getter that throws fails the same way, with its own error.
  - The provider then stops listening to the auth service and the stored session stays. Do not use that instance again: build a new provider. The application does not start until the getter is fixed.
  - Three cases are not checked: an override of `value()` that does not call `super.value()`, an instance you use without calling `value()`, and a getter that returns another value after the provider was built. There a bad limit makes each hook fail: it does not run, the call carries on, and the log shows the timer's own message, which does not name `sessionHookTimeout`.
- **Do not call the provider from a hook.** `this.logout()` or `this.refreshToken()` inside a hook queues behind that hook, so it waits until `sessionHookTimeout` ends the hook. Return from the hook and call it afterwards.
- **What the provider sees.** The provider subscribes to `DefaultAuthService` (`subscribe({ listener })` runs after every `saveAuth` and `cleanUp`), so a refresh your network service makes on a 401 and a `cleanUp` from its `onAuthFailure` reach the hooks as well. It also detects changes from other tabs: a sign-in, sign-out or user switch in another tab of the same application runs the hooks here (a sign-out with the reason `external`). A token written straight to `localStorage` by code that is not `saveAuth` or `cleanUp` in this tab does not trigger the hooks: save it with `saveAuth`.
- **Other tabs.** When the session ends in another tab, this tab runs `clearStoredData` too, so the keys under `keys.prefixes.store` in this tab's `localStorage` and `sessionStorage` are removed along with the session. The tab that did not sign out does not keep the data of the user who left.
- **One provider per auth service.** Each provider listens to the service in its constructor, so a second provider on the same `DefaultAuthService` calls every hook again. A provider you build and discard yourself (a test, a hot reload) stops listening with `dispose()`.
- **Another user over the first.** When a different user signs in with no sign-out between, the first session ends with the reason `external`, then `onSessionStarted` runs for the new user. A switch made in this tab clears `keys.prefixes.store` in `localStorage` and `sessionStorage`. A switch made in another tab clears only this tab's `sessionStorage` there, because that tab cleared `localStorage` before it wrote the new user.
- **A refresh is a start.** A new token for the same user calls `onSessionStarted` again with the new `token`; there is no separate hook. A token saved again with the same value stays silent.

## Guest apps

A guest app has no login page, and a 401 should not log the user out. Override `unauthenticatedRejection`, which `checkAuth` and the 401 branch of `checkError` reject with:

```ts
import {
  DefaultAuthProvider,
  type IAuthRejection,
  SessionClearReasons,
  type TSessionClearReason,
} from '@venizia/ardor';

export class GuestAuthProvider extends DefaultAuthProvider {
  protected override unauthenticatedRejection(opts: { reason: TSessionClearReason }): IAuthRejection {
    return opts.reason === SessionClearReasons.UNAUTHORIZED
      ? { logoutUser: false, message: false }
      : { redirectTo: false, message: false };
  }
}
```

The values follow ra-core:

| Rejects | Value | What ra-core does |
| --- | --- | --- |
| `checkAuth` | `redirectTo: false` | No redirect after it logs out. |
| `checkAuth` | `message: false` | No notification. |
| `checkError` (401) | `logoutUser: false` | It does not call `logout`. It redirects only if `redirectTo` is set. |
| `checkError` (401) | `message: false` | No "not authorized" notification. |

`{ message: false }` alone still redirects: ra-core logs out and goes to `/login` unless `redirectTo` is `false`. For `checkAuth` return `{ redirectTo: false, message: false }`.

A 401 whose rejection has `logoutUser: false` keeps the stored session: the provider does not run `cleanUp` and does not call `onSessionCleared`. The revoked token then stays stored and keeps going out with every request, so the app must clear or replace it itself (for example in the network service's `onAuthFailure`, or by saving a new token with `saveAuth`). Otherwise every request keeps returning 401. Any other rejection clears the session as before. `checkAuth` always calls `logout` through ra-core when it rejects, so `onSessionCleared` with `logout` follows a rejected check that logs out.

## An application with no sign-in

`ArdorApplication` resolves `CoreBindings.DEFAULT_AUTH_PROVIDER` only when `CoreBindings.AUTH_PROVIDER_OPTIONS` is `{ use: true }`. An application with no sign-in binds `{ use: false }`, or nothing; `ArdorApplication` then runs without an auth provider. react-admin then mounts no login page and runs no `checkAuth` guards. A route with `access` fails at mount and names the route; see [who can open a custom route](./permission#who-can-open-a-custom-route).

A provider of your own under `DEFAULT_AUTH_PROVIDER` with no `AUTH_PROVIDER_OPTIONS` fails at start, because sign-in would be off and the provider ignored.

To ensure the REST data provider does not attach `Authorization` headers to outgoing requests, configure `noAuth: { regex: /./ }` in `IRestDataProviderOptions`:

```ts
import {
  configuration,
  CoreBindings,
  type IRestDataProviderOptions,
  provide,
  type TAuthProviderOptions,
} from '@venizia/ardor';

@configuration()
export class PublicConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return {
      url: 'https://api.example.com',
      noAuth: { regex: /./ },
    };
  }

  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  authProviderOptions(): TAuthProviderOptions {
    return { use: false };
  }
}
```

## Related

- [Add sign-in](../guides/tutorials/add-sign-in): Step-by-step tutorial on adding authentication to an ARDOR admin
- [Auth recovery](../best-practices/auth-recovery): Handling token refresh and 401 error recovery
- [Permission provider](./permission): Role-based access control and permission providers
- [REST data provider](./data-provider): REST data provider options, send method, and data fetching
