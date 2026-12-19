---
title: Application
description: Technical reference for BaseArdorApplication, lifecycle methods, artifact registration, the ArdorApplication component, and startup errors.
---

# Application

`BaseArdorApplication` is the inversion-of-control container subclass for ARDOR applications, and `ArdorApplication` is the root React component rendering react-admin's `CoreAdmin`. For architectural context, see the [Application Guide](../guides/core-concepts/application) and [Configuration Guide](../guides/core-concepts/configuration).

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

// No stereotype: ShopApplication registers it by hand in bindContext().
class CatalogService {}

// Listed by AutoArtifacts below: the application binds only the options of the default providers.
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

  // A decorator alone registers nothing: the application binds what it lists.
  // AutoArtifacts lists every decorated class of the package; it needs IgnisArtifactsVitePlugin in vite.config.ts.
  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {
    this.service(CatalogService);
  }
}

export async function boot(): Promise<ShopApplication> {
  const application = new ShopApplication();
  await application.start();
  return application;
}
```

## Quick Reference

| Export | Kind | Source Package | Role |
|---|---|---|---|
| `BaseArdorApplication` | class | `@venizia/ardor` | The class to extend: binds the default providers, then runs the lifecycle |
| `AbstractArdorApplication` | class | `@venizia/ardor` | The lifecycle and the registration methods |
| `ArdorApplication` | component | `@venizia/ardor` | Root component connecting container to react-admin `CoreAdmin` |
| `IArdorApplication` | interface | `@venizia/ardor` | The contract of the application container |
| `IApplicationInfo` | interface | `@venizia/ardor` | Application metadata shape returned by `getAppInfo()` |
| `IArtifactIndex` | interface | `@venizia/ardor` | One artifact index: classes grouped by category |
| `TArtifactIndexInput` | type | `@venizia/ardor` | What `artifacts()` returns: an index, a group, `{ when, index }`, or an array of them |
| `TMixinOpts` | type | `@venizia/ignis-kernel` | Options of `service()`, `repository()`, `dataSource()`, `component()` |
| `IArdorApplicationProps` | interface | `@venizia/ardor` | Props accepted by `ArdorApplication` |
| `CoreBindings` | class | `@venizia/ardor` | The binding keys of the framework |

> [!NOTE]
> `CoreBindings` defines twelve keys: `APPLICATION_INSTANCE`, `APPLICATION_INFO`, `DEFAULT_AUTH_PROVIDER`, `DEFAULT_I18N_PROVIDER`, `DEFAULT_REST_DATA_PROVIDER`, `AUTH_PROVIDER_OPTIONS`, `DEFAULT_AUTH_SERVICE`, `REST_DATA_PROVIDER_OPTIONS`, `I18N_PROVIDER_OPTIONS`, `FEATURES`, `PERMISSION_PROVIDER` and `PERMISSION_PROVIDER_OPTIONS`. See [Binding keys](./binding-keys) for details on each key.

## BaseArdorApplication

`BaseArdorApplication` extends `AbstractArdorApplication`, which extends the IGNIS `ArtifactApplication` (from `@venizia/ignis-kernel/application`), which extends the IGNIS `Container`. The application instance is the container itself: call `this.bind(...)` and `this.get(...)` directly on the application instance.

`BaseArdorApplication` binds the four default providers itself, each a singleton, before anything of the application: `DefaultAuthService`, `DefaultRestDataProvider`, `DefaultI18nProvider` and `DefaultAuthProvider`. The application binds only their options (`REST_DATA_PROVIDER_OPTIONS`, `AUTH_PROVIDER_OPTIONS`, `I18N_PROVIDER_OPTIONS`) with `@provide`. A binding under the same key, in a stereotyped class, a feature, `bindingList()` or `bindContext()`, replaces a default.

### start()

Signature: `start(): Promise<void>`

Startup awaits three steps:

1. **`preConfigure()`**: binds everything the application lists, `bindContext()` last. The steps are in [The bind order](../guides/core-concepts/configuration#the-bind-order).
2. **The sweeps**: IGNIS's `registerConfigurations`, `registerDataSources`, `registerComponents` and `registerContributedDataSources`, in that order. Each resolves the bindings of one namespace and calls `configure(options)` on the classes that have it.
3. **`postConfigure()`**: the hook below.

A second `start()` throws, and so does one after a failed first call: create a new instance. A class registered after the sweeps is never configured.

### preConfigure()

Signature: `preConfigure(): TValueOrPromise<void>`

Binds the application and its info, the defaults, the classes that `artifacts()` and `features()` list, `bindingList()` and `bindContext()`, the least explicit first, so a later bind on a key replaces an earlier one. [The bind order](../guides/core-concepts/configuration#the-bind-order) lists each step with what it checks. `getAppInfo()` is awaited and checked before the defaults: a non-blank string `name`, a string `version` and a valid `id`, or `start()` rejects.

> [!IMPORTANT]
> When you override `preConfigure()`, call `await super.preConfigure()`, or the core bindings are skipped and `bindContext()` is not invoked.

### postConfigure()

Signature: `postConfigure(): TValueOrPromise<void>`

Lifecycle hook called after `preConfigure()` and the four sweeps complete. In `AbstractArdorApplication` it is an empty no-op; `BaseArdorApplication` uses it to check the providers (see below), so call `super.postConfigure()` first when you override it. Override it to execute initialization that requires container bindings to be in place:

```ts
import { getError } from '@venizia/ignis-inversion';

