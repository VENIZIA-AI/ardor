---
title: Binding keys
description: CoreBindings, LocalStorageKeys, typed resolution, scoping across origins, and registration pitfalls in ARDOR.
---

# Binding keys

`CoreBindings` defines the twelve keys for application instances, options, providers, and features. `LocalStorageKeys` defines browser storage keys for auth state and per-app namespaces.

A class has no key of yours to manage: resolve it by `{ target }` (`Ardor.useService({ target: X })`, `@inject({ target: X })`). Production builds rename classes, and the recorded key stays with the class rather than its name. Pin a custom key with `binding: { namespace, key }` on the stereotype if needed, and still resolve by `{ target }`. Use a binding key only for a value with no class:

```ts
import { Ardor, CoreBindings } from '@venizia/ardor';

export const useRestDataProvider = () => {
  return Ardor.useProvider({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER });
};
```

## CoreBindings

| Constant | Value type | Bound by | Read by | Status |
|---|---|---|---|---|
| `APPLICATION_INSTANCE` | `AbstractArdorApplication` | Framework (`preConfigure()`) | Services, configurations, components | Always bound |
| `APPLICATION_INFO` | `IApplicationInfo` | Framework (`preConfigure()`) | `DefaultRestDataProvider`, `DefaultAuthService`, `DefaultAuthProvider`, `DefaultI18nProvider` | Always bound |
| `DEFAULT_AUTH_PROVIDER` | `IAuthProvider` | `BaseArdorApplication` (`DefaultAuthProvider`) | `ArdorApplication`, when sign-in is on | Bound by default |
| `DEFAULT_I18N_PROVIDER` | react-admin's `I18nProvider` | `BaseArdorApplication` (`DefaultI18nProvider`) | `ArdorApplication` | Bound by default |
| `DEFAULT_REST_DATA_PROVIDER` | `IDataProvider` | `BaseArdorApplication` (`DefaultRestDataProvider`) | `ArdorApplication`, `DefaultAuthProvider`, `useRequestHeaderLocale` | Bound by default |
| `AUTH_PROVIDER_OPTIONS` | `TAuthProviderOptions` | App (`@provide`) | `DefaultAuthProvider`, `ArdorApplication` | `{ use: true }` signs in; unbound is `{ use: false }` |
| `DEFAULT_AUTH_SERVICE` | `DefaultAuthService` | `BaseArdorApplication` (`DefaultAuthService`) | `DefaultAuthProvider`, `RolePermissionProvider`, `useRoles`; optional: `ArdorApplication`, `DefaultRestDataProvider` | Bound by default |
| `REST_DATA_PROVIDER_OPTIONS` | `IRestDataProviderOptions` | App (`@provide`) | `DefaultRestDataProvider` | Required |
| `I18N_PROVIDER_OPTIONS` | `II18nProviderOptions` | App (`@provide`) | `DefaultI18nProvider` | Optional: unbound is English only |
| `FEATURES` | `Array<IFeatureBase>` | Framework (`preConfigure()`) | `ArdorApplication`, `DefaultI18nProvider` | Always bound |
| `PERMISSION_PROVIDER` | `IPermissionProvider` | App (`bindContext()`, or `@provide`) | `DefaultAuthProvider`, `canAccess` | Optional |
| `PERMISSION_PROVIDER_OPTIONS` | `IRolePermissionProviderOptions` | App (`@provide`) | `RolePermissionProvider` | Required by `RolePermissionProvider` |

Each key is built with `BindingKey.build<T>`, so `container.get({ key })` and `useInjectable({ key })` infer its type with no generic. The four `@venizia/ardor-admin` types merge into kernel `ICoreBindingTypes`; code importing only the kernel sees `unknown`. Binding the wrong type is a compile error.

