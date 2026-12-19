---
title: Dependency Injection
description: How IGNIS dependency injection works in the browser (stereotyped classes, build-time listing, constructor injection, and hooks that resolve a class).
---

# Dependency Injection

ARDOR applications use IGNIS inversion of control in the browser. You decorate a class with a stereotype, the application binds it, and a component resolves it by the class itself. The container keeps services, repositories and datasources as singletons across the tab session.

```tsx
import { Ardor, BaseService, service } from '@venizia/ardor';

@service()
export class PriceCalculationService extends BaseService {
  constructor() {
    super({ scope: PriceCalculationService.name });
  }

  calculate(opts: { amount: number }): number {
    return opts.amount * 1.1;
  }
}

export const PriceDisplay = (props: { amount: number }) => {
  const priceService = Ardor.useService({ target: PriceCalculationService });
  const total = priceService.calculate({ amount: props.amount });

  return <span>Total: {total}</span>;
};
```

In `super({ scope })`, `scope` is the label of the class in log lines. It is not the lifetime of the binding: that is the `scope` of the stereotype, see [Scopes](#scopes-singleton-by-default-in-the-browser).

`@service()` decorates the class and the build lists it in `AutoArtifacts` (see [Build discovery](#build-discovery-autoartifacts-and-vite)); `Ardor.useService({ target })` resolves it and infers its type. `Ardor.useService` is the same function as `useService`: the `Ardor` namespace of `@venizia/ardor` gathers every hook under one name, and this page uses it for hooks.

## The container is the application

`AbstractArdorApplication` extends the IGNIS `ArtifactApplication` (from `@venizia/ignis-kernel/application`), which extends `Container` from `@venizia/ignis-inversion`. `BaseArdorApplication` extends `AbstractArdorApplication`. The application instance is the container.

`start()` binds the application, the defaults, the classes that `artifacts()` and `features()` list, `bindingList()` and `bindContext()`, the least explicit first, so the most explicit wins. The steps are in [The bind order](./configuration#the-bind-order).

## Stereotype decorators and derived keys

ARDOR exports class stereotypes from `@venizia/ardor`. Each derives a conventional binding key `<namespace>.<ClassName>` and records it on the class in `MetadataRegistry`:

| Stereotype decorator | Namespace | Default derived key |
| --- | --- | --- |
| `@service()` | `services` | `services.<ClassName>` |
| `@repository()` | `repositories` | `repositories.<ClassName>` |
| `@datasource()` | `datasources` | `datasources.<ClassName>` |
| `@component()` | `components` | `components.<ClassName>` |
| `@configuration()` | `configurations` | `configurations.<ClassName>` (see [Configuration](./configuration)) |

You never write that key. A hook or `@inject` that receives `{ target: ClassName }` reads the recorded key from the class, so a rename or a minifier that changes the class name cannot break the lookup.

### Leave a class out with `when`

A stereotype takes `when`, a function that returns `true` or `false` when the application starts. A class whose `when` returns `false` is not bound, and neither are its `@provide` methods, so a development mock does not reach production:

```ts
import { service } from '@venizia/ardor';

const useMocks = false;

@service({
  when: () => {
    return useMocks;
  },
})
export class MockMailService {
  send(): void {}
}
```

`when` receives `{ application }` and runs once. It may return a boolean or a promise, and `start()` awaits it; a `when` that throws stops `start()` with an error that names the class. To bind a class whatever its `when` says, call `this.service(MockMailService)` in `bindContext()`.

## Swap a registered class

Two different classes cannot share one key: `start()` throws when `bindContext()` registers an unrelated class under the key of another. Swap a class in one of two ways.

```ts
import {
  BaseArdorApplication,
  BindingKey,
  service,
  type IApplicationInfo,
  type TArtifactIndexInput,
} from '@venizia/ardor';
import { BindingScopes } from '@venizia/ignis-inversion';

@service()
class EmailService {}

class FakeEmail extends EmailService {}

// Not shown: the options of the data provider (CoreBindings.REST_DATA_PROVIDER_OPTIONS), which start() needs.
export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'a shop' };
  }

  override artifacts(): TArtifactIndexInput {
    return [{ services: [EmailService] }];
  }

  bindContext(): void {
    // 1. A subclass may take the key of its parent.
    this.service(FakeEmail, { binding: { namespace: 'services', key: 'EmailService' } });

    // 2. Bind the key by hand: any class, no check.
    this.bind({ key: BindingKey.build<unknown>({ key: 'services.EmailService' }) })
      .toClass(FakeEmail)
      .setScope(BindingScopes.SINGLETON);
  }
}
```

A key locked with `allowOverride: false` takes only the second way: any other class on it is refused, a subclass included.

## Build discovery: AutoArtifacts and Vite

In the browser, ARDOR lists decorated classes at build time: a Vite plugin scans `src/`, builds the list of classes with a stereotype, and keeps their names from being renamed; `src/application.ts` returns `AutoArtifacts` from `artifacts()`, and `start()` binds exactly the classes it lists, in the scope its stereotype declares (a singleton when it declares none). The full guide, with the setup, what the scan lists and skips, kits and features, and every `[artifacts]` message, is [Auto boot](./auto-boot).

> [!WARNING]
> Keep `src/application.ts` free of decorated classes. The module that imports `AutoArtifacts` must never declare decorated classes or be imported by modules that declare decorated classes, which creates an import cycle at startup.

To register a class without listing it, give it no stereotype and register it by hand in `bindContext()`:

```ts
import { BaseArdorApplication, type IApplicationInfo } from '@venizia/ardor';

export class PricingService {
  getPrice(): number {
    return 100;
  }
}

// Not shown: the options of the data provider (CoreBindings.REST_DATA_PROVIDER_OPTIONS), which start() needs.
export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'Shop admin' };
  }

  bindContext(): void {
    this.service(PricingService);
  }
}
```

`this.service(Target)`, `this.repository(Target)`, `this.dataSource(Target)` and `this.component(Target)` bind the class under the key of the `binding` option, else the one its stereotype declares, else `<namespace>.<Target.name>`. The scope is the one the class declares (its stereotype's `scope`), else a singleton. They record the key on the class, so `Ardor.useService({ target: PricingService })` resolves it like a decorated class.

## Resolving dependencies from React components

React components resolve dependencies through typed hooks exported from `@venizia/ardor`. Resolve a class by the class:

| I want to resolve | Hook to use | Options | What it checks |
| --- | --- | --- | --- |
| A repository | `Ardor.useRepository` | `{ target: TClass<T> }` | Throws when the class is bound under another namespace. |
| A service | `Ardor.useService` | `{ target: TClass<T> }` | Throws when the class is bound under another namespace. |
| A configuration | `Ardor.useConfiguration` | `{ target: TClass<T> }` | Throws when the class is bound under another namespace. |
| A component | `Ardor.useComponent` | `{ target: TClass<T> }` | Throws when the class is bound under another namespace. |
| A provider class | `Ardor.useProvider` | `{ target: TClass<T> }` | Throws when the class is bound under another namespace. |
| A framework provider | `Ardor.useProvider` | `{ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }` | The key is typed: no generic, no augmentation. |
| A binding with no class | `Ardor.useInjectable` | `{ key }` | The key must be made by `BindingKey.build<T>`; the hook returns `T`. |
| Any class, in any namespace | `Ardor.useInjectable` | `{ target: TClass<T> }` | Infers the instance type of the class. |
| The active DI container | `Ardor.useApplicationContainer` | `{ container?: Container }` (optional) | Returns `opts.container` else the context container and throws when neither exists. |
| The application container | `Ardor.useApplicationContext` | None | Returns the container and throws outside the application context. |
| The application logger | `Ardor.useApplicationLogger` | None | Returns the application logger and throws outside the application context. |

With `{ target }`, TypeScript infers the return type from the class constructor, so no cast and no generic are needed. With `{ target }`, every hook throws when an unrelated class holds the key (a subclass is allowed), and names the key and the class. A hook resolves on every render (see [Scopes](#scopes-singleton-by-default-in-the-browser)).

The five namespace hooks also accept a `{ key }`, but a class never needs one. A key is for a binding that has no class: a value you bind by hand, or a `CoreBindings` provider. Keep such keys as `static readonly` members of a constants class, and make each with `BindingKey.build<T>` so `useInjectable` returns its type with no generic and no augmentation:

```tsx
import { Ardor, BaseArdorApplication, BindingKey, type IApplicationInfo } from '@venizia/ardor';

export class ClockKeys {
  static readonly NOW = BindingKey.build<() => number>({ key: '@app/clock/now' });
}

// Not shown: the options of the data provider (CoreBindings.REST_DATA_PROVIDER_OPTIONS), which start() needs.
export class ClockApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'clock', version: '1.0.0', description: 'A clock' };
  }

  bindContext(): void {
    this.bind({ key: ClockKeys.NOW }).toValue(() => {
      return Date.now();
    });
  }
}

export const Clock = () => {
  const now = Ardor.useInjectable({ key: ClockKeys.NOW });

  return <time>{now()}</time>;
};
```

## Injecting dependencies into a class

Classes instantiated by the container declare dependencies in constructor parameters using `@inject({ target })`.

Every constructor parameter of a container-instantiated class must carry `@inject`. The check runs when the container instantiates the class (IGNIS `instantiate()`, which throws `[ClassName] Constructor parameter N has no @inject | Every parameter of a container-instantiated class must be decorated - the container cannot supply an undecorated one`), not during startup. Pass any class options to `super({ scope: ClassName.name })`, never as an undecorated parameter.

This rule has one exception: a `@repository`-decorated class whose first constructor parameter is its datasource needs no `@inject`, because the `@repository` decorator writes that injection metadata programmatically (`registry.setInjectMetadata({ target, index: 0, ... })`).

```ts
import { BaseService, inject, service } from '@venizia/ardor';

@service()
export class AuditLogService extends BaseService {
  constructor() {
    super({ scope: AuditLogService.name });
  }

  record(opts: { action: string; resource: string }): void {
    this.logger.info('[audit] action: %s | resource: %s', opts.action, opts.resource);
  }
}

@service()
export class OrderProcessingService extends BaseService {
  constructor(
    @inject({ target: AuditLogService })
    private readonly auditLogService: AuditLogService,
  ) {
    super({ scope: OrderProcessingService.name });
  }

  processOrder(opts: { orderId: string }): void {
    this.auditLogService.record({ action: 'process', resource: opts.orderId });
    this.logger.info('[order] processed order %s', opts.orderId);
  }
}
```

When `OrderProcessingService` is resolved, the container reads the key recorded on `AuditLogService`, resolves it first, and passes the instance into the constructor. A class that has no recorded key fails here with a message that says to register it.

## Scopes: singleton by default in the browser

In ARDOR, a class registered by a stereotype, by `this.service()` and the other by-hand methods, by `bindingList()` or by `@provide()` is a `BindingScopes.SINGLETON`, so every component and every class that injects the same dependency shares one instance. To opt out, set the scope on the class with `@service({ scope: BindingScopes.TRANSIENT })` (`BindingScopes` from `@venizia/ignis-inversion`) if an instance must hold mutable, caller-specific state. A bare `this.bind({ key })` is the exception: it is `TRANSIENT` until you call `.setScope(BindingScopes.SINGLETON)`.

A hook resolves on every render, as the container does for every `get`. A `TRANSIENT` binding therefore gives a new instance on each render, so state kept on it is lost: keep an instance that holds state in a `SINGLETON` binding (the default), or hold it yourself in `useState`.

## Common startup errors and how to fix them

The startup messages (a group that resolved to no class, the warning about decorated classes the application did not register) and the errors of the scan are listed with their cause and fix in [Auto boot errors](./auto-boot-errors).

## Related

- [Auto boot](./auto-boot): How classes are found at build time and bound at start
- [Application](./application): Application container lifecycle and startup
- [Configuration](./configuration): Configuring options with `@configuration` and `@provide`
- [Quickstart](../get-started/5-minute-quickstart): End-to-end working example
- [Hooks](../../references/hooks): Complete reference for React hooks