import { BaseArdorApplication, CoreBindings, type IApplicationInfo } from '@venizia/ardor';

// No stereotype: ShopApplication registers it by hand in bindContext().
class SettingsService {
  async load(): Promise<void> {}
}

export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'Shop admin' };
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });
    this.service(SettingsService);
  }

  override async postConfigure(): Promise<void> {
    super.postConfigure();

    // The key was recorded on the class when it was registered: no key string to repeat.
    const key = this.getMetadataRegistry().getBindingKey({ target: SettingsService });

    if (key === undefined) {
      throw getError({ message: '[postConfigure] SettingsService is not registered' });
    }

    // Checked, not asserted: what the key holds must be the class.
    const settings: unknown = this.get({ key });

    if (!(settings instanceof SettingsService)) {
      throw getError({ message: '[postConfigure] The key of SettingsService holds another class' });
    }

    await settings.load();
  }
}
```

#### Failing at boot

`BaseArdorApplication.postConfigure()` calls `ApplicationProvider.assertConfigured({ container: this })`, which resolves the data, auth and i18n providers now, as `ArdorApplication` does when it mounts. A missing options binding, or `AUTH_PROVIDER_OPTIONS` without the `use` toggle, then rejects `start()` with an error that names the binding key and says what to bind, and not in the middle of a render. A subclass that overrides `postConfigure()` calls `super.postConfigure()` first. Pass `isAuthRequired: true` when you call it yourself for an application that always binds a sign-in.

### registerArtifacts()

Signature: `registerArtifacts(index): Promise<void>` (IGNIS)

`preConfigure()` calls it once, with `artifacts()` and the `artifacts` and `configurations` of each feature. It binds exactly those classes, and the `@provide` methods of the `@configuration()` and `@component()` classes among them. It does not bind a class only because a decorator marked it. An application that lists nothing registers nothing.

1. Calls the `when` of each listed class that declares one, once, with `{ application }`. A class whose `when` returns `false` is left out of the steps below.
2. Checks derived keys: two classes that derive one key, as a minifier can cause, throw.
3. Checks pinned keys: two unrelated classes that end on one key throw when either of them pins it with `binding`. A subclass may pin the key of its parent. A module that hot reload evaluates again is not counted.
4. Binds each remaining class under its resolved key in its declared scope. The default is `BindingScopes.SINGLETON`; for a type you declared with `ArtifactTypes.define`, it is the `scope` of that definition.
5. Binds every `@provide` method of those classes to a lazy provider (`toProvider`), a singleton unless its `scope` says otherwise, resolving on first `get()`.

A stereotype option changes how its class registers:

- `order`: sorts the classes of one category (lower first, then index order). Bindings are lazy, so it changes only the order of registration and the sweeps.
- `after`: orders configurations, as a list of classes. A class that is not a registered configuration, or a cycle between configurations, throws at `start()` (`[sortConfigurationsTopologically] ...`).
- `when`: returns a boolean or a promise that `start()` awaits. One that throws stops `start()`. A by-hand `service(X)` binds the class whatever its `when` says.

The decorators still record each class on one list that the whole page shares. An application does not read that list to register. Each application is its own container, and a host and a remote on one page would otherwise bind each other's classes. At the end of `preConfigure()` the application names the decorated classes it did not register: a warning when it registered nothing at all, a debug line otherwise, because the list also holds the classes of another application on the page.

### artifacts()

Signature: `artifacts(): TArtifactIndexInput`

Returns what the application registers (default `[]`). `TArtifactIndexInput` is the same input as IGNIS's `configs.artifacts`: an `IArtifactIndex`, a group such as `AutoArtifacts`, a `{ when, index }` entry, or an array of them. Both types are exported from `@venizia/ardor`.

```ts
import { type TArtifactIndexInput } from '@venizia/ardor';

