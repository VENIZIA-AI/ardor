---
type: Concept
title: Application lifecycle
description: How an ARDOR application boots through start(), preConfigure and postConfigure, and how ArdorApplication resolves providers from the container.
resource: packages/kernel/src/application/abstract.ts
tags: [architecture, application, lifecycle, container, kernel]
---

# Application lifecycle

ARDOR applications are built by subclassing `BaseArdorApplication` (from `@venizia/ardor-admin`), which extends the kernel's `AbstractArdorApplication`, which extends the IGNIS `Container` itself (see [DI in the browser](/architecture/di-in-the-browser.md)). There is no separate app object wrapping a container - the application instance *is* the container. This is why an app can call `this.bind(...)` and `this.get(...)` directly on itself.

## start()

`start()` is the single entry point and it is the only method you call from outside:

```ts
async start() {
  await this.preConfigure();
  await this.registerConfigurations();
  await this.registerDataSources();
  await this.registerComponents();
  await this.registerContributedDataSources();
  await this.postConfigure();
}
```

The steps of `start()` are awaited in sequence: `preConfigure()`, the four IGNIS sweeps (`registerConfigurations`, `registerDataSources`, `registerComponents`, `registerContributedDataSources`), then `postConfigure()`. The sweeps build every class under `configurations.`, `datasources.` and `components.` and call its `configure(options)`, so a class registered after the sweeps is never configured. `preConfigure()` alone does not run the sweeps. `start()` runs once: a second call throws.

## preConfigure()

The default `preConfigure()` in `AbstractArdorApplication` does seven things, in order:

1. Binds `CoreBindings.APPLICATION_INSTANCE` to `this` - the container can hand itself out as a value.
2. Checks what `this.getAppInfo()` returns (`ApplicationInfoGuard`, `packages/kernel/src/application/info.guard.ts`: a non-blank string `name`, a string `version`, and an `id` that `LocalStorageKeys.scoped` accepts; a failure throws, so `start()` rejects) and binds it to `CoreBindings.APPLICATION_INFO`. `getAppInfo()` is a `TValueOrPromise<IApplicationInfo>`: a promise is awaited, and the resolved value is what gets bound. Steps 3 to 7 run after that bind.
3. Calls `this.bindDefaults()`, a protected hook that is empty in the kernel. `BaseArdorApplication` overrides it to bind four SINGLETON defaults: `DEFAULT_AUTH_SERVICE` to `DefaultAuthService` (`toClass`), and `DEFAULT_REST_DATA_PROVIDER`, `DEFAULT_I18N_PROVIDER`, `DEFAULT_AUTH_PROVIDER` to `DefaultRestDataProvider`, `DefaultI18nProvider`, `DefaultAuthProvider` (`toProvider`, which instantiates the class and returns `value(container)`). The kernel cannot import those classes, so the override lives in admin.
4. Registers exactly what the application lists, with IGNIS's `this.registerArtifacts()`: what `artifacts()` returns (an index, a group such as `AutoArtifacts`, `{ when, index }`, or arrays of them, the input of IGNIS's `configs.artifacts`) and each feature's `artifacts`; the application's list goes first, then each feature's, and the classes a feature lists in `configurations` follow the `configurations` its `artifacts` already hold. Each class binds under the key its stereotype recorded, in the scope it declares (singleton by default). For a `@configuration()` class it also binds each `@provide({ key })` method under its key, as a lazy provider, SINGLETON unless the decorator passes a `scope` - the same as IGNIS's `bindProvidedKeys`. An application that lists nothing registers nothing: a stereotype alone binds no class. At the end of `preConfigure()` the application lists the decorated classes it did not register: a WARN when it registered nothing at all (it relied on discovery), a DEBUG line otherwise, because the list also holds the classes of another application on the same page.
5. Calls `this.registerFeatures({ features: this.features() })`, which checks each feature name is unique and binds the list (see [feature modules](/architecture/feature-modules.md)).
6. Binds every entry of `this.bindingList()` - a record of literal key to class, empty by default - with `toClass(...)` as a singleton, recording each key on its class.
7. Returns `this.bindContext()` - an abstract method every concrete application must implement. It binds the provider options (`REST_DATA_PROVIDER_OPTIONS` is the one a minimal app needs; `AUTH_PROVIDER_OPTIONS` `{ use: true }` turns sign-in on; `I18N_PROVIDER_OPTIONS` is optional), unless a `@configuration()` class provides them, and application artifacts get bound by hand with `this.service(X)`, `this.repository(X)`, `this.dataSource(X)`, `this.component(X)`.

