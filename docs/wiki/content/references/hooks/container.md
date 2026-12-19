---
title: Container and Redux hooks
description: Hooks that reach the application container, resolve a service, repository, provider, component or configuration, and build typed Redux hooks.
---

# Container and Redux hooks

These hooks read the application container, so a component calls a service without importing an instance. They all live on `Ardor` (see [Hooks](../hooks#one-name-for-every-hook-ardor)).

```tsx
import { Ardor, service } from '@venizia/ardor';

@service()
export class PricingService {
  total(opts: { quantity: number }): number {
    return opts.quantity * 3;
  }
}

export function Total() {
  const pricing = Ardor.useService({ target: PricingService });

  return <span>{pricing.total({ quantity: 2 })}</span>;
}
```

## Reach the container

| Hook | Returns | Throws when |
| --- | --- | --- |
| `useApplicationContext()` | the `Container` of `ApplicationContext` | no container is mounted: `[useApplicationContext] must be used within a ApplicationContextProvider` |
| `useApplicationContainer(opts?)` | `opts.container`, else the `ApplicationContext` one | neither exists: `[useApplicationContainer] Failed to determine the application container!` |
| `useApplicationLogger()` | the `ILogger` of `ApplicationContext` | no logger is mounted: `[useApplicationLogger] must be used within a ApplicationContextProvider` |

```tsx
import { Ardor } from '@venizia/ardor';

export function ContainerStatus() {
  const container = Ardor.useApplicationContext();
  const logger = Ardor.useApplicationLogger();

  return <button onClick={() => logger.info('Container: %s', container.constructor.name)}>Log</button>;
}
```

`Container` comes from `@venizia/ignis-inversion` and `ILogger` from `@venizia/ignis-helpers/core`. `useApplicationContainer` takes `{ container?: Container }`.

## Resolve a binding: `useInjectable`

Pass `{ target }` for a class: the key recorded on the class is used and the hook returns an instance of it.

```tsx
import { Ardor, service } from '@venizia/ardor';

@service()
class PricingService {
  total(opts: { quantity: number }) {
    return opts.quantity * 3;
  }
}

export function Total() {
  const pricingService = Ardor.useInjectable({ target: PricingService });

  return <span>{pricingService.total({ quantity: 2 })}</span>;
}
```

Pass `{ key }` for a binding with no class. The three `CoreBindings` providers are typed through the key, with no generic and no augmentation.

```tsx
import { Ardor, CoreBindings } from '@venizia/ardor';

export function TenantHeaderButton() {
  const dataProvider = Ardor.useInjectable({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER });

  return (
    <button
      onClick={() => dataProvider.getNetworkService().setHeaders({ headers: { 'x-tenant': 'acme' } })}
    >
      Tenant
    </button>
  );
}
```

| Option | Default | Meaning |
| --- | --- | --- |
| `target` | required with no `key` | The class to resolve (`TClass<TInstance>`). |
| `key` | required with no `target` | The binding key (`TBindingKey<TValue>`). A plain string does not compile. |
| `container` | the `ApplicationContext` container | The container to resolve from. |

It returns the instance type of `target`, or the type the key carries: `BindingKey.build<T>` gives `T`, and the `CoreBindings` keys give `IDataProvider`, `IAuthProvider` and react-admin's `I18nProvider`.

- `target` needs a class that a stereotype decorator (`@service()`, `@repository()`) or a registration helper gave a key: an undecorated class throws.
- If the key is bound to another class (two classes of one name share `<namespace>.<ClassName>`), the hook throws and names the key and the class. A subclass bound under its parent's key is accepted.
- A key bound with `toValue` or `toProvider` holds the value, not a class: `DEFAULT_REST_DATA_PROVIDER` holds the `IDataProvider` the provider returns, not a `DefaultRestDataProvider`.
- The hook resolves on every render. A `BindingScopes.TRANSIENT` binding gives a new instance each time, so keep an instance that holds state in a `SINGLETON` binding (the default).
- A minifier that renames classes changes keys derived from `<namespace>.<ClassName>`: pin the key with `binding: { namespace, key }` on the class, or resolve by `{ target }`. See [Binding keys](../binding-keys).

## Resolve by namespace

`useService`, `useRepository`, `useProvider`, `useComponent` and `useConfiguration` are `useInjectable` with one check: with `{ target }`, the class must be bound under the hook's namespace, or the hook throws. They take the same options (`target` or `key`, and `container`) and return the same types.

| Hook | Namespace | Decorator |
| --- | --- | --- |
| `useService` | `services` | `@service()` |
| `useRepository` | `repositories` | `@repository()` |
| `useProvider` | `providers` | `@service({ binding: { namespace: BindingNamespaces.PROVIDER } })` |
| `useComponent` | `components` | `@component()` |
| `useConfiguration` | `configurations` | `@configuration()` |

```tsx
import { Ardor, service } from '@venizia/ardor';

@service()
class OrderService {
  calculateTotal(opts: { subtotal: number; tax: number }) {
    return opts.subtotal + opts.tax;
  }
}

export function OrderTotal() {
  const orderService = Ardor.useService({ target: OrderService });

  return <span>{orderService.calculateTotal({ subtotal: 100, tax: 10 })}</span>;
}
```

```tsx
import { Ardor, repository } from '@venizia/ardor';

@repository()
class ProductRepository {
  findStock(opts: { productId: string }) {
    return opts.productId ? 42 : 0;
  }
}

export function StockDisplay() {
  const productRepository = Ardor.useRepository({ target: ProductRepository });

  return <span>Stock: {productRepository.findStock({ productId: 'p1' })}</span>;
}
```

```tsx
import { Ardor, BindingNamespaces, service } from '@venizia/ardor';

@service({ binding: { namespace: BindingNamespaces.PROVIDER, key: 'ThemeProvider' } })
class ThemeProvider {
  getColor() {
    return 'teal';
  }
}

export function ThemeSwatch() {
  const themeProvider = Ardor.useProvider({ target: ThemeProvider });

  return <span>{themeProvider.getColor()}</span>;
}
```

`useProvider` also takes the `CoreBindings` keys:

```tsx
import { Ardor, CoreBindings } from '@venizia/ardor';

export function DataProviderWidget() {
  const dataProvider = Ardor.useProvider({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER });
  const authProvider = Ardor.useProvider({ key: CoreBindings.DEFAULT_AUTH_PROVIDER });

  return <span>{typeof dataProvider.getList} {typeof authProvider.getRoles}</span>;
}
```

```tsx
import { Ardor, component } from '@venizia/ardor';

@component()
class BannerComponent {
  getLabel() {
    return 'Dashboard';
  }
}

export function BannerView() {
  const banner = Ardor.useComponent({ target: BannerComponent });

  return <span>{banner.getLabel()}</span>;
}
```

```tsx
import { Ardor, configuration } from '@venizia/ardor';

@configuration()
class AppSettings {
  readonly environment = 'production';
}

export function EnvironmentLabel() {
  const settings = Ardor.useConfiguration({ target: AppSettings });

  return <span>{settings.environment}</span>;
}
```

## Redux

Both factories need a react-redux `Provider` in the tree. They take a type parameter and take no arguments.

### `DispatchHook.create`

Returns `{ useAppDispatch, useMultipleAppDispatch }`: a typed `useDispatch`, and a callback `(...actions) => void` that dispatches the actions in order and skips falsy ones. The type parameter is `TDispatch extends Dispatch<UnknownAction>`.

```ts
import type { Dispatch, UnknownAction } from '@reduxjs/toolkit';
import { DispatchHook } from '@venizia/ardor';

type AppDispatch = Dispatch<UnknownAction>;

export const { useAppDispatch, useMultipleAppDispatch } = DispatchHook.create<AppDispatch>();

export function useResetAction() {
  const dispatch = useAppDispatch();
  const dispatchMultiple = useMultipleAppDispatch();

  return {
    reset: () => dispatch({ type: 'reset' }),
    batchReset: () => dispatchMultiple({ type: 'step1' }, { type: 'step2' }),
  };
}
```

### `SelectorHook.create`

Returns `{ useAppSelector, useShallowEqualSelector, useDeepEqualSelector }`, typed on the `TState` you pass. They compare with the default comparator, react-redux `shallowEqual`, and a deep comparator. The deep one compares primitives, plain objects, arrays and dates by value (none of them cyclic); any other object, such as a `Map` or a class instance, equals only itself.

```ts
import { SelectorHook } from '@venizia/ardor';

interface RootState {
  user: { name: string };
  settings: { theme: string };
}

export const { useAppSelector, useShallowEqualSelector, useDeepEqualSelector } =
  SelectorHook.create<RootState>();

export function useUserState() {
  const userName = useAppSelector((state) => state.user.name);
  const settings = useShallowEqualSelector((state) => state.settings);
  const user = useDeepEqualSelector((state) => state.user);

  return { userName, settings, user };
}
```
