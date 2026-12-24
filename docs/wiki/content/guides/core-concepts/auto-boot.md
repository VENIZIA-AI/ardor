---
title: Auto boot
description: How an ARDOR app finds its decorated classes at build time, binds them at start, and what to do when a class is not found.
---

# Auto boot

Auto boot lists your decorated classes without maintaining a list by hand. A Vite plugin scans `src/` at build time, collects classes with a stereotype (`@service()`, `@repository()`, and the rest), and pins each class name against minification. `artifacts()` returns that list as `AutoArtifacts`, and the application registers only what `artifacts()` and `features()` list.

Decorators only record classes on a page-wide list. When a host and a remote run on the same page, each application registers only what it lists. An application that lists nothing registers nothing.

## What it does for you

The plugin does three build-time jobs:

| Job | Why it matters |
| --- | --- |
| Scans `src/` and builds the class index | `AutoArtifacts` lists this package's `src` only; for others see [Kits and features](#kits-and-features) |
| Serves `@venizia/ignis-boot/auto` and imports every class | Prevents bundlers from dropping modules nothing else imports |
| Pins the name of each scanned class | Binding keys default to `<namespace>.<ClassName>`, and minifiers rename classes |

## Set it up

**1. Install the build tool as a dev dependency.**

```bash
bun add -d @venizia/ignis-boot@next
```

**2. Add the plugin to `vite.config.ts`.**

<<< @/../../../examples/5-mins-qs/.configs/builders/vite.config.ts{ts}

`IgnisArtifactsVitePlugin.create()` accepts one option, `root` (defaults to the `src` beside the `package.json` above Vite's root). It pins class names and adds `@venizia/ignis-boot` to `optimizeDeps.exclude` automatically.

**3. Return `AutoArtifacts` from `artifacts()` in `src/application.ts`.**

<<< @/../../../examples/5-mins-qs/src/application.ts{ts}

**4. Build and run.**

```bash
bun run server:dev   # scans src/ when the dev server starts
bun run compile      # inlines the index into the bundle
```

Restart the dev server after adding a stereotype to an existing class or adding a new decorated file under `src/`.

## What the scan lists

The scanner reads `.ts` and `.tsx` source text under `root` without running your code. It follows re-exports from `@venizia/ardor` and the IGNIS packages.

| Decorator | Index field | Bound under |
| --- | --- | --- |
| `@configuration()` | `configurations` | `configurations.<ClassName>` |
| `@datasource()` | `dataSources` | `datasources.<ClassName>` |
| `@component()` | `components` | `components.<ClassName>` |
| `@repository(...)` | `repositories` | `repositories.<ClassName>` |
| `@service()` | `services` | `services.<ClassName>` |

`@model()` is scanned but never listed. `@controller()` is for browser IPC controllers, not HTTP routes. There is no `@provider()` decorator: framework providers are bound by `CoreBindings` keys; a class enters `providers` only with `binding: { namespace: BindingNamespaces.PROVIDER, key }`.

What the scan skips:

| What | Behavior |
| --- | --- |
| `.d.ts`, `**/__tests__/**`, `**/*.test.ts(x)`, `**/*.spec.ts(x)`, `**/generated/**` | Silent: decorated classes in tests register nothing |
| `abstract` class | Build warning (`Skipped ... \| abstract`) |
| Non-named export (default export or unexported class) | Build warning (`Skipped ... \| not a named export`) |
| Unreadable `ArtifactTypes.define` or non-literal `@injectable` type | Build warning; see [Auto boot errors](./auto-boot-errors) |

Three rules follow:

- **One class, one stereotype.** Two stereotypes fail the build.
- **Export under the class's own name.** `export class ClockService {}` works; `export { ClockService as Clock }` fails with `[MISSING_EXPORT]`.
- **Keep decorated classes under the scan root.** Packages outside `root` are not scanned; see [Kits and features](#kits-and-features).

## What happens at start

`await application.start()` runs:

1. `preConfigure()` binds defaults, listed classes, features, `bindingList()`, and `bindContext()` in [The bind order](./configuration#the-bind-order).
2. `preConfigure()` reports any decorated classes this application did not register (warning when nothing was registered, debug line otherwise).
3. Four IGNIS sweeps run in order: `registerConfigurations`, `registerDataSources`, `registerComponents`, and `registerContributedDataSources`. Each resolves one namespace and calls `configure(options)` on classes that define it.
4. `postConfigure()` runs last.

- **Key**: Uses `binding: { namespace, key }` when given, else `<namespace>.<ClassName>`. Resolve by class (`{ target }`) so you rarely write keys.
- **Scope**: `BindingScopes.SINGLETON` unless the stereotype sets another scope (or a custom `ArtifactTypes.define` supplies a default).
- **`when`**: `@service({ when: ({ application }) => ... })` accepts a boolean or promise. Returning `false` skips the class and its `@provide` methods.
- **Collisions**: Two classes on one key fail `start()`, whether derived (for example from minification) or pinned. A class with `allowOverride: false` can be replaced only in `bindContext()`; `bindingList()` throws for it.

## Lazy and eager in the browser

Because the generated index statically imports every decorated class under `root`, **every decorated class loads in the initial bundle**. Keep lazy code out of stereotyped classes: put route screens in plain components loaded with `React.lazy`, and keep logic in services. A class first imported after `start()` is never bound.

## Kits and features

`AutoArtifacts` scans only your own `src`. Bring in a workspace package with a feature or `ArtifactGroup`. Packages installed from a registry are never scanned; register them in `bindContext()`.

**Feature.** `Feature.define` takes `artifacts` by value, and the application mounts it in `features()`:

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

// Not shown: CoreBindings.REST_DATA_PROVIDER_OPTIONS, required by start().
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

**Artifact group.** `ArtifactGroup` (from `@venizia/ignis-kernel/metadata`) collects classes at build time. Use `ArtifactGroup.application()` for a whole package or `ArtifactGroup.define({ folder: 'orders' })` for one folder. Pass a string literal for `folder`, keep `ArtifactGroup` imported under its own name, and return groups beside `AutoArtifacts` in an array:

```ts
import 'reflect-metadata';

import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';
import {
  BaseArdorApplication,
  type IApplicationInfo,
  type TArtifactIndexInput,
} from '@venizia/ardor';

export const OrdersGroup = ArtifactGroup.define({ folder: 'orders' });

// Not shown: IgnisArtifactsVitePlugin, an 'orders' folder, and CoreBindings.REST_DATA_PROVIDER_OPTIONS.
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

A group has no `when`; put `when` on each stereotype instead. A shared class that needs an app-only binding must either gate itself with `when` or inject it with `@inject({ key, isOptional: true })`, because `assertArdorApplicationBoots` resolves every binding across all five namespaces.

> [!WARNING]
> Keep `src/application.ts` free of decorated classes. The module that imports `AutoArtifacts` must not define a stereotyped class, and no stereotyped class module may import it. That cycle puts `undefined` in the class list during module evaluation and breaks startup.

## Registering and resolving

To register without the plugin or stereotypes, call `this.service()`, `this.repository()`, `this.dataSource()`, or `this.component()` in `bindContext()`, or use `bindingList()`; see [Configuration](./configuration#other-ways-to-bind). Resolve classes in React with `{ target }` hooks such as `useService({ target })`; see [Dependency injection](./dependency-injection).

For every scan, registration, mount, and hook message, see [Auto boot errors](./auto-boot-errors).
