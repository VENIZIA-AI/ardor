---
type: Concept
title: Artifact registration
description: How a class gets from a stereotype decorator to a React component - declared with @service() and the rest, listed by artifacts() and features(), bound by registerArtifacts() before bindingList() and bindContext(), resolved by useInjectable and the per-stereotype hooks.
resource: packages/kernel/src/application/abstract.ts
tags: [architecture, dependency-injection, stereotypes, registration, hooks, ignis]
---

# Artifact registration

<!-- okf:generated:contents start -->
**Contents**

- [Declare](#declare)
- [List](#list)
- [Bind](#bind)
- [Resolve](#resolve)
- [Reading a failed resolve](#reading-a-failed-resolve)
- [Related](#related)
<!-- okf:generated:contents end -->

A class reaches a component in four steps, and each step lives in a different place: the stereotype
**declares** it (IGNIS, `@venizia/ignis-kernel/metadata`), the application's list **names** it, the
application **binds** it (`packages/kernel/src/application/abstract.ts`), and a hook
**resolves** it (`packages/react/src/injection/use-injectable.ts` and `use-artifact.ts`). The container
itself - what a binding is, scopes, `@inject` - is in [DI in the browser](/architecture/di-in-the-browser.md).

## Declare

`packages/kernel/src/artifact/metadata.ts` re-exports, name by name, from
`@venizia/ignis-kernel/metadata`: the class stereotypes `service`, `component`, `configuration`,
`model`, `repository`, `datasource` and the root `injectable({ type })` they all call; the `provide`
method decorator and `inject`; the constants `BindingNamespaces`, `ArtifactNamespaces`,
`ArtifactTypes`, `BindingKey`; and the types `IArtifactIndex`, `IArtifactGroup`, `TArtifactIndexInput`, `IArtifactMetadata`, `IArtifactRegistrationOptions`,
`TBindingNamespace`, `TBindingScope`. Beside them, `RepositoryTypes` (and `TRepositoryType`) comes from
`@venizia/ignis-kernel/repository`: `@repository({ type: RepositoryTypes.REMOTE, dataSource })` declares
a repository with no model, such as an `HTTPRepository`. ARDOR defines no stereotype of its own, so a class written for
a worker and one written for a browser register the same way. They are legacy TypeScript decorators
(`@inject` decorates constructor parameters), so an application compiles with
`experimentalDecorators`, as every example does.

The list is explicit rather than `export *` so that a name added upstream is published on purpose,
and a collision with ARDOR's own surface is caught at that line. **`CoreBindings` is the collision
that already happened**: IGNIS's and ARDOR's are different dictionaries sharing the member
`APPLICATION_INSTANCE` with different values (`'@app/instance'` against
`'@app/application/instance'`). Upstream dropped its own from `./metadata` for that reason, and only
ARDOR's is reachable from ARDOR. `MetadataRegistry` and `pickRegistrationOptions` are left out too.

At decoration time - which is import time - a stereotype:

1. Checks an explicit `binding.namespace` with `BindingNamespaces.assertArtifactNamespace` - shape
   only (one segment, no `.`, no whitespace) - and throws on the spot.
2. Appends the class to the list of decorated classes.
3. Records a binding key on the class through `reflect-metadata`: `<namespace>.<key>` from an
   explicit `binding: { namespace, key }`, else the kind's namespace from `ArtifactNamespaces`
   (`services`, `components`, `configurations`, `models`, `repositories`, `datasources`) plus
   `Class.name`. No stereotype maps to `providers`.
4. `@repository` only: registers the datasource injection at constructor parameter 0, under
   `datasources.<ClassName>` of the declared datasource. An explicit `@inject` there is validated now:
   a keyed inject must be under `datasources.`, and an `@inject({ target })` whose class has no key
   yet (a datasource registered by hand in `bindContext()`) is judged by its class. The latter needs
   IGNIS kernel 0.2.0-47; earlier kernels threw at import.

The key is read as the class's own metadata, never inherited: an undecorated subclass of a
stereotyped class carries no key and is not registered.

## List

A decorator only **records** a class: it joins a list that is process-wide (below), and nothing is
registered because of it. An application registers what it **lists**, the same rule as IGNIS's
`configs.artifacts`. `artifacts()` returns that input (`TArtifactIndexInput`: an index, a group,
`{ when, index }`, or arrays of them) and `features()` lists the classes of its features. An
application that lists nothing registers nothing.

The usual list is `[AutoArtifacts]` (`@venizia/ignis-boot/auto`): the decorated classes of the
application's own `src`, scanned at run time under Bun and inlined at build time by
`IgnisArtifactsVitePlugin` (`@venizia/ignis-boot/vite`) in a Vite build, which also pins each listed
class's name (a binding key is `Class.name`). A shared kit lists its own classes the same way and is
added to the array. A group with no inlined `content` is resolved by `registerArtifacts` before it
registers. The scan runs once at dev-server start: adding or removing a decorated class needs a
`vite dev` restart.

Why the list, not the import: an application is its own DI container. Two ARDOR applications can share
one page (a host and a federated remote), and the list of decorated classes is shared by the whole
page, so registering "every decorated class" would bind the host's classes in the remote and the other
way round. A remote lists `[AutoArtifacts]` of its own `src`, so it binds nothing of the host's.

A decorated class that no list reaches is a binding never made. The application says so at the end of
`preConfigure()`: a warning when it registered nothing at all (the application that relied on
discovery), a debug line otherwise, because the list also holds the classes of another application on
the same page.

The list of decorated classes lives on ignis-kernel's `MetadataRegistry`, on its `artifacts` namespace:
`artifacts.list()`, the options of one class `artifacts.get({ target })` and its `@provide` methods
`artifacts.provides({ target })`. `getInstance()` anchors one instance on `globalThis` under a
`Symbol.for` key, so every copy of `@venizia/ignis-kernel` in a realm shares it, and a copy of
another version refuses it and throws. It is process-wide, not per application, which is why an
application reads its own list and never the registry's: see [testing](/process/testing.md) for
isolating it in a test run. The container's own registry (`getMetadataRegistry()`, from
`@venizia/ignis-inversion`) reads the key the stereotype wrote but has no list.

## Bind

`preConfigure()` binds `APPLICATION_INSTANCE` and `APPLICATION_INFO`, then registers from least
explicit to most explicit - a later `bind` on the same key replaces the earlier one:

```
bindDefaults()  ->  registerArtifacts(artifacts() + features)  ->  bindingList()  ->  bindContext()
```

`bindDefaults()` is empty in the kernel; the admin `BaseArdorApplication` binds the default data,
i18n and auth providers and the auth service there, so any of the later steps replaces one. A stereotype is what a class declares about itself; `bindingList()` is what this application decided
by hand for this build; a `this.bind(...)` in `bindContext()` overrides both. An override that lost to
a decorator would be ignored with nothing to show it. A class declared `allowOverride: false` (by
stereotype or by a by-hand method) is the exception: `bindingList()` throws
`[bindingList] '<key>' is held by <Class> with allowOverride false` instead of replacing it, and only
`bindContext()` replaces it, on purpose. Two classes that end on one key, where at least one pinned it
with `binding`, throw at `start()` too, unless one extends the other. Two pinned classes with one name are not counted: a hot reload evaluates the module again and
declares a new class of the same name, and the registry holds nothing to tell it from a real duplicate
(a same-named pair in two files that pins one key is therefore not caught). A subclass that pins its
parent's key is a duplicate like any other. The full boot sequence is [application lifecycle](/architecture/application-lifecycle.md).

IGNIS's `registerArtifacts(index)` first asks each listed class's `when`, checks the classes left for keys they
share, then reads the key of each,
skips a class with none, and binds the rest `toClass()` under the scope the stereotype declares, else the
scope of its type's `ArtifactTypes.define` definition (`ArtifactTypes.definitionOf`), else
`BindingScopes.SINGLETON`. It runs inside ARDOR's `preConfigure()`, before the IGNIS sweeps. From
`IArtifactRegistrationOptions` it honours **the key, the scope, `when`, `order`, `after` and `allowOverride`**: IGNIS orders the classes of each kind. `allowOverride: false`
is honoured against `bindingList()`, by the by-hand methods and by any other class that registers the key (a subclass included); only `bindContext()` (through `this.bind`) replaces it. Registering the same class again is allowed. `when` is called once per class, with `{ application }`, by IGNIS's registration, and may return a
boolean or a promise of one (`start()` awaits it): `false` leaves the class and its `@provide` methods unbound (and out of the
key collision check), and a `when` that throws fails `start()` with `[ArtifactIndexHelper] the when of <Class> threw | <reason>`. A
class left out is not registered; the key it recorded at decoration stays
on the class, so `{ target }` for it throws not bound, as for any key nobody bound. A by-hand
`service(X)` binds the class whatever its `when` says. Each `@provide({ key })` method of a
listed `@configuration()` or `@component()` class is also bound, under the key the decorator names, as a lazy provider with
SINGLETON default and `scope` honoured - the same as IGNIS's `bindProvidedKeys`. That is how the
framework keys in a `@configuration()` class get bound. For a transient, a conditional binding or
anything else a decorator cannot express, bind by hand in `bindContext()`.

Registration is lazy: a binding costs nothing until something resolves it. A kit class that needs a
binding only some applications provide is gated with `when` (reading the application config) or
injects it with `@inject({ ..., isOptional: true })`. `assertArdorApplicationBoots` resolves every
binding, so such a class that is neither fails that test where the binding is missing.

The lists are read once, inside `preConfigure()`. A class whose module is first imported after
`start()` - a lazy route chunk - is never bound. Calling `registerArtifacts()` again is not the fix:
it replaces every listed binding, so the next resolve of each builds a second instance, and it
overrides any `bindingList()` or `bindContext()` binding on the same key. Import the class before
`start()`, or bind it by hand.

Registration by hand is the second mode, as in IGNIS. Every path records the key on the class
(`setBindingKey`), so `{ target }` resolves it like a stereotyped class:

- `service(X)`, `repository(X)`, `dataSource(X)`, `component(X)` - bind under
  `opts.binding` > the stereotype's `binding` > `<namespace>.<ClassName>`, with `scope` (default
  singleton) and `allowOverride: false` to refuse an existing key. They return the `Binding`. Call
  them inside `bindContext()`.

- `bindingList()` - a record of literal key to class, bound as singletons. Literal keys survive a
  minifier, and the keys are literal strings that
  an application wraps with `BindingKey.build<T>` to type them.

Singleton is the default on every path, unlike IGNIS's server: one repository or service is shared by every component. A class registered twice under different
keys is bound twice, as two singletons, and `{ target }` reaches the key recorded last. How keys are named, and the minifier and same-name traps of a derived key, are in
[binding key namespaces](/conventions/binding-key-namespaces.md).

## Resolve

`useInjectable` takes `{ key }` or `{ target }`, never both, plus an optional `container`. The
container comes from `useApplicationContainer`: the option, else `ApplicationContext.container`.

- **`{ target }`** looks up the key recorded on the class with
  `container.getMetadataRegistry().getBindingKey({ target })`, then resolves that key. It never
  guesses a key from the class name. The return type is the instance type of the class. When the
  binding holds a class, it is compared with `target` (a subclass is accepted): two classes of one
  name share one key, and a mismatch throws naming the key and the class.
- **`{ key }`** is for a binding with no class and calls `container.get({ key })`. The key is a
  `TBindingKey<TValue>` and the return type is `TValue`, see
  [module augmentation](/architecture/module-augmentation.md).

Every hook resolves on every render (`packages/react/src/injection/resolve-injectable.ts`), so a
`TRANSIENT` binding gives a new instance each time.

`useService`, `useRepository`, `useProvider`, `useComponent` and `useConfiguration` (`use-artifact.ts`) take the same
two shapes as an options object, never a positional class. With `{ target }` the return type is
inferred from the class; with `{ key }` the caller supplies it. They are not aliases: for a `target`
each asserts the recorded key starts with `services.`, `repositories.`, `providers.`,
`components.` or `configurations.` and otherwise throws naming both. A `key` is not checked - its namespace is in the
string, the caller's to get wrong - and a `target` with no recorded key skips the check and throws
from `useInjectable`. The check reads the container through `useApplicationContainer` with the same
inputs as the resolve, so the two can never disagree.

Since no stereotype maps to `providers`, `useProvider({ target })` passes only for a class declaring
`binding: { namespace: BindingNamespaces.PROVIDER, key }`. ARDOR's default providers sit under
`CoreBindings` keys: `useProvider({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })`, which returns
`IDataProvider` with no generic.

## Reading a failed resolve

| Error says | Cause | Fix |
|---|---|---|
| `No binding key is recorded on` | No key on the class: neither stereotyped nor registered, or a subclass of a registered class | Add a stereotype, or register it by hand |
| `is not bounded in context` | A key nobody bound: a typo, a module imported after `start()`, a `bindContext()` binding never made | Fix the key, import before `start()`, or bind it |
| `is bound to the class ..., which is not the ... you passed` | Two different classes share one name, so one key | Rename one, or pin a key with `binding: { namespace, key }` |
| `is bound as "...", not under "..."` | The hook does not match the class's namespace | Use the hook for that namespace |
| `Failed to determine the application container` | No container on `ApplicationContext` and none passed | Render under `ArdorApplication`, or pass `container` |


## Related

- [DI in the browser](/architecture/di-in-the-browser.md)
- [Application lifecycle](/architecture/application-lifecycle.md)
- [Binding key namespaces](/conventions/binding-key-namespaces.md)
- [Hooks and context](/architecture/hooks-and-context.md)
- [kernel](/packages/kernel.md) and [react](/packages/react.md)