To replace a default provider, bind your class under its key in `bindContext()` with `.toProvider(MyProvider).setScope(BindingScopes.SINGLETON)`. See [The bind order](../guides/core-concepts/configuration#the-bind-order) for lifecycle timing.

## LocalStorageKeys

| Constant | Value | Role |
|---|---|---|
| `KEY_AUTH_TOKEN` | `@app/auth/token` | Serialized authentication token record (`IAuthTokenRecord`) |
| `KEY_AUTH_IDENTITY` | `@app/auth/identity` | Stored user identity |
| `KEY_AUTH_PERMISSION` | `@app/auth/permission` | Stored user roles (JSON array of strings) |
| `PREFIX_AUTH` | `@app/auth/` | Session key prefix for an app with no `id` |
| `PREFIX_STORE` | `@app/store/` | User-scoped data cleared on sign-out |
| `PREFIX_PREFS` | `@app/prefs/` | Preferences that outlive sign-out (such as locale) |

Only the three `KEY_AUTH_*` keys are in `LocalStorageKeys.SCHEME_SET` (checked by `LocalStorageKeys.isValid(value)`).

```ts
import { BrowserStorage, LocalStorageKeys } from '@venizia/ardor';

export const readStoredToken = (): unknown => {
  return BrowserStorage.get({ key: LocalStorageKeys.KEY_AUTH_TOKEN, fallback: null });
};
```

### Two applications on one origin

Browser storage is shared by every page on an origin. Give each app on the same origin an `IApplicationInfo.id` (letters, digits, `.`, `_`, `-`, not dots only):

```ts
import type { IApplicationInfo } from '@venizia/ardor';

export const info: IApplicationInfo = {
  name: 'Shop',
  version: '1.0.0',
  description: 'The shop',
  id: 'shop',
};
```

`LocalStorageKeys.scoped({ id: 'shop' })` returns:

- Session keys: `@app/auth/shop/token`, `@app/auth/shop/identity`, `@app/auth/shop/permission` (`prefixes.auth`: `@app/auth/shop/`)
- Store prefix: `@app/store/shop/` (`prefixes.store`)
- Preferences prefix: `@app/prefs/shop/` (`prefixes.prefs`; chosen locale is `keys.locale`)

`DefaultAuthService` reads `id` from `CoreBindings.APPLICATION_INFO` and exposes `authService.keys`. Use `authService.keys.prefixes.store` for your own user data keys. All session keys stay under `@app/auth/`, which `BrowserStorage` refuses to write.

> [!WARNING]
> An application without an `id` leaves other apps' sessions alone at sign-out, but its store prefix `@app/store/` matches every `@app/store/<id>/`, so its sign-out deletes their stored data. Give every application on a shared origin an `id`.

## Resolve a class or a value

`BindingKey.build<T>({ namespace?, key })` returns a branded key (`<namespace>.<key>`, or `key` alone). The type argument is required (`build<unknown>` when mixed). Plain strings and template literals fail at compile time; symbols and `{ namespace, key }` objects fail at compile time and runtime. Use `TBindingKeyValue<typeof key>` (from `@venizia/ignis-inversion`) to name the value type.

## Common pitfalls

- **Registering a framework slot with `service()`.** `this.service(MyRestDataProvider)` binds `services.MyRestDataProvider`, which nothing reads. Bind your provider under its `CoreBindings` key in `bindContext()` ([Providers](../guides/core-concepts/providers#replace-one)).
- **Hand-wiring a default provider.** The application already binds them; bind only their options ([Configuration](../guides/core-concepts/configuration)).
- **Resolving before `start()`.** Keys do not exist until `start()` runs.
- **Assuming `bind().toClass()` is a singleton.** Bare `bind({ key })` is transient until `.setScope(BindingScopes.SINGLETON)`; stereotypes, by-hand methods, `bindingList()`, and `@provide` default to singleton.
- **Two classes on one key.** Unrelated classes colliding on one key throw at `start()`; a subclass may replace its parent ([Auto boot errors](../guides/core-concepts/auto-boot-errors)).
- **A decorated class that nothing lists.** A decorator alone registers nothing: list it in `artifacts()` or register it by hand.
- **Hard-coding a `CoreBindings` string.** Use the constant (the `@app/...` string is internal).

## Related

- [Configuration](../guides/core-concepts/configuration): `@configuration()` and `@provide`
- [Application](./application): `preConfigure()`, `bindContext()`, and lifecycle
- [Module augmentation](../best-practices/module-augmentation): typing custom keys and translation keys
