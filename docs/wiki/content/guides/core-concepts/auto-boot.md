---
title: Auto boot
description: How an ARDOR app finds its decorated classes at build time, binds them at start, and what to do when a class is not found.
---

# Auto boot

Auto boot lists your decorated classes without a list kept by hand. A Vite plugin reads `src/` at build time, builds the list of classes that carry a stereotype (`@service()`, `@repository()` and the rest), and keeps each class name from being renamed. `artifacts()` returns that list as `AutoArtifacts`, and the application registers exactly what `artifacts()` and `features()` list. An application that lists nothing registers nothing.

This page is for the person who sets up an app, adds a feature package, or reads a `[artifacts]` error. The container itself (bindings, scopes, `@inject`) is in [Dependency injection](./dependency-injection), and the order of `start()` is in [Application](./application).

## What it does for you

The plugin does three jobs, all at build time:

| Job | Why it matters |
|---|---|
| It scans `src/` and builds the index of decorated classes | `AutoArtifacts` lists every class in this package's `src`; for others see [Kits and features](#kits-and-features) |
| It serves that index as the module `@venizia/ignis-boot/auto` and imports every class in it | A bundler drops a module that nothing imports; the index imports them all, so the decorators run |
| It pins the name of each scanned class | A binding key is built from the class name (`services.ClockService`), and a minifier renames classes |

The decorators only record a class on a list shared by the whole page. That list is not what an application registers: a host (the main application) and a remote (an application loaded into it) on one page are two applications, and each registers only the classes it lists. Without `AutoArtifacts` (or another list) an application registers nothing.

## Set it up

Four things, in this order.

**1. Install the build tool as a dev dependency.**

```bash
bun add -d @venizia/ignis-boot@next
```

**2. Add the plugin to `vite.config.ts`.**

<<< @/../../../examples/5-mins-qs/.configs/builders/vite.config.ts{ts}

`IgnisArtifactsVitePlugin.create()` has one option, `root`: the folder to scan. Without it the plugin scans the `src` that sits beside the `package.json` above Vite's root. The app preset passes `root: 'src'` because its Vite `root` is `src` too. The plugin pins class names and sets `optimizeDeps.exclude` for `@venizia/ignis-boot` by itself; there is nothing else to configure.

**3. Return `AutoArtifacts` from `artifacts()` in `src/application.ts`.** Its type is `TArtifactIndexInput`, the same input as IGNIS's `configs.artifacts`.

<<< @/../../../examples/5-mins-qs/src/application.ts{ts}

**4. Build and run.**

```bash
bun run server:dev   # vite dev server: scans src/ when it starts
bun run compile      # vite build: the index is inlined into the bundle
```

Restart the dev server after you add a decorator to a class that had none: the scan runs when the server starts. A decorated file you add later under `src/` is picked up the same way, on the next start.

## What the scan lists

The scanner reads the source text of every `.ts` and `.tsx` file under the scan root and looks for a class with a stereotype decorator. It never runs your code.

| Decorator | Index field | Bound under |
|---|---|---|
| `@configuration()` | `configurations` | `configurations.<ClassName>` |
| `@datasource()` | `dataSources` | `datasources.<ClassName>` |
| `@component()` | `components` | `components.<ClassName>` |
| `@repository(...)` | `repositories` | `repositories.<ClassName>` |
| `@service()` | `services` | `services.<ClassName>` |

The scan lists these classes; the application registers them because `artifacts()` returns the list.

`@model()` is scanned but never listed. `@controller()` is for IPC controllers in a browser app, not HTTP routes. There is no `@provider()`: the providers of ARDOR are bound by key (`CoreBindings.DEFAULT_REST_DATA_PROVIDER` and the others) and by the app's `bindContext()`. A class reaches the `providers` namespace only through `binding: { namespace: BindingNamespaces.PROVIDER, key }` on its stereotype.

The scanner finds a decorator imported from `@venizia/ardor` as well as from the IGNIS packages: it follows re-exports.

What it skips:

| What | How you know |
|---|---|
| `.d.ts` files, `**/__tests__/**`, `**/*.test.ts(x)`, `**/*.spec.ts(x)`, `**/generated/**` | Silent: a test file with a decorated class registers nothing |
| An `abstract` class | A warning: `Skipped <Class> in <file> \| abstract` |
| A class that is not a named export (a default export, or a class with no `export`) | A warning: `Skipped <Class> in <file> \| not a named export` |
| A class whose decorator comes from an `ArtifactTypes.define` the scanner cannot read | A warning, see [Auto boot errors](./auto-boot-errors) |