class OrderService {}

class Shape {
  artifacts(): TArtifactIndexInput {
    return [{ services: [OrderService] }];
  }
}
```

An `IArtifactIndex` groups classes by category (`configurations`, `dataSources`, `components`, `repositories`, `services`, `controllers`, and `custom`, by type name, for the types you declared with `ArtifactTypes.define`). Its field names come from the installed IGNIS. A hand-written index types a component as IGNIS's `BaseComponent` and a configuration as `BaseConfiguration`; a feature's `configurations` stay plain classes.

In an app the usual list is `[AutoArtifacts]` (from `@venizia/ignis-boot/auto`). It lists the decorated classes of the package's own `src`, and needs `IgnisArtifactsVitePlugin.create()` in the Vite config (see the [Quickstart](../guides/get-started/5-minute-quickstart)). The `ignis-artifacts generate` command emits an index by hand instead. An artifact group with `isArtifactGroup: true` provides inlined `content` or a `resolve()` function that IGNIS awaits when it registers.

### features()

Signature: `features(): Array<IFeatureBase>`

Returns feature packages mounted by the application (default `[]`), bound by `preConfigure()` under `CoreBindings.FEATURES`. `IFeatureBase` is the feature contract; its fields are in [Features: Options](./features#options).

For details on feature mounting, routes, resources, and translations, see [Features](./features).

### bindingList()

Signature: `bindingList(): Record<string, TClass<unknown>>`

Returns a mapping of literal binding keys to class constructors. Default returns `{}`. `preConfigure()` registers each class under its literal key as `BindingScopes.SINGLETON` and records the key on the class, so a component still resolves it by `{ target }`. Prefer a stereotype or a by-hand method: they derive the key for you. An entry replaces a stereotype or a feature binding on the same key, but not a class declared `allowOverride: false`: that throws, and only `bindContext()` replaces it.

### bindContext()

Signature: `abstract bindContext(): TValueOrPromise<void>`

Abstract method implemented by subclasses to register manual bindings or overrides directly on the container. Because `bindContext()` runs last in `preConfigure()`, any binding created here takes precedence over stereotype decorators, configuration `@provide` methods, features, and `bindingList()`, including a class declared `allowOverride: false`. Do not call `super.bindContext()`.

### getAppInfo()

Signature: `abstract getAppInfo(): TValueOrPromise<IApplicationInfo>`

Abstract method returning application metadata, bound under `CoreBindings.APPLICATION_INFO`. When it returns a promise, `preConfigure()` binds the resolved value. `start()` rejects when `name` is empty or only spaces, when `version` is not a string, or when `id` has anything but letters, digits, `.`, `_` and `-` (or is made of dots only). `IApplicationInfo` is the application metadata:

| Field | Type | Default | Description |
|---|---|---|---|
| `name` | `string` | required | Name of the application |
| `version` | `string` | required | Application version string |
| `description` | `string` | none | Human-readable application description |
| `id` | `string` | none | Scopes the session and store keys in browser storage to this application |
| `author` | `{ name: string; email: string; url?: string }` | none | Author contact information |

Extra keys are allowed.

For `id`, see [Binding keys](./binding-keys#two-applications-on-one-origin).

### service(), repository(), dataSource(), component()

Signatures:
- `service<T>(target: TClass<T>, opts?: TMixinOpts): Binding<T>`
- `repository<T>(target: TClass<T>, opts?: TMixinOpts): Binding<T>`
- `dataSource<T>(target: TClass<T>, opts?: TMixinOpts): Binding<T>`
- `component<T>(target: TClass<T>, opts?: TMixinOpts): Binding<T>`

`TMixinOpts` (IGNIS, from `@venizia/ignis-kernel`) configures individual registration behavior:

| Option | Type | Default | Description |
|---|---|---|---|
| `binding` | `{ namespace: string; key: string }` | Derived from stereotype | Custom namespace and key to bind under instead of `<namespace>.<ClassName>` |
| `allowOverride` | `boolean` | `true` | `false` locks the key: another class is refused, a subclass too; only `bindContext()` replaces it. The same class passes |
| `options` | `object` | none | Passed to `configure(options)` of a configuration, datasource or component; |

Each method binds the class into its stereotype namespace in the scope declared on the class, else as a `BindingScopes.SINGLETON`, and associates the key with the constructor in the metadata registry.

```ts
import {
  BaseArdorApplication,
  BindingNamespaces,
  CoreBindings,
  inject,
  type IApplicationInfo,
} from '@venizia/ardor';
import { HTTPDataSource, HTTPRepository } from '@venizia/ardor/repository';

