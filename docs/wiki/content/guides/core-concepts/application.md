---
title: Application
description: Understand the ARDOR application container, the start() lifecycle, and how ArdorApplication mounts the React tree.
---

# Application

An ARDOR application pairs a `BaseArdorApplication` container with an `<ArdorApplication />` React root component that mounts react-admin. Extend `BaseArdorApplication`, call `await application.start()`, and pass the container to `<ArdorApplication />`.

Create `src/application.ts`:

<<< @/../../../examples/5-mins-qs/src/application.ts{ts}

Create `src/main.tsx`:

<<< @/../../../examples/5-mins-qs/src/main.tsx{tsx}

## BaseArdorApplication

`BaseArdorApplication` extends `AbstractArdorApplication`, which extends the IGNIS `Container`. The application instance is the container, so call `this.bind(...)` and `this.get(...)` directly on it. A package that needs only the kernel extends `AbstractArdorApplication`.

`BaseArdorApplication` binds the default providers (REST data, auth, i18n, and `DefaultAuthService`) as singletons before any binding of your application. Your application binds only their options (see [Providers](./providers)).

Subclasses implement two abstract methods:

- **`getAppInfo()`**: Returns an `IApplicationInfo` object (or a promise of one) with `name`, `version`, `description`, and optional `id`. `preConfigure()` awaits it and binds it under `CoreBindings.APPLICATION_INFO`. Set `id` when several applications share an origin so browser storage keys stay isolated.
- **`bindContext()`**: Registers bindings by hand (`this.service()`, `this.repository()`, `this.dataSource()`, `this.component()`, or `this.bind()`). Bindings here override any earlier binding, including one marked `allowOverride: false`.

## The start() Lifecycle

`start()` awaits three phases in order:

1. **`preConfigure()`**: Binds the container, app info, defaults, `artifacts()`, `features()`, `bindingList()`, and `bindContext()` in [The bind order](./configuration#the-bind-order).
2. **Sweeps**: Configures `configurations`, `datasources`, `components`, and component-contributed datasources. See [What happens at start](./auto-boot#what-happens-at-start).
3. **`postConfigure()`**: Empty in `AbstractArdorApplication`. `BaseArdorApplication` overrides it to run `ApplicationProvider.assertConfigured`, rejecting `start()` when required provider options are missing or invalid. Subclasses that override `postConfigure()` call `super.postConfigure()` first.

## ArdorApplication on Render

When `<ArdorApplication />` renders, it mounts application and feature resources and routes, resolves the providers from the container, waits for lazy locale messages, and renders react-admin inside the application context. See [Render Lifecycle](../../references/application#render-lifecycle) for the exact steps and mount errors.

`IArdorApplicationProps` extends `CoreAdminProps` (omitting `children`); see [Application Props](../../references/application#props).

## Next Steps

- [Configuration](./configuration): `@configuration()`, `@provide()`, and the bind order
- [Providers](./providers): Default providers, overrides, and leaving auth out
- [Resources and Pages](./resources-and-pages): Resource screens and custom routes
