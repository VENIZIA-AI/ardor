---
title: Binding keys and registration
description: Which key do I write, and when? Resolve a class by the class, use the CoreBindings constants, and read the scoped storage keys from the auth service.
---

# Binding keys and registration

Every service, repository, provider and option lives in the container under a string key. This page answers one question: which key do you write, and when? Most of the time the answer is none.

## A class: resolve it by the class

A class has no key of yours. A stereotype or a by-hand method (`this.service(X)`) derives the key, records it on the class, and you resolve the class by itself: `Ardor.useService({ target: X })`, `@inject({ target: X })`. A production build renames classes, and the key goes with the class, not with its name.

How a class gets registered, and which registration wins a shared key, is in [Auto boot](../guides/core-concepts/auto-boot) and [The bind order](../guides/core-concepts/configuration#the-bind-order). Scopes are in [Dependency injection](../guides/core-concepts/dependency-injection#scopes-singleton-by-default-in-the-browser).

```ts
import { BaseArdorApplication, CoreBindings, type IApplicationInfo } from '@venizia/ardor';

class PricingService {}

export class App extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'Shop admin' };
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });

    // Bound under services.PricingService; resolve it with { target: PricingService }.
    this.service(PricingService);
  }
}
```

A class that needs a key of its own takes `binding: { namespace, key }` on its stereotype and is still resolved by `{ target }`.

## A value with no class: a literal key

Only a value that is not a class takes a key you write: an option object, a constant, a provider. Keep each such key as a `static readonly` member of a constants class, made with `BindingKey.build<T>` so `useInjectable` returns its type with no generic. See [Module augmentation](./module-augmentation) for typing the keys of values you bind by hand, and [Services](./services#reach-the-data-provider-from-a-service) for a service that injects the data provider.

## Never hard-code a key CoreBindings already has

`CoreBindings` is a class of static readonly keys, each made by `BindingKey.build<T>` with the type of its value. A few of them:

```ts no-check
export class CoreBindings {
  static readonly APPLICATION_INSTANCE = BindingKey.build<AbstractArdorApplication>({
    key: '@app/application/instance',
  });

  static readonly FEATURES = BindingKey.build<Array<IFeatureBase>>({
    key: '@app/application/features',
  });

  static readonly AUTH_PROVIDER_OPTIONS = BindingKey.build<TAuthProviderOptions>({
    key: '@app/application/options/auth',
  });
}
```

Write `CoreBindings.DEFAULT_REST_DATA_PROVIDER`, never `'@app/application/data/rest/default'`. The string is an implementation detail; the constant is the contract. The twelve keys are in the [Binding keys reference](../references/binding-keys).

## Session keys: ask the auth service

An application with an `IApplicationInfo.id` keeps its session under scoped keys. `authService.keys` returns the keys of this application, and `LocalStorageKeys.scoped({ id })` returns them from an `id`. The bare constants (`KEY_AUTH_TOKEN` and the other two) are the keys of an application with no `id`.

```ts
import { LocalStorageKeys } from '@venizia/ardor';

export const tokenKey: string = LocalStorageKeys.scoped({ id: 'shop' }).token;
```

## Common pitfalls

- **Registering a framework slot with `service()`.** `this.service(MyRestDataProvider)` binds `services.MyRestDataProvider`, which nothing reads. Replace a default by binding your provider under its `CoreBindings` key in `bindContext()` ([Providers](../guides/core-concepts/providers#replace-one)).
- **Hand-wiring a default provider.** The application already binds them: bind their options and nothing else ([Configuration](../guides/core-concepts/configuration)).
- **Resolving before `start()`.** The keys do not exist until `start()` has run.
- **Assuming `bind().toClass()` is a singleton.** A bare `bind({ key })` is transient until you call `.setScope(BindingScopes.SINGLETON)`; stereotypes, the by-hand methods, `bindingList()` and `@provide` default to singleton.
- **Two classes on one key.** Two unrelated classes that end on one key, when at least one pins it with `binding`, throw at `start()`; so do two that derive one key. A subclass may take the key of its parent. See [Auto boot errors](../guides/core-concepts/auto-boot-errors).
- **A decorated class that nothing lists.** A decorator alone registers nothing: list the class in `artifacts()`, or register it by hand.
- **Copying a `CoreBindings` string.** Use the constant. The string is not part of the public contract.

## Related

- [Binding keys reference](../references/binding-keys): the full list of `CoreBindings` and `LocalStorageKeys`
- [Application](../references/application): `start()`, `bindContext()`, the registration methods
- [Services](./services): `BaseService`, `HTTPRepository` and `@api()`
- [Hooks](../references/hooks): `useService`, `useRepository` and `useInjectable`
- [Module augmentation](./module-augmentation): typing translation keys and the keys of values bound by hand
