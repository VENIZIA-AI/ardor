---
title: Permission provider
description: Bind IPermissionProvider under CoreBindings.PERMISSION_PROVIDER to control what react-admin screens and actions are visible or blocked.
---

# Permission provider

> [!WARNING]
> The permission provider decides what the interface shows, not what a user may do. Roles live in browser storage and the provider runs in the browser, so users can edit both. The backend must check every permission on every request.

Plug in either `RolePermissionProvider` (a static role-to-grants table) or your own `IPermissionProvider` class, bound under `CoreBindings.PERMISSION_PROVIDER`.

ARDOR binds none by default. **An unbound provider allows every resource check** because `DefaultAuthProvider` omits `canAccess`. Routes with `access` are the exception: they fail at mount and name the route.

## A role table with RolePermissionProvider

`RolePermissionProvider` checks the role names stored at sign-in (`DefaultAuthService.getRoles()`). Sign-in must be on ([Add sign-in](../guides/tutorials/add-sign-in)):

```ts
import { BindingScopes } from '@venizia/ignis-inversion';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import {
  BaseArdorApplication,
  configuration,
  CoreBindings,
  provide,
  RolePermissionProvider,
  type IApplicationInfo,
  type IRestDataProviderOptions,
  type IRolePermissionProviderOptions,
  type TArtifactIndexInput,
  type TAuthProviderOptions,
} from '@venizia/ardor';

export class Roles {
  static readonly ADMIN = 'admin';
  static readonly EDITOR = 'editor';
  static readonly AUDITOR = 'auditor';
}

@configuration()
export class PermissionConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restOptions(): IRestDataProviderOptions {
    return { url: '/api', noAuth: { paths: ['/auth/sign-in'] } };
  }

  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  authOptions(): TAuthProviderOptions {
    return { use: true };
  }

  @provide({ key: CoreBindings.PERMISSION_PROVIDER_OPTIONS })
  permissionOptions(): IRolePermissionProviderOptions {
    return {
      grants: {
        [Roles.ADMIN]: ['*'],
        [Roles.EDITOR]: ['orders.*'],
        [Roles.AUDITOR]: ['*.list', '*.show'],
      },
    };
  }
}

export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'A shop back office' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.PERMISSION_PROVIDER })
      .toClass(RolePermissionProvider)
      .setScope(BindingScopes.SINGLETON);
  }
}
```

Use `access: { resource, action }` on routes or menu entries ([A route that needs permission](./features#a-route-that-needs-permission)), `useCanAccess` from `ra-core` inside components, or [`useRoles`](./hooks#useroles) to read the current role set.

### Grant patterns

Each grant is `<resource>.<action>` or `*`:

| Pattern | Allows |
|---|---|
| `'orders.edit'` | The `edit` action on `orders` |
| `'orders.*'` | Every action on `orders` |
| `'*.list'` | The `list` action on every resource |
| `'*'` | Everything |

Rules:

- Grants across multiple roles add up. There is no deny grant.
- Users with no roles, no stored token (even if roles remain in storage), or unknown roles are denied.
- Roles are read on every check, so a new sign-in takes effect immediately.
- Invalid patterns (non-string, missing dot other than `'*'`, multiple dots, empty side like `'orders.'`) throw when built, naming the role and pattern.
- Resources containing a dot match only `'*.<action>'` or `'*'`.

> [!NOTE]
> Roles are read at sign-in only. Token refresh keeps the stored roles, so server role changes appear on the next sign-in.

## Your own provider

Implement `IPermissionProvider` when decisions come from an endpoint, inspect `record`, or combine multiple fields, and bind it under `CoreBindings.PERMISSION_PROVIDER`:

```ts
import { BindingScopes } from '@venizia/ignis-inversion';
import {
  BaseArdorApplication,
  CoreBindings,
  type IApplicationInfo,
  type IPermissionProvider,
} from '@venizia/ardor';

export class AppPermissionProvider implements IPermissionProvider {
  async canAccess(opts: { resource: string; action: string; record?: unknown }): Promise<boolean> {
    if (opts.resource === 'admin' && opts.action === 'delete') {
      return false;
    }
    return true;
  }
}

export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'A shop back office' };
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.PERMISSION_PROVIDER })
      .toClass(AppPermissionProvider)
      .setScope(BindingScopes.SINGLETON);
  }
}
```

## Options

`RolePermissionProvider` reads `IRolePermissionProviderOptions` from `CoreBindings.PERMISSION_PROVIDER_OPTIONS`:

| Field | Type | Default | Meaning |
|---|---|---|---|
| `grants` | `Record<string, Array<string>>` | required | Role name to its [grant patterns](#grant-patterns) |

`canAccess` receives:

| Field | Type | Default | Meaning |
|---|---|---|---|
| `resource` | `string` | required | Resource name (e.g. `'orders'`) |
| `action` | `string` | required | Action name (e.g. `'list'`, `'edit'`) |
| `record` | `unknown` | `undefined` | Record for record-level checks |
| `signal` | `AbortSignal` | `undefined` | Passed by react-admin; `DefaultAuthProvider` does **not** forward it to `IPermissionProvider.canAccess` |

## How react-admin consumes canAccess

react-admin calls `canAccess` for resource pages. Custom routes call it only when declaring `access` ([A route that needs permission](./features#a-route-that-needs-permission)). Feature `menu` entries are returned by `useMenuEntries()` only once `canAccess` allows them (hidden while pending or failing; all shown when no `canAccess` is bound).

### Who can open a custom route

See [Mixing public and signed-in pages](./features#mixing-public-and-signed-in-pages) and [Public pages and pages outside the layout](./features#public-pages-and-pages-outside-the-layout) for the route guard matrix.

`IFeatureBase.permissions` enforces nothing; it is metadata for role editors. Only `access` on a route or menu entry invokes `canAccess`.

`useCanAccess` caches under `['auth', 'canAccess', { ...restParams, recordId: record?.id, resource }]` and `useMenuEntries` under `['auth', 'canAccess', { action, resource }]`. When switching tenant or workspace, call `queryClient.invalidateQueries({ queryKey: ['auth'] })`.

## Auth provider subclassing

`DefaultAuthProvider` accepts `permissionProvider` as an optional fourth constructor argument (`@inject({ key: CoreBindings.PERMISSION_PROVIDER, isOptional: true })`). Subclasses with their own constructor do not need to forward it: `value()` falls back to resolving `CoreBindings.PERMISSION_PROVIDER` optionally from the container.

> [!WARNING]
> Do not inject `CoreBindings.DEFAULT_AUTH_PROVIDER` in your permission provider's constructor, or container resolution hits a circular dependency. Inject `CoreBindings.DEFAULT_AUTH_SERVICE` instead, or resolve the auth provider lazily inside `canAccess()`.

## Related

- [Auth provider](./auth-provider): `DefaultAuthProvider`, `getRoles`, and `canAccess`
- [Features](./features): route `access` and menu entries
- [Binding keys](./binding-keys): `CoreBindings.PERMISSION_PROVIDER`
