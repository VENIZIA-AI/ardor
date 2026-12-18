---
title: Auto boot
description: How an ARDOR app finds its decorated classes at build time, binds them at start, and what to do when a class is not found.
---

# Auto boot

Auto boot is how an app lists its decorated classes without a list kept by hand. A Vite plugin reads your `src/` at build time, builds the list of classes that carry a stereotype (`@service()`, `@repository()` and the rest), puts the list into the bundle and keeps each class name from being renamed. The application registers exactly what `artifacts()` and `features()` list, and `artifacts()` returns that list as `AutoArtifacts`. You add a file with `@service()` on a class and the app has the service. An application that lists nothing registers nothing.

This page is for the person who sets up an app, adds a feature package, or reads a `[artifacts]` error. The container itself (bindings, scopes, `@inject`) is in [Dependency injection](./dependency-injection), and the order of `start()` is in [Application](./application).

## What it does for you

The plugin does three jobs, all at build time:

| Job | Why it matters |
|---|---|
| It scans `src/` and builds the index of decorated classes | `AutoArtifacts` lists every class of this package, with no list to maintain |
| It serves that index as the module `@venizia/ignis-boot/auto` and imports every class in it | A bundler drops a module that nothing imports; the index imports them all, so the decorators run |
| It pins the name of each scanned class | A binding key is built from the class name (`services.ClockService`), and a minifier renames classes |

The decorators only record a class on a list shared by the whole page. That list is not what an application registers: a host and a remote on one page are two applications, and each registers only the classes it lists. Without `AutoArtifacts` (or another list) an application registers nothing.

## Set it up

Four things, in this order.

**1. Install the build tool as a dev dependency.**

