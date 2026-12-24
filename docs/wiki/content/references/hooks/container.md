---
title: Container and Redux hooks
description: Hooks that reach the application container, resolve services/repositories/providers/components/configurations, and build typed Redux hooks.
---

# Container and Redux hooks

Container hooks live on `Ardor` (see [Hooks](../hooks#one-name-for-every-hook-ardor)); Redux factories are top-level exports.

## Reach the container

Requires `ApplicationContext` (`Container` from `@venizia/ignis-inversion`, `ILogger` from `@venizia/ignis-helpers/core`).

| Hook | Returns | Throws when |
| --- | --- | --- |
| `useApplicationContext()` | `Container` | No container mounted: `[useApplicationContext] must be used within a ApplicationContextProvider` |
| `useApplicationContainer(opts?)` | `opts.container` or context `Container` | Neither exists: `[useApplicationContainer] Failed to determine the application container!` |
| `useApplicationLogger()` | `ILogger` | No logger mounted: `[useApplicationLogger] must be used within a ApplicationContextProvider` |

## Resolve a binding: `useInjectable`

Pass `{ target }` (class with a stereotype or registered by hand) or `{ key }` (typed `TBindingKey<TValue>` from `BindingKey.build` or `CoreBindings`; plain strings do not compile), plus optional `container`:

```tsx
import { Ardor, CoreBindings, service } from '@venizia/ardor';

@service()
class TaxService {
  rate() {
    return 0.1;
  }
}

export const TaxAndTenant = () => {
  const tax = Ardor.useInjectable({ target: TaxService });
  const dataProvider = Ardor.useInjectable({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER });

  return (
    <span>
      {tax.rate()} {typeof dataProvider.getList}
    </span>
  );
};
```

- Undecorated classes throw. A colliding key bound to a different class throws (subclasses of `target` pass).
- Value and provider bindings hold the resolved value (for example `IDataProvider`, not `DefaultRestDataProvider`).
- Resolves on every render: `TRANSIENT` bindings return a new instance each render, so keep stateful services `SINGLETON` (default).
- Minifiers rename class-derived keys (`<namespace>.<ClassName>`): resolve by `{ target }` or pin `binding: { namespace, key }` (see [Binding keys](../binding-keys)).

## Resolve by namespace

All five wrap `useInjectable` and reject a `{ target }` bound under another namespace. With `{ key }`, only `useProvider` infers the key's type; the other four return `unknown` unless you pass a generic (for example `Ardor.useService<IOrderService>({ key })`).

| Hook | Namespace | Decorator |
| --- | --- | --- |
| `useService` | `services` | `@service()` |
| `useRepository` | `repositories` | `@repository()` |
| `useProvider` | `providers` | `@service({ binding: { namespace: BindingNamespaces.PROVIDER } })` (or `CoreBindings` keys) |
| `useComponent` | `components` | `@component()` |
| `useConfiguration` | `configurations` | `@configuration()` |

## Redux

Both factories require a react-redux `Provider` and take one type parameter and no arguments.

### `DispatchHook.create`

`DispatchHook.create<TDispatch>()` (`TDispatch extends Dispatch<UnknownAction>`) returns `{ useAppDispatch, useMultipleAppDispatch }`. `useMultipleAppDispatch(...actions)` dispatches in order and skips falsy entries.

```ts
import type { Dispatch, UnknownAction } from '@reduxjs/toolkit';
import { DispatchHook } from '@venizia/ardor';

export const { useAppDispatch, useMultipleAppDispatch } = DispatchHook.create<Dispatch<UnknownAction>>();
```

### `SelectorHook.create`

`SelectorHook.create<TState>()` returns `{ useAppSelector, useShallowEqualSelector, useDeepEqualSelector }` (reference equality, `shallowEqual`, or deep equality for non-cyclic primitives, plain objects, arrays, and dates; `Map` and class instances compare by reference).

```ts
import { SelectorHook } from '@venizia/ardor';

interface IRootState {
  user: { name: string };
}

export const { useAppSelector, useShallowEqualSelector, useDeepEqualSelector } = SelectorHook.create<IRootState>();
```