Three rules follow from that.

- **One class, one stereotype.** A class with two stereotypes stops the build: `[ArtifactScanner] <file> | class X carries 2 stereotypes (service, repository) - one class is one artifact`.
- **Export the class under its own name.** `export class ClockService {}` is right. `class ClockService {}` followed by `export { ClockService as Clock }` is found, then imported by its own name, and the build fails with `[MISSING_EXPORT] "ClockService" is not exported by ...`.
- **A decorated class needs a file the scan root reaches.** A class in another package is not scanned; see [Kits and features](#kits-and-features).

## What happens at start

`await application.start()` runs these steps in order (the lifecycle is in [Application](./application)):

1. `preConfigure()` binds the defaults, the listed classes, the features, `bindingList()` and `bindContext()`, in the order of [The bind order](./configuration#the-bind-order). A later bind on the same key replaces an earlier one.
2. At the end of `preConfigure()` the application lists the decorated classes it did not register: a warning when it registered nothing at all, a debug line otherwise (see [When it does not work](#when-it-does-not-work)).
3. The IGNIS sweeps run: `registerConfigurations`, `registerDataSources`, `registerComponents` and `registerContributedDataSources`. Each resolves the bindings of one namespace and calls `configure(options)` on the classes that have it.
4. `postConfigure()` runs last.

`registerArtifacts` binds the classes the index lists. The index imports each class module, so the decorators have run; a class that is not in the index, or in a feature, is not bound, whatever its decorator says.

**The key.** A class is bound under `binding: { namespace, key }` when its stereotype gives one, else under `<namespace>.<ClassName>` (the table above). `bindingList()` binds a class under the literal key you write. You rarely write a key for a class: resolve it by the class, and the container finds the key (`useService({ target: ClockService })`).

**The scope.** A class is a singleton unless its stereotype says otherwise (`@service({ scope: BindingScopes.TRANSIENT })`). A class of your own artifact type, declared with `ArtifactTypes.define({ type, namespace, scope })` from IGNIS, takes the scope of that definition when its own options give none.

**`when`.** A stereotype option `when` decides whether the class is bound: `@service({ when: ({ application }) => ... })`. It may return a boolean or a promise; `start()` awaits it. A class whose `when` returns `false` is left out, with its `@provide` methods.

**Collisions.** Two different classes that end up on one key stop `start()`. A derived key collides when two classes share a name (a minifier can cause that); a pinned key collides when two classes claim the same `binding: { namespace, key }`. A class declared `allowOverride: false` is replaced by `bindContext()` only: `bindingList()` throws for it.

## Lazy and eager in the browser

The plugin replaces `@venizia/ignis-boot/auto` with a static import of the generated index, so the bundler cannot drop a class that nothing else imports. **Every decorated class under the scan root is in the initial bundle**, wherever it is used. A class that only one lazy route needs still loads on the first screen.

Keep lazy code lazy by keeping it out of stereotyped classes: a page is a plain component and is imported by its route (`React.lazy`), a service holds the logic the page calls. A class that is first imported after `start()`, such as a module loaded by a lazy route, is never bound: list it before `start()`, or bind it by hand.

Import `AutoArtifacts` only where the application class is defined (`src/application.ts`).

## Kits and features

A shared package has its own classes. Two ways to bring them in. `AutoArtifacts` scans only your own `src`. A workspace package (its real path is outside `node_modules`) comes in through `ArtifactGroup.define({ folder })` or a feature that lists its classes. A package installed from a registry is not scanned: register its classes by hand in `bindContext()`.

**A feature lists its classes.** `Feature.define({ ... })` takes `artifacts`, the classes of the feature by value, in the same shape as the index (`services`, `repositories`, `dataSources`, `components`, `configurations`). The application registers them with its own, and mounts the feature in `features()`. This is the way to ship a feature as its own package; [Features](../../references/features) has the other fields.

```ts
import { BaseArdorApplication, Feature, type IApplicationInfo, service } from '@venizia/ardor';

@service()
export class OrdersService {
  count(): number {
    return 0;
  }
}

export const OrdersFeature = Feature.define({
  name: 'orders',
  artifacts: { services: [OrdersService] },
});

// Not shown: the options of the data provider (CoreBindings.REST_DATA_PROVIDER_OPTIONS), which start() needs.
export class Application extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'The shop' };
  }

  override features() {
    return [OrdersFeature];
  }

  bindContext(): void {}
}
```

**An artifact group.** `ArtifactGroup` is exported from `@venizia/ignis-kernel/metadata`. `ArtifactGroup.application()` is every decorated class of the package that calls it, and `ArtifactGroup.define({ folder: 'orders' })` is the decorated classes under a folder of that name in the package that defines it. The plugin writes the class lists into the call at build time (it needs the folder as a string literal and `ArtifactGroup` imported under its own name), and `artifacts()` takes the group beside `AutoArtifacts`, in an array:

```ts
import 'reflect-metadata';

import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';

import {
  BaseArdorApplication,
  type IApplicationInfo,
  type TArtifactIndexInput,
} from '@venizia/ardor';

export const OrdersGroup = ArtifactGroup.define({ folder: 'orders' });

// Not started here: the group needs an 'orders' folder with a decorated class and IgnisArtifactsVitePlugin in the Vite build, and start() also needs CoreBindings.REST_DATA_PROVIDER_OPTIONS.
export class Application extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'The shop' };
  }

  override artifacts(): TArtifactIndexInput {
    return [OrdersGroup];
  }

  bindContext(): void {}
}
```

Several groups compose in the same array: `[AutoArtifacts, OrdersGroup, BillingGroup]`. A group has no `when`; the `when` of a stereotype is the way to leave a class out. A class that is first imported after `start()` is not bound, in a group as anywhere else.

**`artifacts()` and `features()` choose what is bound.** The application registers the classes they list and no others, so a host and a remote on one page do not bind each other's classes. A hand-written index types a component as IGNIS's `BaseComponent`. A configuration, here and in a feature, is a class decorated with `@configuration()`; it may extend `BaseConfiguration` or be a plain class. Bindings are lazy, so a listed class nobody resolves costs nothing. A class that needs a binding only some applications provide (a kit class that reads an app-only service) must say so itself:

- gate it with `when`, reading the application config: `@service({ when: ({ application }) => ... })` leaves it unbound where the config says no; or
- inject the app-only binding with `@inject({ key, isOptional: true })`, so the class resolves without it.

`assertArdorApplicationBoots` (from `@venizia/ardor/testing`, see [Testing](../../references/testing)) resolves every binding of the five namespaces, so a class that needs an app-only binding and is neither gated nor optional fails that test in an application that lacks the binding.

## The rules

- **Keep `src/application.ts` free of decorated classes.** The module that imports `AutoArtifacts` must not define a class with a stereotype, and no module that defines one may import it.
- **Why a cycle breaks the app.** The index imports your class modules while the module that imports the index is still being evaluated. If a class module imports that module back, the class list holds `undefined` when the index is built, and the registration fails. Put each decorated class in its own file, and have it import only what it uses.

## Registering by hand

You can register a class without the plugin, and without a stereotype on it (a decorator alone registers nothing): `this.service(X)`, `this.repository(X)`, `this.dataSource(X)` and `this.component(X)` in `bindContext()`, or a literal key in `bindingList()`. The class is resolved by class exactly as a listed one is.

```ts
import { BaseArdorApplication, type IApplicationInfo } from '@venizia/ardor';

export class ClockService {
  now(): number {
    return Date.now();
  }
}

// Not shown: the options of the data provider (CoreBindings.REST_DATA_PROVIDER_OPTIONS), which start() needs.
export class Application extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'clock', version: '1.0.0', description: 'A clock' };
  }

  bindContext(): void {
    this.service(ClockService);
  }
}
```

Prefer it for a very small app, for a test that should bind only what it needs, and for a class that must be bound under a condition the stereotype cannot say. The cost is a list you keep: a class you forget to register is a `No binding key is recorded on ClockService` error where a hook resolves it.

## Resolve what the app bound

Resolve a class by the class: the hook of its namespace takes `{ target }`, infers the type, and checks the namespace.

```tsx
import { service, useService } from '@venizia/ardor';

@service()
export class PriceService {
  total(opts: { quantity: number }): number {
    return opts.quantity * 3;
  }
}

export const Total = () => {
  const prices = useService({ target: PriceService });

  return <span>{prices.total({ quantity: 2 })}</span>;
};
```

`useRepository`, `useComponent`, `useConfiguration` and `useProvider` work the same way. A string key is for a binding that has no class (a value bound by hand, such as the options of a provider): see [Dependency injection](./dependency-injection).

## When it does not work

The most common message is `[artifacts] <Application> did not register <n> decorated class(es)`: return `AutoArtifacts` from `artifacts()` and add `IgnisArtifactsVitePlugin.create()` to `vite.config.ts`. Every message of the scan and of the registration, with its cause and fix, is in [Auto boot errors](./auto-boot-errors).
