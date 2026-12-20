---
type: Convention
title: Binding key namespaces
description: An ARDOR binding key is either a fixed CoreBindings constant or a `<namespace>.<key>` string, built by a stereotype (listed in `artifacts()`) or by the application's service/repository/dataSource/component methods (by hand); both record the key on the class, so both resolve by target.
resource: packages/kernel/src/common/keys.ts
tags: [conventions, di, bindings]
---

<!-- okf:generated:contents start -->
**Contents**

- [The two shapes](#the-two-shapes)
- [Only the stereotype and the hooks check the namespace](#only-the-stereotype-and-the-hooks-check-the-namespace)
- [Declare with a stereotype, list it in `artifacts()`](#declare-with-a-stereotype-list-it-in-artifacts)
- [The minifier trap](#the-minifier-trap)
- [How a key becomes a type](#how-a-key-becomes-a-type)
- [Storage keys are the same idea, different registry](#storage-keys-are-the-same-idea-different-registry)
- [Related](#related)
<!-- okf:generated:contents end -->

An ARDOR application is an IGNIS `Container`, so everything it owns is reachable by a string key.
Those keys come in exactly two shapes, and knowing which one you are looking at tells you who bound
it and what breaks when it is wrong.

## The two shapes

**Fixed framework keys** live in `packages/kernel/src/common/keys.ts` as a
[const class](/conventions/const-classes.md). They are paths under `@app/`, not namespaced by
artifact kind:

```typescript
export class CoreBindings {
  static readonly APPLICATION_INSTANCE = '@app/application/instance';
  static readonly APPLICATION_INFO = '@app/application/info';

  static readonly DEFAULT_AUTH_PROVIDER = '@app/application/auth/default';
  static readonly DEFAULT_I18N_PROVIDER = '@app/application/i18n/default';
  static readonly DEFAULT_REST_DATA_PROVIDER = '@app/application/data/rest/default';
  // ... options and service keys in the same file
}
```

The framework binds the first two itself in `preConfigure()`, and `BaseArdorApplication` binds the four
`DEFAULT_*` keys in `bindDefaults()`; every other `CoreBindings` key is declared with `@provide` in the application's `@configuration()` class and bound when
`artifacts()` or a feature lists the configuration. Which is which is listed per key in
[binding keys](/reference/binding-keys.md).

**Per-artifact keys** have the shape `<namespace>.<key>`, with the namespace from
`BindingNamespaces` (`services`, `repositories`, `datasources`, `components`, `providers`,
`configurations`, ...). Two registration modes build them, as in IGNIS:

| Mode | How | Key |
|---|---|---|
| Listed | a stereotype (`@service()`, `@repository(...)`, `@datasource()`, `@component()`) and the class listed in `artifacts()` or in a feature's `artifacts` (`registerArtifacts()` in `preConfigure()`) | the stereotype's `binding`, else `<namespace>.<ClassName>` |
| By hand | `this.service(X)`, `this.repository(X)`, `this.dataSource(X)`, `this.component(X)` in `bindContext()` | `opts.binding` > the class's stereotype `binding` > `<namespace>.<ClassName>` |

Both live in `packages/kernel/src/application/abstract.ts`. The by-hand methods take
`{ binding?, allowOverride?, options? }` (IGNIS's `TMixinOpts`) and return the `Binding`, so a caller
can chain on it:

```typescript
this.dataSource(APIDataSource);                        // datasources.APIDataSource
this.repository(ProductRepository);                    // repositories.ProductRepository
this.service(AuditService, { binding: { namespace: 'services', key: 'audit' } }); // services.audit
```

`allowOverride: false` throws when another class takes a key that a locked class holds (a subclass included); only `bindContext()` replaces it. Registering the same class again is allowed.

Every kind defaults to `BindingScopes.SINGLETON`, listed classes included. IGNIS's server defaults
services and repositories to transient; ARDOR does not, because every component then shares one
repository or service. a stereotype's `scope` (`@service({ scope })`) overrides it, and there is no per-call `scope` option; a hook resolves on every render, so a transient
binding gives a new instance each time.

The per-kind methods (`service`, `repository`, `dataSource`, `component`) take their namespace from a constant,
not from a string you type; the older `injectable(scope, X, tags?)` was removed.

## Only the stereotype and the hooks check the namespace

A stereotype that declares an explicit `binding.namespace` has it checked at decoration time by
`BindingNamespaces.assertArtifactNamespace`, for shape (one segment, no `.`, no whitespace). On
resolve, `useService`, `useRepository`, `useProvider`, `useComponent` and `useConfiguration` in
`packages/react/src/injection/use-artifact.ts` assert that a `{ target }` is bound under their
namespace; a `{ key }` is the caller's to get right.

`bindingList()` checks nothing. A typo there binds the class under a key nobody
asks for, and the failure surfaces later as an unresolved binding inside `useInjectable`.

## Declare with a stereotype, list it in `artifacts()`

A stereotype from `@venizia/ignis-kernel/metadata`, re-exported by
`packages/kernel/src/artifact/metadata.ts`, records the key on the class. The stereotype alone
binds nothing: `preConfigure()` binds the classes that `artifacts()` and `features()` list (for
example `[AutoArtifacts]`). How a class gets listed is in [DI in the browser](/architecture/di-in-the-browser.md).

```typescript
import { BaseService, service } from '@venizia/ardor';

@service()
export class PricingService extends BaseService {
  constructor() {
    super({ scope: 'PricingService' });
  }
}
```

The constructor is not optional: the container passes nothing to an undecorated constructor, so a
bare `class PricingService extends BaseService {}` registers fine and throws on first resolve.

An `HTTPRepository` has no model, so it is declared
`@repository({ type: RepositoryTypes.REMOTE, dataSource })` (IGNIS kernel 0.2.0-46 and later;
`RepositoryTypes` is re-exported by ARDOR). `@repository` injects the datasource into constructor
parameter 0 and resolves it by class: the key recorded on the class wins, so a pinned `binding`
holds in a minified build (see below). The two modes mix: an `@inject({ target })` there on a
datasource registered by hand is accepted from kernel 0.2.0-47, which judges a class with no key
yet by its class instead of throwing at import.

`CoreBindings` is **not** re-exported from IGNIS, and that is deliberate on both sides: IGNIS's and
ARDOR's are different dictionaries that share the member `APPLICATION_INSTANCE` with different
values (`'@app/instance'` against `'@app/application/instance'`). Only ARDOR's is reachable from
ARDOR.

## The minifier trap

A derived key is read off `Class.name`, and a production minifier rewrites class names. A bundle
that renames `PricingService` to `t` binds `services.t`, while code asking for
`'services.PricingService'` resolves nothing, and the development build works perfectly.

Resolving by class removes the mismatch: both modes record the key on the class object
(`setBindingKey`), and `@inject({ target })` and the `use*({ target })` hooks read it back from that
same object, so a mangled name still agrees with itself:

```typescript
const products = useRepository({ target: ProductRepository });
```

Literal keys in `bindingList()`, or an explicit `binding: { namespace, key }`, also survive. A class
is still resolved by `{ target }`, whichever way its key was made; only a value with no class has a
key an application types, by building it with `BindingKey.build<T>`.

One limit remains: **a derived key is still `<namespace>.<Class.name>`**, and the container stores
bindings by that string. Two listed classes with the same name in one namespace make `start()` throw
(`describeCollision`); registration by hand replaces silently, and resolving the first class by `target` then throws, naming the key and the class, because the hook compares the bound class with the target. Two same-named classes in
different feature folders hit this, and so can a minified build whose chunks reuse a short name. An
explicit `binding` avoids it.

**`@repository` without `@inject` at parameter 0 resolves its datasource by class** from IGNIS
kernel `0.2.1-3` with inversion `0.2.1-0`: it records `{ target, key: derived }`, and inversion
reads the key recorded on the class first, the derived key only for a raw `bind().toClass()`. Kernel
`0.2.1-2` read only `datasources.<DataSource.name>`, so a pinned datasource threw
`Binding key: datasources.Zv is not bounded in context!` in a minified build. The pinned-`Zv` test
in `remote-repository.test.ts`, a `test.failing` until 2026-10-07, now passes as a plain test. Both
packages are needed: an older inversion reads the derived key first.

**Two classes deriving one key throw at `start()`.** IGNIS's `registerArtifacts()`, which
`preConfigure()` calls (`packages/kernel/src/application/abstract.ts`), runs
`ArtifactBindingKey.assertNoDerivedCollision` over the classes the application lists, so a second class with the same derived key no
longer silently replaces the first. A pinned `binding` is never counted, and a subclass listed
after its same-named parent is an override. Only `start()` checks, never decoration, so a hot reload
that re-evaluates a module is not an error. A pinned key is checked too: two different classes of different names that pin one key (or one pins what the other derives) throw `The key '<key>' is claimed by both <A> and <B>`; before, the later import won in silence. `service()` and the other by-hand methods derive through
`ArtifactBindingKey.resolve`, the one IGNIS derivation, re-exported from ARDOR's metadata barrel.
One project that uses Venizia pins `binding` on all 122 of its decorated classes, so it cannot collide.

A `useInjectable({ key })` miss names this cause in its error, after the container's own
`Binding key: <key> is not bounded in context!`, which a project that uses Venizia matches with `/is not bounded/`.

## How a key becomes a type

A key carries the type of its value: `BindingKey.build<T>({ namespace?, key })` makes a
`TBindingKey<T>`, and `useInjectable({ key })` returns `T` with no generic. A plain string, template
literal or symbol is not a key and does not compile. `CoreBindings` is built this way
(`packages/kernel/src/common/keys.ts`); see [module augmentation](/architecture/module-augmentation.md)
for the four keys whose types `@venizia/ardor-admin` merges in. Resolving by `{ target }` needs no
key at all.

## Storage keys are the same idea, different registry

`LocalStorageKeys` in the same `keys.ts` names browser storage rather than container bindings:
`@app/auth/token`, `@app/auth/identity`, `@app/auth/permission`. The prefix is load-bearing.
`DefaultAuthService.cleanUp()` in `packages/kernel/src/auth/service.ts` clears only keys
starting with `@app/auth/` (an application without an `id` skips the keys of applications that have one), so anything an application stores outside that prefix
survives a logout - intentional for a UI preference, a leak for anything user-scoped.

## Related

- [Const classes](/conventions/const-classes.md)
- [DI in the browser](/architecture/di-in-the-browser.md)
- [Application lifecycle](/architecture/application-lifecycle.md)
- [Module augmentation](/architecture/module-augmentation.md)
- [Binding keys reference](/reference/binding-keys.md)
