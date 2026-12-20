---
title: Application
description: Technical reference for BaseArdorApplication, lifecycle methods, artifact registration, ArdorApplication props, and render lifecycle.
---

# Application

`BaseArdorApplication` is the container subclass for ARDOR apps; `ArdorApplication` connects it to react-admin's `CoreAdmin`.

```ts
import {
  BaseArdorApplication,
  configuration,
  CoreBindings,
  type IApplicationInfo,
  type IRestDataProviderOptions,
  provide,
  type TArtifactIndexInput,
} from '@venizia/ardor';
import AutoArtifacts from '@venizia/ignis-boot/auto';

class CatalogService {}

@configuration()
export class ShopConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: 'https://api.example.com' };
  }
}

export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'Shop admin' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {
    this.service(CatalogService);
  }
}
```

## Quick Reference

| Export | Kind | Role |
|---|---|---|
| `BaseArdorApplication` | class | Extend this: binds default providers and runs the lifecycle |
| `AbstractArdorApplication` | class | Lifecycle and manual registration methods |
| `ArdorApplication` | component | Root component wrapping react-admin `CoreAdmin` |
| `IArdorApplication` / `IArdorApplicationProps` | interface | Container contract and component props |
| `IApplicationInfo` | interface | Shape returned by `getAppInfo()` |
| `IArtifactIndex` / `TArtifactIndexInput` | interface / type | Artifact index and `artifacts()` return type |
| `TMixinOpts` | type | Options for `service()`, `repository()`, `dataSource()`, `component()` (`@venizia/ignis-kernel`) |
| `CoreBindings` | class | The 12 framework binding keys (see [Binding keys](./binding-keys)) |

## BaseArdorApplication

Extends `AbstractArdorApplication` -> IGNIS `ArtifactApplication` -> `Container`. It binds four singleton defaults before anything of the app: `DefaultAuthService`, `DefaultRestDataProvider`, `DefaultI18nProvider`, and `DefaultAuthProvider`. Your app binds only their options with `@provide` (or overrides a key directly).

### start()

`start(): Promise<void>` runs three steps in order:

1. `preConfigure()`: binds app info, defaults, `artifacts()`, `features()`, `bindingList()`, and `bindContext()` (see [The bind order](../guides/core-concepts/configuration#the-bind-order)).
2. Sweeps: `registerConfigurations`, `registerDataSources`, `registerComponents`, `registerContributedDataSources` (calls `configure(options)` where present).
3. `postConfigure()`.

A second `start()` throws, including after a failed first call; create a new instance to retry. Classes registered after the sweeps are never configured.

### preConfigure()

Awaits and validates `getAppInfo()` before binding defaults (non-blank `name`, string `version`, valid `id`). Always call `await super.preConfigure()` if you override it, or core bindings and `bindContext()` are skipped.

### postConfigure()

Hook called after `preConfigure()` and all four sweeps. Call `super.postConfigure()` first when overriding:

```ts
import { BaseArdorApplication } from '@venizia/ardor';

export abstract class ShopBase extends BaseArdorApplication {
  override async postConfigure(): Promise<void> {
    await super.postConfigure();
    // Resolve registered services and run async setup here.
  }
}
```

#### Failing at boot

`BaseArdorApplication.postConfigure()` calls `ApplicationProvider.assertConfigured({ container: this })`, which resolves data, auth, and i18n providers during `start()`. Missing options or `AUTH_PROVIDER_OPTIONS` without `use` reject `start()` immediately with the binding key name instead of failing mid-render. Pass `isAuthRequired: true` when calling it directly for an app that must have sign-in.

### registerArtifacts()

Called once by `preConfigure()` with `artifacts()` and each feature's `artifacts` and `configurations`. Decorators alone register nothing.

1. Evaluates `when({ application })` once per class; `false` omits it.
2. Rejects derived-key collisions (such as minifier renames).
3. Rejects pinned-key collisions between unrelated classes (a subclass may pin its parent's key; HMR re-evaluation is ignored).
4. Binds each class in its declared scope (default `BindingScopes.SINGLETON`, or the custom type's `scope`).
5. Binds each `@provide` method on `@configuration()` and `@component()` classes as a lazy provider (default `SINGLETON`).

Stereotype options:

- `order`: sorts classes within a category (lower first, then index order).
- `after`: configuration ordering by class list; missing or cyclic targets throw `[sortConfigurationsTopologically] ...`.
- `when`: boolean or promise awaited by `start()`; throwing stops `start()`. Manual `service(X)` ignores `when`.

At the end of `preConfigure()`, unregistered decorated classes are logged as a warning (when nothing was registered) or debug line (when another app on the same page may own them).

### artifacts(), features(), bindingList(), bindContext()

- **`artifacts(): TArtifactIndexInput`** (default `[]`): returns an `IArtifactIndex`, an artifact group (`AutoArtifacts`, needs `IgnisArtifactsVitePlugin.create()` in Vite), `{ when, index }`, or an array. Categories: `configurations`, `dataSources`, `components`, `repositories`, `services`, `controllers`, `custom`.
- **`features(): Array<IFeatureBase>`** (default `[]`): bound under `CoreBindings.FEATURES`; see [Features](./features#options).
- **`bindingList(): Record<string, TClass<unknown>>`** (default `{}`): binds literal keys as `SINGLETON` and records them on each class. Replaces stereotype/feature bindings, except `allowOverride: false` (throws; only `bindContext()` overrides that).
- **`abstract bindContext(): TValueOrPromise<void>`**: runs last in `preConfigure()`, overriding everything including `allowOverride: false`. Do not call `super.bindContext()`.

### getAppInfo()

`abstract getAppInfo(): TValueOrPromise<IApplicationInfo>` binds under `CoreBindings.APPLICATION_INFO` (extra keys allowed). `start()` rejects blank `name`, non-string `version`, or invalid `id` (allowed: letters, digits, `.`, `_`, `-`, not dots only):

| Field | Type | Default | Description |
|---|---|---|---|
| `name` | `string` | required | Application name |
| `version` | `string` | required | Version string |
| `description` | `string` | none | Short description |
| `id` | `string` | none | Scopes browser storage keys (see [Two applications on one origin](./binding-keys#two-applications-on-one-origin)) |
| `author` | `{ name: string; email: string; url?: string }` | none | Author contact |

### service(), repository(), dataSource(), component()

Signatures: `service<T>(target: TClass<T>, opts?: TMixinOpts): Binding<T>` (and same for `repository`, `dataSource`, `component`). Binds in the class's declared scope (else `SINGLETON`) and records the key in metadata.

| `TMixinOpts` field | Type | Default | Description |
|---|---|---|---|
| `binding` | `{ namespace: string; key: string }` | derived | Custom key instead of `<namespace>.<ClassName>` |
| `allowOverride` | `boolean` | `true` | `false` refuses another class (including subclasses); only `bindContext()` overrides it |
| `options` | `object` | none | Passed to `configure(options)` |

## ArdorApplication

Root React component connecting the started container to react-admin `CoreAdmin` (`IArdorApplicationProps`).

### Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `container` | `Container` | required | Started container (usually `BaseArdorApplication`) |
| `suspense` | `ReactNode` | required | Fallback while feature messages or lazy route pages load |
| `reduxStore` | `Store` | none | Without it, Redux hooks in `@venizia/ardor-react` throw |
| `logger` | `ILogger` | console logger `ArdorApplication` | Returned by `useApplicationLogger()` (follows `LoggerFactory.use`) |
| `resources` | `Array<ResourceProps>` | `[]` | Mounted before feature resources |
| `routes` | `Array<TArdorRoute>` | `[]` | Mounted before feature routes; supports `access`, `auth`, `layout` |
| `features` | `Array<TFeature>` | all bound features | Filtered list; pass a stable array and remount with `key` when it changes |
| `accessDenied` | `CoreAdminProps['accessDenied']` | `AccessDeniedPage` | Page at `/access-denied` (403 and denied `canAccess`) |
| `...reactAdminProps` | `Omit<CoreAdminProps, 'children'>` | none | Forwarded to `CoreAdmin`; explicit props override container providers (`queryClient` is auto-created if omitted) |

### Render Lifecycle

1. **Reads features** from the `features` prop, else `CoreBindings.FEATURES`.
2. **Mounts resources and routes** via `Feature.mount({ features, resources, routes })` (app first, then features). Duplicate names/paths, `/<resource>` route conflicts, routes with neither `id` nor `path`, and routes with both `access` and `auth: { use: false }` throw.
3. **Resolves providers** (explicit props win): `DEFAULT_REST_DATA_PROVIDER` (needs `REST_DATA_PROVIDER_OPTIONS`), `DEFAULT_AUTH_PROVIDER` (only if `AUTH_PROVIDER_OPTIONS` is `{ use: true }`), and `DEFAULT_I18N_PROVIDER` (`I18N_PROVIDER_OPTIONS` optional; English only when unbound).
4. **Empties query cache** on sign-out and user switch so users never see each other's cached data.
5. **Checks guards:** `requireAuth` and `auth: { use: true }` require sign-in; `access` also requires a permission provider. Violations throw naming the route (or `requireAuth`).
6. **Loads messages** for current and fallback locales while showing `suspense`. A failed load throws from render.
7. **Renders tree:** `ApplicationContext.Provider`, optional Redux provider, `React.Suspense`, and `CoreAdmin`. Resource `show`/`edit` pages check access individually. Routes mount under `<CustomRoutes>` (or `<CustomRoutes noLayout>` for `layout: { use: false }`, which still waits for sign-in under `requireAuth` unless `auth: { use: false }`), each wrapped in `React.Suspense`.

```tsx
import { type Store } from '@reduxjs/toolkit';
import { ArdorApplication, type BaseArdorApplication } from '@venizia/ardor';

export const renderAdmin = (application: BaseArdorApplication, reduxStore: Store) => (
  <ArdorApplication
    container={application}
    reduxStore={reduxStore}
    suspense={<div>Loading...</div>}
    resources={[{ name: 'products' }]}
  />
);
```

## Errors

See [Auto boot errors](../guides/core-concepts/auto-boot-errors) for startup/registration messages, [A provider could not be built](../guides/core-concepts/auto-boot-errors#a-provider-could-not-be-built) for `postConfigure()` errors, and [Mount order and conflict checks](./features#mount-order-and-conflict-checks) for `[features]` errors.

## Related

- [Application Guide](../guides/core-concepts/application): architectural overview
- [Configuration Guide](../guides/core-concepts/configuration): `@configuration()` and `@provide`
- [Binding keys](./binding-keys): `CoreBindings` reference
- [Features](./features): feature modules, routes, and messages