```bash
bun add -d @venizia/ignis-boot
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

The scan lists these classes; the application registers them because `artifacts()` returns the list. `@model()` is scanned but never listed. `@controller()` belongs to an IGNIS server and stays empty in a browser app. There is no `@provider()`: the providers of ARDOR are bound by key (`CoreBindings.DEFAULT_REST_DATA_PROVIDER` and the others) and by the app's `bindContext()`. A class reaches the `providers` namespace only through `binding: { namespace: BindingNamespaces.PROVIDER, key }` on its stereotype.

The scanner finds a decorator imported from `@venizia/ardor` as well as from the IGNIS packages: it follows re-exports.

What it skips:

| What | How you know |
|---|---|
| `.d.ts` files, `**/__tests__/**`, `**/*.test.ts(x)`, `**/*.spec.ts(x)`, `**/generated/**` | Silent: a test file with a decorated class registers nothing |
| An `abstract` class | A warning: `Skipped <Class> in <file> \| abstract` |
| A class that is not a named export (a default export, or a class with no `export`) | A warning: `Skipped <Class> in <file> \| not a named export` |

Three rules follow from that.

- **One class, one stereotype.** A class with two stereotypes stops the build: `[ArtifactScanner] <file> | class X carries 2 stereotypes (service, repository) - one class is one artifact`.
- **Export the class under its own name.** `export class ClockService {}` is right. `class ClockService {}` followed by `export { ClockService as Clock }` is found, then imported by its own name, and the build fails with `[MISSING_EXPORT] "ClockService" is not exported by ...`.
- **A decorated class needs a file the scan root reaches.** A class in another package is not scanned; see [Kits and features](#kits-and-features).

## What happens at start

`await application.start()` runs these steps in order (the whole order is in [Application](./application)):

1. `preConfigure()` binds, from the least explicit to the most explicit, so a later bind on the same key replaces the earlier one: the defaults, then the `configurations` of the features, then the classes that `artifacts()` and the `artifacts` of each feature list (through `registerArtifacts`, which resolves a group such as `AutoArtifacts`), then the features, then `bindingList()`, then `bindContext()`.
2. At the end of `preConfigure()` the application lists the decorated classes it did not register: a warning when it registered nothing at all, a debug line otherwise (see [When it does not work](#when-it-does-not-work)).
3. The IGNIS sweeps run: `registerConfigurations`, `registerDataSources`, `registerComponents` and `registerContributedDataSources`. Each builds the classes under `configurations.`, `datasources.` and `components.` and calls `configure(options)`.
4. `postConfigure()` runs last.

`registerArtifacts` binds the classes the index lists. The index imports each class module, so the decorators have run; a class that is not in the index, or in a feature, is not bound, whatever its decorator says.

**The key.** A class is bound under `binding: { namespace, key }` when its stereotype gives one, else under `<namespace>.<ClassName>` (the table above). `bindingList()` binds a class under the literal key you write. You rarely write a key for a class: resolve it by the class, and the container finds the key (`useService({ target: ClockService })`).

**Who wins on one key.** The steps run from the least explicit to the most explicit, and a later bind on the same key replaces the earlier one:

| Order | Step |
|---|---|
| 1 | The defaults (`BaseArdorApplication` binds its four providers) |
| 2 | The listed classes and their `@provide` methods |
| 3 | The features |
| 4 | `bindingList()` |
| 5 | `bindContext()` |

**The scope.** A class is a singleton unless its stereotype says otherwise (`@service({ scope: BindingScopes.TRANSIENT })`). A class of a type you declared with `ArtifactTypes.define({ type, namespace, scope })` takes the scope of that definition when its own options give none.

**`when`.** A stereotype option `when` decides whether the class is bound: `@service({ when: ({ application }) => ... })`. It may return a boolean or a promise; `start()` awaits it. A class whose `when` returns `false` is left out, with its `@provide` methods.

**Collisions.** Two different classes that end up on one key stop `start()`. A derived key collides when two classes share a name (a minifier can cause that); a pinned key collides when two classes claim the same `binding: { namespace, key }`. A class declared `allowOverride: false` is replaced by `bindContext()` only: `bindingList()` throws for it.

## Lazy and eager in the browser

The plugin replaces `@venizia/ignis-boot/auto` with a static import of the generated index: a browser bundle is tree-shaken only when the import is eager. So **every decorated class under the scan root is in the initial bundle**, wherever it is used. A class that only one lazy route needs still loads on the first screen.

Keep lazy code lazy by keeping it out of stereotyped classes: a page is a plain component and is imported by its route (`React.lazy`), a service holds the logic the page calls. A class that is first imported after `start()`, such as a module loaded by a lazy route, is never bound: list it before `start()`, or bind it by hand.

Import `AutoArtifacts` only where the application class is defined (`src/application.ts`).

## Kits and features

A shared package has its own classes. Two ways to bring them in. The scan reads workspace packages, those whose real path is outside `node_modules`: a package installed from a registry is not scanned, so its classes are registered by hand in `bindContext()`.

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

import { BaseArdorApplication, type IApplicationInfo, type TArtifactIndexInput } from '@venizia/ardor';

export const OrdersGroup = ArtifactGroup.define({ folder: 'orders' });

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

**`artifacts()` and `features()` choose what is bound.** The application registers the classes they list and no others, so a host and a remote on one page do not bind each other's classes. A hand-written index types a component as IGNIS's `BaseComponent` and a configuration as `BaseConfiguration`; a feature takes `configurations` as plain classes. Bindings are lazy, so a listed class nobody resolves costs nothing. A class that needs a binding only some applications provide (a kit class that reads an app-only service) must say so itself:

- gate it with `when`, reading the application config: `@service({ when: ({ application }) => ... })` leaves it unbound where the config says no; or
- inject the app-only binding with `@inject({ key, isOptional: true })`, so the class resolves without it.

`assertArdorApplicationBoots` resolves every binding of the five namespaces, so a class that needs an app-only binding and is neither gated nor optional fails that test in an application that lacks the binding.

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

export function Total() {
  const prices = useService({ target: PriceService });

  return <span>{prices.total({ quantity: 2 })}</span>;
}
```

`useRepository`, `useComponent`, `useConfiguration` and `useProvider` work the same way. A string key is for a binding that has no class (a value bound by hand, such as the options of a provider): see [Dependency injection](./dependency-injection).

## When it does not work

Every message below comes from the code; `<...>` stands for a value filled in at run time.

### `` [artifacts] <Application> did not register <n> decorated class(es): <names> | List them in artifacts() (AutoArtifacts lists the classes of this package's src) or register them by hand; a class of another application on the same page is listed too ``

- **Where:** `packages/kernel/src/application/abstract.ts` (a warning when the application registered nothing, a debug line otherwise)
- **Why:** The application never listed those decorated classes, so nothing is bound for them. An app that registered nothing relied on the old discovery. When it registered something, the names are usually classes of another application on the same page.
- **Fix:** Return `AutoArtifacts` (or an index, or a group) from `artifacts()`, add `IgnisArtifactsVitePlugin.create()` to `plugins` in `vite.config.ts`, or register the class by hand in `bindContext()`. A remote lists `[AutoArtifacts]` of its own `src`, like the host.

### `` [ArtifactGroup] '<application>' resolved to no class ``

- **Where:** IGNIS, while `registerArtifacts` resolves a group
- **Why:** `artifacts()` returned a group that holds no classes, which happens when the plugin did not run on the file that defines it.
- **Fix:** Add `IgnisArtifactsVitePlugin.create()` to `plugins` in `vite.config.ts`, return `AutoArtifacts` from `artifacts()`, and define a group in a file the build reaches with `ArtifactGroup.define({ folder: '<name>' })` or `ArtifactGroup.application()`.

### `` [ArtifactScanner] <file> | class <Class> carries <n> stereotypes (<list>) - one class is one artifact ``

- **Where:** `boot/src/generator/scanner.ts` in the IGNIS repository (`@venizia/ignis-boot` 0.4.8-14)
- **Why:** A class wears two stereotypes.
- **Fix:** Keep one. A class that is both a service and a repository is two classes.

### `` [MISSING_EXPORT] "<Class>" is not exported by "<file>" ``

- **Where:** the bundler (Rolldown), while it builds the generated index
- **Why:** The scanner found the class by its own name, but the file exports it under another name (`export { Clock as Alias }`).
- **Fix:** Export the class under its own name: `export class <Class> {}`.

### `` Skipped <Class> in <file> | abstract` and `Skipped <Class> in <file> | not a named export ``

- **Where:** `boot/src/generator/scanner.ts` in the IGNIS repository (`@venizia/ignis-boot` 0.4.8-14) (a warning, not an error)
- **Why:** The class is abstract, or it is a default export or has no `export`: the scanner leaves it out.
- **Fix:** Make it a concrete class with a named export, or leave it out on purpose.

### `` [IgnisArtifactsPlugin] <dir> has no src directory (<path>) | Auto artifacts scan the src beside the package.json of the entry module; pass IgnisArtifactsPlugin.create({ root }), or use ArtifactGroup.application() in the application's own source ``

- **Where:** `boot/src/bun/plugin.ts` in the IGNIS repository (`@venizia/ignis-boot` 0.4.8-14)
- **Why:** The scan root does not exist: there is no `src` beside the `package.json`, or `root` points at a folder that is not there.
- **Fix:** Pass the folder: `IgnisArtifactsVitePlugin.create({ root: 'src' })`.

### `` [IgnisArtifactsPlugin] An ArtifactGroup call at <file>:<line> cannot be rewritten | <reason> - write ArtifactGroup.define({ folder: '<name>' }) or ArtifactGroup.application() with the class imported under its own name ``

- **Where:** `boot/src/bun/plugin.ts` in the IGNIS repository (`@venizia/ignis-boot` 0.4.8-14)
- **Why:** The plugin could not read the call: `ArtifactGroup` is imported under another name, the argument is not an object literal, or `folder` is not a string literal.
- **Fix:** Write the call as the message says.

### `` [IgnisArtifactsPlugin] ArtifactGroup '<folder>' resolved to no class | <file> - check the folder name and that its classes carry a stereotype decorator ``

- **Where:** `boot/src/bun/plugin.ts` in the IGNIS repository (`@venizia/ignis-boot` 0.4.8-14)
- **Why:** No decorated class sits under a folder of that name in the package of the file.
- **Fix:** Fix the folder name, or add a stereotype to the classes.

### `` [@venizia/ignis-boot/auto] The application artifacts are resolved when artifacts are registered | A function that walks configs.artifacts must pass a group through untouched (check `isArtifactGroup`) instead of reading its kinds ``

- **Where:** `boot/src/bun/auto-group.ts` in the IGNIS repository (`@venizia/ignis-boot` 0.4.8-14)
- **Why:** Code read `.services` (or another kind) off a group such as `AutoArtifacts`.
- **Fix:** Do not read the kinds of what `artifacts()` returns; the application resolves them at start.

### `` [registerArtifacts] Two classes derive the binding key '<key>' from their class name, and the second would silently replace the first | A minified build renames classes - pin 'binding: { namespace, key }' or build with names kept (keepNames). A module evaluated twice by hot reload does the same - set 'bootChecks.allowDerivedKeyCollision' in that development setup ``

- **Where:** `ArtifactBindingKey.describeCollision`, `kernel/src/decorators/artifact-keys.ts` in the IGNIS repository (`@venizia/ignis-kernel` 0.5.1-0), called from IGNIS's registration (`registerArtifacts`)
- **Why:** Two classes of one name in two files.
- **Fix:** Rename one, or pin the key: `@service({ binding: { namespace: 'services', key: 'billing' } })`.

### `` [<caller>] '<B>' and '<A>' both end on '<key>', and at least one of them pins it | Two different classes must not share a pinned binding key; a subclass may pin its parent's key to override it ``

- **Where:** IGNIS's registration, run by `start()` (also for `this.service()` and the other by-hand methods)
- **Why:** Two different classes pin the same `binding: { namespace, key }`, or one pins the key the other derives from its name.
- **Fix:** Give one of them another key, leave one out with `when`, or make the replacement extend the class it replaces (`class FakeEmail extends EmailService`). To replace a class whatever it is, bind it in `bindContext()`: `this.bind({ key: BindingKey.build<unknown>({ key: 'services.EmailService' }) }).toClass(FakeEmail)`.

### `` [ArtifactIndexHelper] the `when` of <Class> threw | <reason> ``

- **Where:** the artifact index check that `start()` runs (IGNIS `ArtifactIndexHelper`)
- **Why:** A `when` threw while `start()` was checking the index.
- **Fix:** Return a boolean, or a promise of one, from `when`; return `false` to leave the class out, and do not throw. A `when` may be async. Or bind the class by hand in `bindContext()`.

### `` [registerArtifacts] '<key>' is held by <Class> with allowOverride false, and <Other> would replace it | Give one of them another key, or bind the intended one in bindContext() ``

- **Where:** `packages/kernel/src/application/abstract.ts`
- **Why:** A class declared `allowOverride: false`, by hand or by stereotype, holds the key, and another class (a subclass included) registers under it.
- **Fix:** Give one of them another key, or bind the intended class in `bindContext()` with `this.bind`. Registering the same class again does not throw.

### `` [bindingList] '<key>' is held by <Class> with allowOverride false, and bindingList() would replace it with <Other> | Bind it in bindContext() to override on purpose, or drop allowOverride: false ``

- **Where:** `packages/kernel/src/application/abstract.ts`
- **Why:** `bindingList()` names a key held by a class declared `allowOverride: false`.
- **Fix:** Override it in `bindContext()`, or drop `allowOverride: false`.

### `` [start] <Name> was already started | A start that failed leaves the application half bound too: create a new instance to start again ``

- **Where:** `packages/kernel/src/application/abstract.ts`
- **Why:** `start()` was called a second time on one instance, or after a first call that threw.
- **Fix:** Create a new application instance.

### `` [sortConfigurationsTopologically][<Class>] Declared 'after' dependency '<Name>' is not registered as a configuration ``

- **Where:** IGNIS `ArtifactIndexHelper`, run by `start()`
- **Why:** The `after` of a configuration names a class that is not a registered configuration (not listed, left out by `when`, or not a configuration).
- **Fix:** Register the named configuration, or remove it from `after`.

### `` [sortConfigurationsTopologically] Dependency cycle detected in configurations: <A>, <B> ``

- **Where:** IGNIS `ArtifactIndexHelper`, run by `start()`
- **Why:** The `after` lists of the named configurations lead back to each other.
- **Fix:** Break the cycle: remove one `after` entry.

### `` Binding key: <key> is not bounded in context! | A key derived from a class name (<namespace>.<ClassName>) changes when a minifier renames the class: resolve it by { target }, or pin it with binding: { namespace, key } on the class ``

- **Where:** `packages/react/src/injection/resolve-injectable.ts`
- **Why:** A hook asked for a key that nothing bound: a typo, a class first imported after `start()`, or a class that no `artifacts()` or feature lists.
- **Fix:** Resolve the class by `{ target }`, check the class has a stereotype and a named export, and that `artifacts()` or a feature lists it before `start()`.

### `` [<hook>] No binding key is recorded on <Class> | Register it by stereotype (@service() and the rest) or by hand (service(), repository(), dataSource(), component(), bindingList()), or resolve it by { key } ``

- **Where:** `packages/react/src/injection/resolve-injectable.ts`
- **Why:** The class has no stereotype and was not registered by hand.
- **Fix:** Add the stereotype or register it in `bindContext()`.
