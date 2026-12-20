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

const ProductList = () => <ListBase resource="products"><p>Product list</p></ListBase>;

export const App = (props: { container: Container }) => (
  <ArdorApplication
    container={props.container}
    suspense={<p>Loading...</p>}
    resources={[{ name: 'products', list: ProductList }]}
    routes={[{ path: '/settings', element: <p>Settings</p> }]}
  />
);
```

## Resource definitions

Each `ResourceProps` entry requires `name`; all screens are optional:

- `list`: `/:resource` (`<ListBase>`, calls `getList`, reads via `useListContext()`)
- `create`: `/:resource/create` (`<CreateBase>`, calls `create`)
- `edit`: `/:resource/:id` (`<EditBase>`, calls `getOne` then `update`)
- `show`: `/:resource/:id/show` (`<ShowBase>`, calls `getOne`)
- Optional `icon` and `recordRepresentation`.

## Data provider call lifecycle

| Screen / hook | Data provider call | HTTP |
| --- | --- | --- |
| `<ListBase>` | `getList(resource, params)` | `GET /{resource}?filter={where,order,limit,skip}` (`Content-Range` total) |
| `<CreateBase>` | `create(resource, { data })` | `POST /{resource}` |
| `<EditBase>` load / save | `getOne` / `update` | `GET` / `PATCH /{resource}/{id}` |
| `<ShowBase>` | `getOne(resource, { id })` | `GET /{resource}/{id}` |
| `useDelete()` | `delete(resource, { id })` | `DELETE /{resource}/{id}` |
| `useDeleteMany()` | `deleteMany(resource, { ids })` | `DELETE /{resource}` body `{ where: { id: { inq: ids } } }` (throws on empty `ids`) |
| `useUpdateMany()` | `updateMany(resource, { ids, data })` | `PATCH /{resource}` body `{ ...data, where: { id: { inq: ids } } }` (throws on empty `ids` or `data.where`) |

See [REST data provider reference](../../references/data-provider) for full options and filter encoding.

## Custom routes and feature routes

`routes` entries take React Router `RouteProps` plus `access`, `auth`, and `layout`. Routes without `access` or `auth: { use: true }` are open unless `requireAuth` is set on `ArdorApplication`.

- `access: { resource, action }`: requires sign-in and `canAccess`; fails at mount if sign-in is off or no `PERMISSION_PROVIDER` is bound.
- `auth: { use: true }`: requires sign-in only (no permission check); fails at mount if sign-in is off.
- `layout: { use: false }`: renders in `<CustomRoutes noLayout>`. Under `requireAuth`, a public page needs **both** `layout: { use: false }` and `auth: { use: false }` (see [Public pages and pages outside the layout](../../references/features#public-pages-and-pages-outside-the-layout)).
- Features bundle `resources`, `routes`, and `menu` entries (`useMenuEntries()`; see [Features](../../references/features)). `Feature.mount()` mounts app entries first and throws on duplicate resource names, duplicate route paths, or routes matching `/<resource>`.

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

- `Ardor.useRepository({ target })`: resolves a registered repository (spread `dataProvider.getDataSourceAuth()` into its `HTTPDataSource` so it shares headers, token, and 401 refresh; see [Repositories](../../references/repository)).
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

`IArdorApplicationProps` extends `Omit<CoreAdminProps, 'children'>` and forwards `loginPage` (`false` disables `/login`), `dashboard`, `catchAll`, `layout`, `title`, `basename`, `requireAuth` (needs sign-in on, else mount throws; see [Mixing public and signed-in pages](../../references/features#mixing-public-and-signed-in-pages)), and `disableTelemetry`.

## Next steps

- [Application](./application): container startup and provider mounting
- [Providers](./providers): default provider contracts and registration
- [Dependency injection](./dependency-injection): resolving repositories and services with hooks
- [Build an admin](../tutorials/build-an-admin): end-to-end tutorial
