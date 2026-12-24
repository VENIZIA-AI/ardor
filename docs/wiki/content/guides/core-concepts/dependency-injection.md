---
title: Dependency Injection
description: How IGNIS dependency injection works in the browser (stereotyped classes, build-time listing, constructor injection, and hooks that resolve a class).
---

# Dependency Injection

ARDOR runs IGNIS inversion of control in the browser. Decorate a class with a stereotype, let the application bind it, and resolve it by class. Services, repositories, and datasources stay singletons across the tab session by default.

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

`super({ scope })` sets the log label only. Binding lifetime comes from the stereotype's `scope` option (see [Scopes](#scopes-singleton-by-default-in-the-browser)). `Ardor.useService` is the same function as the top-level `useService` export.

`BaseArdorApplication` extends `AbstractArdorApplication`, which extends IGNIS `ArtifactApplication` and `Container`. The application instance is the container; `start()` binds everything in [The bind order](./configuration#the-bind-order).

## Stereotype decorators and derived keys

Each stereotype records a derived key `<namespace>.<ClassName>` in `MetadataRegistry`:

| Decorator | Namespace | Default derived key |
| --- | --- | --- |
| `@service()` | `services` | `services.<ClassName>` |
| `@repository()` | `repositories` | `repositories.<ClassName>` |
| `@datasource()` | `datasources` | `datasources.<ClassName>` |
| `@component()` | `components` | `components.<ClassName>` |
| `@configuration()` | `configurations` | `configurations.<ClassName>` |

Resolve classes with `{ target: ClassName }` instead of writing keys; the container reads the recorded key, so renaming or minification cannot break the lookup.

### Conditional registration with `when`

A stereotype accepts `when: ({ application }) => boolean | Promise<boolean>`. It runs once at `start()`. Returning `false` skips the class and its `@provide` methods; throwing stops `start()`. Calling `this.service(Target)` in `bindContext()` ignores `when`.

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

## Swap a registered class

Two unrelated classes cannot share a key at `start()`. Replace a class in `bindContext()` in one of two ways:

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

// Not shown: CoreBindings.REST_DATA_PROVIDER_OPTIONS, required by start().
export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'a shop' };
  }

  override artifacts(): TArtifactIndexInput {
    return [{ services: [EmailService] }];
  }

  bindContext(): void {
    // Way 1: a subclass may claim its parent's key.
    this.service(FakeEmail, { binding: { namespace: 'services', key: 'EmailService' } });

    // Way 2: bind the key directly (accepts any class, including keys with allowOverride: false).
    this.bind({ key: BindingKey.build<unknown>({ key: 'services.EmailService' }) })
      .toClass(FakeEmail)
      .setScope(BindingScopes.SINGLETON);
  }
}
```

## Build discovery and manual registration

A Vite plugin scans `src/` and lists decorated classes in `AutoArtifacts`; see [Auto boot](./auto-boot). To register undecorated classes by hand, use `this.service()`, `this.repository()`, `this.dataSource()`, `this.component()`, or `bindingList()` in [Configuration](./configuration#other-ways-to-bind).

> [!WARNING]
> Keep `src/application.ts` free of decorated classes. The module that imports `AutoArtifacts` must not declare decorated classes or be imported by modules that do, which creates a startup import cycle.

## Resolving dependencies from React components

| Need | Hook | Options | Note |
| --- | --- | --- | --- |
| Repository | `Ardor.useRepository` | `{ target }` | Throws if bound under another namespace |
| Service | `Ardor.useService` | `{ target }` | Throws if bound under another namespace |
| Configuration | `Ardor.useConfiguration` | `{ target }` | Throws if bound under another namespace |
| Component | `Ardor.useComponent` | `{ target }` | Throws if bound under another namespace |
| Provider class | `Ardor.useProvider` | `{ target }` | Throws if bound under another namespace |
| Framework provider | `Ardor.useProvider` | `{ key: CoreBindings.* }` | Typed, no generic needed |
| Value with no class | `Ardor.useInjectable` | `{ key }` | Use `BindingKey.build<T>` |
| Class in any namespace | `Ardor.useInjectable` | `{ target }` | Infers instance type |
| Active container | `Ardor.useApplicationContainer` | `{ container? }` | Uses arg, else context; throws if neither |
| Application container | `Ardor.useApplicationContext` | None | Throws outside application context |
| Application logger | `Ardor.useApplicationLogger` | None | Throws outside application context |

With `{ target }`, TypeScript infers the return type with no generic or cast, and the hook throws if an unrelated class holds the key (subclasses pass). For bindings without a class, build keys with `BindingKey.build<T>` as `static readonly` members:

```tsx
import { Ardor, BaseArdorApplication, BindingKey, type IApplicationInfo } from '@venizia/ardor';

export class ClockKeys {
  static readonly NOW = BindingKey.build<() => number>({ key: '@app/clock/now' });
}

// Not shown: CoreBindings.REST_DATA_PROVIDER_OPTIONS, required by start().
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

Declare constructor dependencies with `@inject({ target })`. Every parameter of a container-instantiated class must carry `@inject`, or instantiation throws (`Constructor parameter N has no @inject`). Pass class options to `super({ scope: ClassName.name })`, not as constructor parameters.

Exception: `@repository` automatically writes injection metadata for constructor parameter `0` (its datasource).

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

## Scopes: singleton by default in the browser

Classes registered by stereotype, manual helpers (`this.service()`, etc.), `bindingList()`, or `@provide()` default to `BindingScopes.SINGLETON`. Set `@service({ scope: BindingScopes.TRANSIENT })` (`BindingScopes` from `@venizia/ignis-inversion`) only when you need a fresh instance per resolution.

A bare `this.bind({ key })` is the exception: it is **`TRANSIENT`** until you call `.setScope(BindingScopes.SINGLETON)`.

Hooks resolve on every render. A `TRANSIENT` binding creates a new instance on each render and loses instance state; keep stateful dependencies in `SINGLETON` scope or in `useState`.

For scan, start, mount, and hook errors, see [Auto boot errors](./auto-boot-errors).

## Related

- [Auto boot](./auto-boot): Build-time discovery and registration
- [Configuration](./configuration): `@configuration`, `@provide`, and bind order
- [Hooks](../../references/hooks): Complete React hooks reference
