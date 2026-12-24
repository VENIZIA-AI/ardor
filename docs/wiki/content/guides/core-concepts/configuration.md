---
title: Configuration
description: Configure ARDOR with @configuration and @provide, read per-environment values with RuntimeConfig, and follow the preConfigure() bind order.
---

# Configuration

The configuration class is the main way to configure ARDOR: decorate a class with `@configuration()` and return provider options from `@provide({ key })` methods. `BaseArdorApplication` binds the providers themselves, so you bind only options.

```ts
import {
  configuration,
  CoreBindings,
  type IRestDataProviderOptions,
  provide,
  type TAuthProviderOptions,
} from '@venizia/ardor';

@configuration()
export class ExampleConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: '/api', noAuth: { paths: ['/auth/sign-in'] } };
  }

  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  authProviderOptions(): TAuthProviderOptions {
    return { use: true, paths: { afterLogin: '/dashboard' } };
  }
}
```

- **Lazy and singleton**: Each `@provide({ key })` method runs on the first `application.get({ key })` and caches its result (`BindingScopes.SINGLETON`; pass `scope` to change it). The options for REST data, auth, and i18n are read earlier during `start()` so missing bindings fail at boot (see [Failing at boot](../../references/application#failing-at-boot)).
- **Options shape**: Return a plain object. For auth, return `{ use: true, paths? }` to enable sign-in or `{ use: false }` to disable it (`afterLogin` lives under `paths`). Leaving auth options unbound means `{ use: false }`.
- **Replacing a provider**: Bind your subclass in `bindContext()` (see [Providers](./providers#replace-one)).

## Application-bound keys

`CoreBindings` defines twelve keys; the framework binds the provider and lifecycle keys itself (full list in [Binding keys](../../references/binding-keys)). An application typically binds only these:

| Key | Value | If unbound |
| --- | --- | --- |
| `CoreBindings.REST_DATA_PROVIDER_OPTIONS` | `IRestDataProviderOptions` | `start()` rejects |
| `CoreBindings.AUTH_PROVIDER_OPTIONS` | `TAuthProviderOptions` | Treated as `{ use: false }` (no sign-in) |
| `CoreBindings.I18N_PROVIDER_OPTIONS` | `II18nProviderOptions` | English only |
| `CoreBindings.PERMISSION_PROVIDER` | `IPermissionProvider` | Every `canAccess` check passes |
| `CoreBindings.PERMISSION_PROVIDER_OPTIONS` | `IRolePermissionProviderOptions` | Required only by `RolePermissionProvider` |

A route with `access` requires both sign-in (`use: true`) and a bound `PERMISSION_PROVIDER`; without either, `ArdorApplication` throws at mount and names the route.

## Values that change per environment

To run one built image across environments, read settings at runtime with `RuntimeConfig`. `get` checks `window.__APP_CONFIG__` (`config.js`), then `buildTimeEnv` (`import.meta.env`), then `defaultValue`. `getRequired` throws when unset. Full options and error codes are in [Runtime config](../../references/runtime-config).

```ts
import { RuntimeConfig } from '@venizia/ardor';

export class PageSizeConfig {
  static readonly KEY = 'VITE_PAGE_SIZE';
  static readonly DEFAULT = 25;
}

export const pageSize: number = RuntimeConfig.get({
  key: PageSizeConfig.KEY,
  transform: (raw) => {
    return Number(raw);
  },
  defaultValue: PageSizeConfig.DEFAULT,
});

export const apiURL: string = RuntimeConfig.getRequired({ key: 'VITE_API_URL' });
```

Pass `buildTimeEnv: import.meta.env` so `vite dev` reads `.env`:

<<< @/../../../presets/app/files/src/configurations/admin.configuration.ts{ts}

> [!WARNING]
> Only `VITE_` variables reach `config.js`, and every visitor can read them. Never put a secret in `VITE_` variables.

For `IApplicationInfo`: set `id` (letters, digits, `.`, `_`, `-`, not dots only) on every application sharing an origin so `localStorage` keys stay scoped (`@app/auth/<id>/...`, `@app/store/<id>/...`, `@app/prefs/<id>/...`). Without `id`, one sign-out sweeps another app's store keys. The `version` `'0.0.0'` in the preset is a placeholder; real build versions come from `buildInfoFile` of `@venizia/ardor/vite` (see [Vite setup](../get-started/vite-setup#write-build-info-json-for-an-about-page)).

## The bind order

During `application.start()`, `preConfigure()` runs these steps in order:

1. Binds `CoreBindings.APPLICATION_INSTANCE` to `this`.
2. Awaits `getAppInfo()`, validates it (`name` non-empty, `version` string, valid `id`), and binds `CoreBindings.APPLICATION_INFO`.
3. Runs `bindDefaults()` (`BaseArdorApplication` binds the default providers and `DefaultAuthService` as singletons).
4. Runs `registerArtifacts()` over `artifacts()` plus each feature's `artifacts` and `configurations`. Configurations sort together by `after`, then class name. Classes bind in category order (`configurations`, `datasources`, `components`, `repositories`, `services`, custom types, controllers); `configurations` and `components` also bind their `@provide({ key })` methods. A class whose `when` returns `false` is skipped.
5. Runs `registerFeatures()`, checking unique feature names and binding `CoreBindings.FEATURES`.
6. Runs `bindingList()`, binding each class under its literal key as a singleton. Throws on a key locked with `allowOverride: false`.
7. Awaits `bindContext()`, then logs any decorated classes nothing registered (warning if nothing was registered, debug otherwise).

Later steps replace earlier bindings of the same key. A class with `allowOverride: false` is replaced only by `bindContext()`. Missing provider options reject `start()` in `BaseArdorApplication.postConfigure()`.

## Other ways to bind

### `bindingList()`

Override `bindingList(): Record<string, TClass<unknown>>` to bind undecorated or third-party classes under literal keys as singletons. Store keys as `static readonly` members of a constants class. Because the binding records the key on the class, hooks still resolve it by `{ target }`.

```tsx
import { Ardor, BaseArdorApplication, type IApplicationInfo } from '@venizia/ardor';
import { type TClass } from '@venizia/ignis-inversion';

class CatalogService {
  list() {
    return ['item-1', 'item-2'];
  }
}

export class CatalogKeys {
  static readonly SERVICE = 'services.CatalogService';
}

// Not shown: CoreBindings.REST_DATA_PROVIDER_OPTIONS, required by start().
export class CustomBindingListApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'Shop admin' };
  }

  override bindingList(): Record<string, TClass<unknown>> {
    return { [CatalogKeys.SERVICE]: CatalogService };
  }

  bindContext(): void {}
}

export const Catalog = () => {
  const catalog = Ardor.useService({ target: CatalogService });

  return (
    <ul>
      {catalog.list().map((item) => {
        return <li key={item}>{item}</li>;
      })}
    </ul>
  );
};
```

### `bindContext()`

Use `bindContext()` for manual registration or deterministic overrides:

```ts
import {
  BaseArdorApplication,
  CoreBindings,
  type IApplicationInfo,
  RuntimeConfig,
} from '@venizia/ardor';

class InventoryService {
  count() {
    return 42;
  }
}

export class CustomManualApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'Shop admin' };
  }

  bindContext(): void {
    this.service(InventoryService);

    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({
      url: RuntimeConfig.getRequired({ key: 'VITE_API_URL' }),
      noAuth: { paths: ['/auth/sign-in'] },
    });
  }
}
```

Manual helpers on `AbstractArdorApplication`: `this.service(Target)`, `this.repository(Target)`, `this.dataSource(Target)`, and `this.component(Target)`. Each uses the `binding` option, else the stereotype's key, else `<namespace>.<Target.name>`, and defaults to `SINGLETON`. Use `this.bind({ key }).toValue(...)` for arbitrary values.

## Multiple configuration classes and duplicate keys

You can split options across multiple `@configuration()` classes:

- **Class key collisions**: Two `@configuration()` classes that derive the same `configurations.<ClassName>` key (for example after minification) throw at `start()`.
- **Provided key collisions**: If two `@provide()` methods target the same key, **no error is thrown** and the last registration wins silently. Do not rely on registration order; use `bindContext()` for intentional overrides.