// Registered by hand below, so none of them carries a stereotype. The repository gets its data source injected.
class APIClient extends HTTPDataSource {
  constructor() {
    super({ baseURL: '/api' });
  }
}

class ProductRepository extends HTTPRepository<{ id: number }> {
  constructor(@inject({ target: APIClient }) dataSource: APIClient) {
    super({ dataSource, resource: 'products' });
  }
}

class EmailService {}

export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'Shop admin' };
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });
    this.dataSource(APIClient);
    this.repository(ProductRepository);
    this.service(EmailService, {
      binding: { namespace: BindingNamespaces.SERVICE, key: 'mail' },
      allowOverride: false,
    });
  }
}
```

## ArdorApplication

`ArdorApplication` is the root React component connecting the started application container to react-admin's `CoreAdmin`. Its props are typed by `IArdorApplicationProps`.

### Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `container` | `Container` | required | The started container the providers and features are resolved from, usually a `BaseArdorApplication` |
| `suspense` | `ReactNode` | required | Fallback while feature messages load, and inside the layout while a lazy route page loads |
| `reduxStore` | `Store` | none | The Redux store the shell serves |
| `logger` | `ILogger` | a console logger named `ArdorApplication` | The logger `useApplicationLogger()` returns |
| `resources` | `Array<ResourceProps>` | `[]` | Resource definitions, mounted before feature resources |
| `routes` | `Array<TArdorRoute>` | `[]` | Custom routes, mounted before feature routes; each may declare `access`, `auth` and `layout` |
| `features` | `Array<TFeature>` | every bound feature | The features to mount |
| `accessDenied` | `CoreAdminProps['accessDenied']` | `AccessDeniedPage` | The page at `/access-denied` |
| `...reactAdminProps` | `Omit<CoreAdminProps, 'children'>` | none | Other react-admin props, passed to `CoreAdmin` |

- `reduxStore`: absent, no Redux provider is mounted, and the Redux hooks of `@venizia/ardor-react` throw.
- `logger`: the type is `ILogger` from `@venizia/ignis-helpers/core`, from IGNIS's `LoggerFactory`, so a provider registered with `LoggerFactory.use` is the one used.
- `routes`: `layout: { use: false }` renders the page outside the layout. See [Public pages and pages outside the layout](./features#public-pages-and-pages-outside-the-layout).
- `features`: read as given. Pass the same array until the filter changes, and remount the application (a `key`) when it does. See [Mount a filtered list](./features#mount-a-filtered-list).
- `accessDenied`: react-admin sends a user whom `canAccess` denies a resource to `/access-denied`, and `DefaultAuthProvider` sends a 403 there (`unauthorizedPagePath`). `AccessDeniedPage` shows a title, a sentence and a link home, translated with the `ardor.access_denied` keys. A custom route with `access` sends a denied user there too.
- `...reactAdminProps`: such as `loginPage`, `layout`, `dashboard`, `title`, `theme`, `catchAll`, `basename`, `requireAuth`. A prop you pass wins over the provider the container resolved (`authProvider`, `dataProvider`, `i18nProvider`).
- `queryClient` (a react-admin prop): the shell creates one when you pass none.

### Render Lifecycle

When rendered, `ArdorApplication` does this, in this order:

1. **Reads the features.** The `features` prop, else every feature bound under `CoreBindings.FEATURES`.
2. **Mounts resources and routes.** `Feature.mount({ features, resources, routes })` puts the application's own resources and routes first, then each feature's. A duplicate resource name, a duplicate route path, a route whose path is `/<resource name>`, a route with neither `id` nor `path`, and a route with both `access` and `auth: { use: false }` throw. See [Mount order and conflict checks](./features#mount-order-and-conflict-checks).
3. **Resolves the providers** the `BaseArdorApplication` bound. A prop you pass wins over the one the container resolved.
   - `CoreBindings.DEFAULT_REST_DATA_PROVIDER`: an `IDataProvider`, which extends react-admin's nine data methods with `send`, `getNetworkService` and `getDataSourceAuth`. Needs `REST_DATA_PROVIDER_OPTIONS`. See [Data provider](./data-provider).
   - `CoreBindings.DEFAULT_AUTH_PROVIDER`: resolved only when `AUTH_PROVIDER_OPTIONS` is `{ use: true }`. Unbound, or `{ use: false }`, react-admin runs without an auth provider, so every page is public. See [Auth provider](./auth-provider).
   - `CoreBindings.DEFAULT_I18N_PROVIDER`: the `I18nProvider`. `I18N_PROVIDER_OPTIONS` is optional: unbound, the application is English only. See [i18n](./i18n).
4. **Empties the query cache** when the user signs out and when another user signs in, so one user never sees the data of another. The shell makes the cache when you pass no `queryClient`.
5. **Checks the routes with `access` or `auth: { use: true }`, and `requireAuth`.** A route with `access` needs sign-in and a permission provider that can answer. A route with `auth: { use: true }` needs sign-in only. `requireAuth` needs sign-in for every page. Without it, mounting throws `[ArdorApplication] The route '<path>' has access, ...` or `... has auth: { use: true }, ...` and names the route, or `[ArdorApplication] requireAuth is set, ...`, so no page stays open by mistake.
6. **Loads the messages.** While a feature's lazy messages (or those of your own i18n source) for the current or fallback locale load, `suspense` renders instead of react-admin. A failed load is thrown from render.
7. **Renders the tree.** `ApplicationContext.Provider` (`{ container, logger }`), the Redux provider (only when you pass `reduxStore`) and `React.Suspense` wrap react-admin's `CoreAdmin`. Each resource mounts under `<Resource />` with its `show` and `edit` pages behind their own access check. Routes mount under `<CustomRoutes>`, and routes with `layout: { use: false }` under a second `<CustomRoutes noLayout>`; under `requireAuth` such a page still waits for sign-in unless it sets `auth: { use: false }`. Each route page has its own `React.Suspense` with the same fallback, so a `React.lazy` page shows `suspense` inside the layout.

```tsx
import { type Store } from '@reduxjs/toolkit';
import { ArdorApplication, type BaseArdorApplication } from '@venizia/ardor';

export function renderAdmin(application: BaseArdorApplication, reduxStore: Store) {
  return (
    <ArdorApplication
      container={application}
      reduxStore={reduxStore}
      suspense={<div>Loading...</div>}
      resources={[{ name: 'products' }]}
    />
  );
}
```

## Errors

The messages of `start()`, `registerArtifacts()`, `bindingList()`, the by-hand methods and the artifact groups are listed, each whole, with its cause and fix, in [Auto boot errors](../guides/core-concepts/auto-boot-errors). The `[features]` messages are in [Features: Mount order and conflict checks](./features#mount-order-and-conflict-checks); the messages of `postConfigure()` are under [A provider could not be built](../guides/core-concepts/auto-boot-errors#a-provider-could-not-be-built).

## Related

- [Application Guide](../guides/core-concepts/application): Architectural overview of the ARDOR container and component tree
- [Configuration Guide](../guides/core-concepts/configuration): Using `@configuration()` classes and `@provide` methods
- [Binding keys](./binding-keys): CoreBindings reference and key conventions
- [Features](./features): Feature packages, routing, resources, and translation modules
