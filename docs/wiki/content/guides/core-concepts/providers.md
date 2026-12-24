---
title: Providers
description: Understand ARDOR framework providers, how an application binds their options, how ArdorApplication resolves them, and how to replace or leave out one.
---

# Providers

ARDOR coordinates data, authentication, and internationalization through providers. `BaseArdorApplication` binds the default providers as singletons, so your application binds only their options in a `@configuration()` class:

<<< @/../../../examples/5-mins-qs/src/configurations/admin.configuration.ts{ts}

## Framework Providers

| Piece | Default class | Bound key | Options key | Options | Reference |
| --- | --- | --- | --- | --- | --- |
| Data provider | `DefaultRestDataProvider` | `CoreBindings.DEFAULT_REST_DATA_PROVIDER` | `CoreBindings.REST_DATA_PROVIDER_OPTIONS` | Required | [REST data provider](../../references/data-provider) |
| Auth provider | `DefaultAuthProvider` | `CoreBindings.DEFAULT_AUTH_PROVIDER` | `CoreBindings.AUTH_PROVIDER_OPTIONS` | `{ use: true }` to sign in, else `{ use: false }` or omitted | [Auth provider](../../references/auth-provider) |
| i18n provider | `DefaultI18nProvider` | `CoreBindings.DEFAULT_I18N_PROVIDER` | `CoreBindings.I18N_PROVIDER_OPTIONS` | Optional (English only if omitted) | [Internationalization](../../references/i18n) |
| Network service | `DefaultNetworkRequestService` | None (built by data provider) | `CoreBindings.REST_DATA_PROVIDER_OPTIONS` | Required | [Network](../../references/network) |
| Permission provider | None (`IPermissionProvider`) | `CoreBindings.PERMISSION_PROVIDER` | `CoreBindings.PERMISSION_PROVIDER_OPTIONS` (for `RolePermissionProvider`) | Optional | [Permission provider](../../references/permission) |
| Features | None (`Array<TFeature>`) | `CoreBindings.FEATURES` | None | Optional | [Features](../../references/features) |

When `<ArdorApplication />` mounts, `ApplicationProvider.resolve` reads the options and providers from the container and passes `dataProvider`, optional `authProvider`, and `i18nProvider` to react-admin's `CoreAdmin`.

## Reading a provider

Inside react-admin, use react-admin's hooks. Outside it, `Ardor.useProvider({ key })` is typed directly for `CoreBindings` keys with no generic or augmentation:

```tsx
import { Ardor, CoreBindings, type IDataProvider } from '@venizia/ardor';
import { useAuthProvider, useDataProvider } from 'ra-core';

export const Providers = () => {
  const dataProvider = useDataProvider<IDataProvider>();
  const authProvider = useAuthProvider();
  const restDataProvider = Ardor.useProvider({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER });

  return (
    <span>
      {typeof dataProvider.send} {typeof authProvider?.login} {typeof restDataProvider.getList}
    </span>
  );
};
```

## Replace One

Extend the default provider class, override the method you need, and rebind the same `CoreBindings` key in `bindContext()`. Its options remain in `@configuration()`.

In `DefaultRestDataProvider`, besides the react-admin data methods and `send`, the overridable or public methods are `request` (protected), `requestList` (protected), `buildListFilter` (protected), `toAffectedIds` (protected), `createNetworkService` (protected), `getDataSourceAuth` (public), and `getNetworkService` (public).

```ts
import {
  BaseArdorApplication,
  CoreBindings,
  DefaultRestDataProvider,
  type IApplicationInfo,
} from '@venizia/ardor';
import { BindingScopes } from '@venizia/ignis-inversion';
import { type GetOneParams, type GetOneResult, type RaRecord } from 'ra-core';

export class CustomRestDataProvider extends DefaultRestDataProvider {
  override async getOne<RecordType extends RaRecord = RaRecord>(opts: {
    resource: string;
    params: GetOneParams<RecordType>;
  }): Promise<GetOneResult<RecordType>> {
    const result = await super.getOne(opts);

    return { ...result, data: { ...result.data, isLoaded: true } };
  }
}

// Not shown: CoreBindings.REST_DATA_PROVIDER_OPTIONS, required by start().
export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'Shop admin' };
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
      .toProvider(CustomRestDataProvider)
      .setScope(BindingScopes.SINGLETON);
  }
}
```

Use the same pattern for `DefaultAuthProvider`, `DefaultI18nProvider`, or `CountRestDataProvider`. Always keep `.setScope(BindingScopes.SINGLETON)`: a bare `bind()` is `TRANSIENT`, so every lookup would build a new provider.

## Leave One Out

### Authentication (No Sign-In)

To run without sign-in, bind `AUTH_PROVIDER_OPTIONS` to `{ use: false }` or omit it completely:

1. `ArdorApplication` resolves the auth provider only when options have `{ use: true }`.
2. Without sign-in, `authProvider` is omitted from `CoreAdmin` props, so no login screen renders and all routes are accessible.
3. In `REST_DATA_PROVIDER_OPTIONS`, set `noAuth: { regex: /./ }` so `DefaultNetworkRequestService` skips attaching `Authorization` headers.

Two checks prevent accidental open access:

- Binding a custom provider under `CoreBindings.DEFAULT_AUTH_PROVIDER` without binding `AUTH_PROVIDER_OPTIONS` fails at `start()`.
- Defining a route with `access` or `auth: { use: true }` while sign-in is off fails at mount and names the route.

### Permission Provider

When `CoreBindings.PERMISSION_PROVIDER` is unbound, `authProvider.canAccess` is omitted and react-admin allows every check (`useCanAccess` resolves `true`). A route with `access` is the exception: `ArdorApplication` throws at mount and names the route when no permission provider is bound.

### Features

`AbstractArdorApplication.features()` returns `[]` by default. Without features, `ArdorApplication` mounts only the `resources` and `routes` passed as props.

## Next Steps

- [Configuration](./configuration): Bind provider options in `@configuration()`
- [REST data provider](../../references/data-provider): Complete data provider reference
- [Auth provider](../../references/auth-provider): Authentication options and session management
