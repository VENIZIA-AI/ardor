---
title: Application
description: Understand the ARDOR application container, the start() lifecycle, and how ArdorApplication mounts the React tree.
---

# Application

An ARDOR application pairs a `BaseArdorApplication` inversion-of-control container with an `<ArdorApplication />` React root component that mounts react-admin. To start the application, extend `BaseArdorApplication`, call `await application.start()`, and pass the container to `<ArdorApplication />`.

Create `src/application.ts`:

<<< @/../../../examples/5-mins-qs/src/application.ts{ts}

Create `src/main.tsx`:

<<< @/../../../examples/5-mins-qs/src/main.tsx{tsx}

> [!NOTE]
> For the complete API contract and method signatures, see the [Application Reference](../../references/application).

## BaseArdorApplication

`BaseArdorApplication` extends `AbstractArdorApplication`, which extends the IGNIS `Container`. The application instance is the container; call `this.bind(...)` and `this.get(...)` directly on it. A package that needs only the kernel extends `AbstractArdorApplication`.

`BaseArdorApplication` binds the default providers itself (the REST data, auth and i18n providers and the auth service), each a singleton, before anything of the application. The application binds only their options (see [Providers](./providers)).

Subclasses implement two abstract methods:

- **`getAppInfo()`**: Returns an `IApplicationInfo` object containing `name`, `version`, and `description`, and optionally an `id` that scopes the session and store keys in browser storage to this application. `preConfigure()` binds this metadata under `CoreBindings.APPLICATION_INFO`. Return the object, or a promise of it: `preConfigure()` waits for a promise before it binds the rest.
- **`bindContext()`**: Hook for registering container bindings by hand (such as `this.service()`, `this.repository()`, `this.dataSource()`, `this.component()`, or `this.bind()`). Bindings placed here override any binding declared by a configuration class, stereotype decorator, feature or `bindingList()`, including a class declared `allowOverride: false`.

## The start() Lifecycle

The `start()` method awaits three steps in order:

1. **`preConfigure()`**: Directly binds `CoreBindings.APPLICATION_INSTANCE` and `CoreBindings.APPLICATION_INFO`. It then binds the default providers, registers what `artifacts()` and `features()` list and their `@provide` methods, binds the features under `CoreBindings.FEATURES`, and runs `bindingList()` and `bindContext()`. For details, see [The bind order](./configuration#the-bind-order).
2. **The sweeps**: Resolve the bindings of the namespaces `configurations`, `datasources` and `components` and call `configure(options)` on the classes that have it; a second pass configures the datasources that components contributed. Auto boot lists the four sweeps in [What happens at start](./auto-boot#what-happens-at-start).
3. **`postConfigure()`**: Runs after the sweeps. It is declared in `AbstractArdorApplication` and empty there; `BaseArdorApplication` overrides it to call `ApplicationProvider.assertConfigured`, which resolves the providers so a missing options binding rejects `start()` and not the first render. A subclass that overrides `postConfigure()` for post-startup logic, like cache warmups or runtime checks, calls `super.postConfigure()` first.

## ArdorApplication on Render

`ArdorApplication` connects the started container to react-admin. When it renders, it mounts the application's resources and routes and then each feature's, resolves the data, auth and i18n providers from the container, and waits for lazy messages. Then it renders react-admin inside the application context. The steps in order, and what throws at mount, are in [Render Lifecycle](../../references/application#render-lifecycle).

## Application Props

`ArdorApplication` accepts `IArdorApplicationProps` props, extending `CoreAdminProps` (omitting `children`). Each prop, with its type and whether it is required, is in the [Application reference](../../references/application#props).

## Next Steps

- Learn how configuration classes bind options and providers: [Configuration](./configuration)
- Configure framework providers: [Providers](./providers)
- Register resource definitions and custom pages: [Resources and Pages](./resources-and-pages)
- Explore dependency injection with hooks and services: [Dependency Injection](./dependency-injection)