Steps 3 to 7 run from least explicit to most explicit, and a later bind on the same key replaces the earlier one: defaults, then the listed classes and `@provide`, then features, then `bindingList()`, then `bindContext()`. So a `@provide` method replaces a default, a `bindingList()` entry overrides a listed class on the same key, and a manual `this.bind(...)` in `bindContext()` overrides all of them. A class declared `allowOverride: false` is replaced by `bindContext()` only: `bindingList()` throws for it. Replacing a default is one line in `bindContext()`: `this.bind({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }).toProvider(CountRestDataProvider).setScope(BindingScopes.SINGLETON)`. See [binding key namespaces](/conventions/binding-key-namespaces.md) for when to reach for each form.

Because `bindContext()` can be async and its return value is what `preConfigure()` returns, `start()`'s `await this.preConfigure()` also waits for `bindContext()` to finish. This ordering matters: any subclass overriding `preConfigure()` must call `super.preConfigure()`, or none of the seven steps happen - not the two core bindings, not the defaults, not the listed-class and `bindingList()` registrations, and not `bindContext()`.

## postConfigure()

A no-op by default. It exists as a hook for work that depends on bindings made in `bindContext()` - for example resolving a service and calling an async initializer on it. Because it runs after `preConfigure()` fully resolves, everything bound in `bindContext()` is safe to `get()` here. `ApplicationProvider.assertConfigured({ container })` (`packages/admin/src/application/providers.ts`) is meant to be called here: it resolves the providers `ArdorApplication` resolves and throws an error naming the unbound key, so a missing binding fails at boot.

## Registration by hand

Registration helpers on the application, not lifecycle steps, called from inside `bindContext()`.

`service(X)`, `repository(X)`, `dataSource(X)` and `component(X)` bind one class under `opts.binding`, else the class's stereotype `binding`, else `<namespace>.<ClassName>`. Each records that key on the class, so `{ target }` resolves it, and returns the `Binding`. The scope is `opts.scope`, else the stereotype's, else `BindingScopes.SINGLETON`, so every component shares one instance. `allowOverride: false` throws instead of replacing an existing binding.

The older `injectable(scope, value, tags?)` was removed in 0.4.8; `IArdorApplication` is picked from the class, so the interface cannot drift from it. See [binding key namespaces](/conventions/binding-key-namespaces.md).

## How ArdorApplication (React) consumes the container

The `ArdorApplication` React component, from the admin package, is handed a fully-started application's container as a prop. It does not call `start()`, `bindContext()`, or any lifecycle method itself - by the time React sees the container, `preConfigure()` and `postConfigure()` have already completed.

Inside `ArdorApplication`, `ApplicationProvider.resolve` (`packages/admin/src/application/providers.ts`) resolves three bindings by key from the container:

- `CoreBindings.DEFAULT_REST_DATA_PROVIDER` for the data provider
- `CoreBindings.DEFAULT_AUTH_PROVIDER` for the auth provider - only when `CoreBindings.AUTH_PROVIDER_OPTIONS` is `{ use: true }`. Unbound or `{ use: false }`, `authProvider` is left out (though `BaseArdorApplication` bound one) and react-admin runs with no sign-in; `isAuthRequired: true` then throws
- `CoreBindings.DEFAULT_I18N_PROVIDER` for the i18n provider

The remaining props are spread after these three resolved values, so an explicit `dataProvider`, `authProvider` or `i18nProvider` prop overrides the bound one. The result is fed to react-admin's `CoreAdmin`.

The tree it mounts, outermost first:

- `ApplicationContext.Provider`, whose value (`IApplicationContextValue`) carries the container and an IGNIS `ILogger`: the `logger` prop of `ArdorApplication`, else a console logger named `ArdorApplication` (built once, not per render) - see [debugging](/process/debugging.md). Hooks throughout the tree call `container.get(...)` through it for anything else the application bound.
- A react-redux `Provider` over `reduxStore`, mounted only when the prop is passed.
- `React.Suspense` with `suspense` as its fallback.
- `CoreAdmin` with `adminProps`. Each custom route page sits in its own `React.Suspense` with the same
  fallback, so a `React.lazy` page suspends inside the layout and the layout stays mounted.

See [hooks and context](/architecture/hooks-and-context.md) for how components reach back into the container, and [the public surface](/reference/public-surface.md) for the providers and hooks each package exports.

Because `ArdorApplication` resolves these bindings unconditionally, an application must bind all three default provider keys before `start()` finishes, or the React tree fails to mount - even when it passes its own provider props, since the three `container.get(...)` calls still run.
