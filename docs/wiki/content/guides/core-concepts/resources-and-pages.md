---
title: Resources and Pages
description: Register resource CRUD screens, custom routes, feature routes, and ARDOR hooks in ArdorApplication.
---

# Resources and Pages

Register resource screens with `resources` and custom URL routes with `routes` on `<ArdorApplication />`.

```tsx
import { ArdorApplication } from '@venizia/ardor';
import type { Container } from '@venizia/ignis-inversion';
import { ListBase } from 'ra-core';

const ProductList = () => {
  return (
    <ListBase resource="products">
      <p>Product list</p>
    </ListBase>
  );
};

export const App = (props: { container: Container }) => {
  return (
    <ArdorApplication
      container={props.container}
      suspense={<p>Loading...</p>}
      resources={[{ name: 'products', list: ProductList }]}
      routes={[{ path: '/settings', element: <p>Settings</p> }]}
    />
  );
};
```

## Resource definitions

Each `ResourceProps` entry requires `name`; screens are optional (`icon` and `recordRepresentation` are also optional):

- `list`: `/:resource` (`<ListBase>`, calls `getList`, reads via `useListContext()`)
- `create`: `/:resource/create` (`<CreateBase>`, calls `create`)
- `edit`: `/:resource/:id` (`<EditBase>`, calls `getOne` then `update`)
- `show`: `/:resource/:id/show` (`<ShowBase>`, calls `getOne`)

## Data provider call lifecycle

Screens and hooks map onto `DefaultRestDataProvider` methods (`getList`, `create`, `getOne`, `update`, `delete`, `deleteMany`, `updateMany`). Bulk calls throw before sending when `ids` is empty; `updateMany` also throws if `data` contains a `where` field. See [REST data provider reference](../../references/data-provider) for HTTP methods, bodies, `Content-Range`, and filter encoding.

## Custom routes and feature routes

`routes` entries extend React Router `RouteProps` with `access`, `auth`, and `layout`. Routes without `access` or `auth: { use: true }` are open unless `requireAuth` is set on `ArdorApplication`.

- `access: { resource, action }`: requires sign-in and `canAccess`; fails at mount if sign-in is off or no `PERMISSION_PROVIDER` is bound.
- `auth: { use: true }`: requires sign-in only; fails at mount if sign-in is off.
- `layout: { use: false }`: renders in `<CustomRoutes noLayout>`. Under `requireAuth`, a public page needs **both** `layout: { use: false }` and `auth: { use: false }`.
- Features bundle `resources`, `routes`, and `menu` entries (`useMenuEntries()`; see [Features](../../references/features)). `Feature.mount()` mounts app entries first and throws on duplicate resource names, duplicate route paths, routes matching `/<resource>`, routes missing both `id` and `path`, or routes combining `access` with `auth: { use: false }`.

```tsx
import { Feature, type TFeature } from '@venizia/ardor';

export const SettingsFeature: TFeature = Feature.define({
  name: 'settings',
  routes: [
    { path: '/settings', element: <h1>Settings</h1>, access: { resource: 'settings', action: 'edit' } },
    { path: '/reset-password', element: <h1>Reset</h1>, layout: { use: false }, auth: { use: false } },
  ],
});
```

## Reaching ARDOR from a page

Use hooks from the `Ardor` namespace (identical to top-level imports):

- `Ardor.useRepository({ target })`: resolves a registered repository (spread `dataProvider.getDataSourceAuth()` into its `HTTPDataSource` to share headers, token, and 401 refresh; see [Repositories](../../references/repository)).
- `Ardor.useTranslate()` / `Ardor.useUntypedTranslate()`: translates keys from `I18N_PROVIDER_OPTIONS`.
- `Ardor.useRefreshToken()`: calls `authProvider.refreshToken()` and invalidates `['auth', 'canAccess']`.
- `Ardor.useNotifyError()`: shows an `ApplicationError` via react-admin notifications (see [useNotifyError](../../references/hooks#usenotifyerror)).
- `Ardor.useApplicationLogger()`: log through this, never `console`.

```tsx
import { Ardor } from '@venizia/ardor';

export const Toolbar = () => {
  const translate = Ardor.useUntypedTranslate();
  const notifyError = Ardor.useNotifyError();
  const refreshToken = Ardor.useRefreshToken();
  const logger = Ardor.useApplicationLogger();

  return (
    <button
      onClick={() => {
        logger.info('refreshing');
        void refreshToken().catch(notifyError);
      }}
    >
      {translate('app.refresh')}
    </button>
  );
};
```

## CoreAdmin props

`IArdorApplicationProps` forwards react-admin `CoreAdminProps` (except `children`), including `loginPage` (`false` disables `/login`), `dashboard`, `catchAll`, `layout`, `title`, `basename`, `requireAuth` (throws at mount if sign-in is off), and `disableTelemetry`.

## Next steps

- [Application](./application): container startup and provider mounting
- [Providers](./providers): default providers and overrides
- [Dependency injection](./dependency-injection): resolving repositories and services with hooks
