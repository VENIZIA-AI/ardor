---
title: Features
description: Package domain modules with configurations, resources, routes, menus, and messages, mount them in BaseArdorApplication, and read them with useFeatures.
---

# Features

Features bundle configurations, artifacts, react-admin resources, custom routes, menu entries, and localized messages into modules mounted by `BaseArdorApplication`.

```tsx
import React from 'react';
import { BaseArdorApplication, configuration, CoreBindings, Feature, type IApplicationInfo, type IFeatureBase } from '@venizia/ardor';

@configuration()
export class OrdersConfiguration {}

export const ordersFeature = Feature.define({
  name: 'orders',
  configurations: [OrdersConfiguration],
  resources: [{ name: 'orders', list: () => <div>Orders</div> }],
  routes: [{ path: '/orders/analytics', element: <div>Analytics</div> }],
  messages: {
    en: { orders: { title: 'Orders' } },
    vi: () => Promise.resolve({ orders: { title: 'Đơn hàng' } }),
  },
  permissions: ['orders.read', 'orders.export'],
  menu: [{ label: 'orders.title', to: '/orders', access: { resource: 'orders', action: 'read' } }],
});

export class CommerceApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'commerce-admin', version: '1.0.0', description: 'Commerce admin' };
  }
  override features(): Array<IFeatureBase> {
    return [ordersFeature];
  }
  bindContext(): void {
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });
  }
}
```

## What it does

| Export | Kind | Purpose |
| --- | --- | --- |
| `Feature` | class | `define()`, `read()`, `mount()`, `hasPendingMessages()`, `loadMessages()`, `verifyMessages({ features, locales })` |
| `TFeature<TExtension>` | type | Full feature spec including UI fields and optional shell extension |
| `IFeatureBase` | interface | Container contract (`name`, `configurations`, `artifacts`, `permissions`) |
| `IMenuEntry` | interface | `{ label, to, access?, icon? }` |
| `TFeatureMessages` | type | Map of locale codes to message objects or lazy loader functions |
| `TArdorRoute` / `IRouteAccess` | type / interface | React Router route plus `access` (`{ resource, action }`), `auth`, and `layout` |
| `useFeatures` / `useMenuEntries` | hook | Mounted features and permitted menu entries |
| `CoreBindings.FEATURES` | binding key | `'@app/application/features'`, bound in `preConfigure()` |

`Feature.verifyMessages({ features, locales })` loads and merges messages per locale without changing provider locale and rejects on the first failure (`assertArdorApplicationBoots` uses it).

## Options

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | required | Unique feature identifier within the app |
| `configurations` | `Array<TClass<unknown>>` | `undefined` | `@configuration()` classes registered by value (prevents tree-shaking under `sideEffects: false`); non-configuration throws at `start()` |
| `artifacts` | `IArtifactIndex` | `undefined` | Feature's stereotyped classes registered alongside the app's |
| `resources` | `Array<ResourceProps>` | `undefined` | React-admin `<Resource>` definitions |
| `routes` | `Array<TArdorRoute>` | `undefined` | Custom routes; open unless guarded by `access`, `auth: { use: true }`, or `requireAuth` |
| `messages` | `TFeatureMessages` | `undefined` | Locale dictionaries or `() => Promise<object>` loaders |
| `menu` | `Array<IMenuEntry>` | `undefined` | Ordered menu links (`label` is a translation key; `icon` is mapped by your shell) |
| `permissions` | `Array<string>` | `undefined` | Metadata for role editors; enforces nothing (only `access` enforces) |
| `TExtension` fields | `TExtension` | `undefined` | Custom shell metadata preserved by `Feature.define<TExtension>()`; must not clash with ARDOR fields |

## A route that needs permission

react-admin does not guard custom routes. Adding `access: { resource, action }` wraps the route in `Authenticated` and `CanAccess`, redirecting unauthorized users to `/access-denied`.

- Fails at mount (naming the route) if sign-in is off or no `PERMISSION_PROVIDER` is bound; `auth: { use: true }` fails the same way if sign-in is off.
- Works identically on `ArdorApplication` `routes` prop and with `Component` instead of `element`.
- Resource `show` and `edit` pages check access individually before mounting, avoiding unauthorized `getOne` calls.
- Hiding a page is not security: the backend must enforce every permission.

## Public pages and pages outside the layout

| Field | Effect |
| --- | --- |
| None | Inside the layout; requires sign-in only when `requireAuth` is set |
| `auth: { use: true }` | Signed-in users only (no permission check); fails at mount if sign-in is off |
| `auth: { use: false }` | Marks the route public; throws in `Feature.mount()` if combined with `access` |
| `layout: { use: false }` | Renders in `<CustomRoutes noLayout>`; still waits for sign-in under `requireAuth` unless `auth: { use: false }` |

```tsx
import type { TArdorRoute } from '@venizia/ardor';

const AcceptInvitePage = () => <p>Accept the invitation</p>;
const ProfilePage = () => <p>Profile</p>;

export const routes: Array<TArdorRoute> = [
  { path: '/accept-invite', element: <AcceptInvitePage />, layout: { use: false }, auth: { use: false } },
  { path: '/profile', element: <ProfilePage />, auth: { use: true } },
];
```

## Mixing public and signed-in pages

| Route | Sign-in on | Sign-in on, with `requireAuth` |
|---|---|---|
| No option, inside the layout | Open | Signed-in users only (react-admin guards the layout) |
| `access` | Signed-in users that `canAccess` allows | Same |
| `auth: { use: true }` | Signed-in users only | Same |
| `auth: { use: false }`, inside the layout | Open | Signed-in users only (react-admin guards the layout) |
| No option, with `layout: { use: false }` | Open | Signed-in users only |
| `auth: { use: false }`, with `layout: { use: false }` | Open | Open |

A public page under `requireAuth` requires both `layout: { use: false }` and `auth: { use: false }`.

## Mount order and conflict checks

`Feature.mount({ features, resources, routes })` mounts the app's own `resources` and `routes` first, then each feature's in `features()` order. Exact errors:

- **Duplicate feature name (`start`):** `[features] Two features are named '${feature.name}' | A feature name is unique within an application`
- **Duplicate resource name (`mount`):** `[features] Resource '${resource.name}' is mounted by both '${owner}' and '${entry.owner}' | A resource name is unique within an application`
- **Duplicate route path (`mount`):** `[features] Route '/orders' is mounted by both 'commerce' (resource 'orders') and 'shadow' | A route path is unique within an application and is not the path of a resource` (slashes trimmed and lowercased unless `caseSensitive`)
- **Route with no key (`mount`):** `[features] A route of '<owner>' has neither an id nor a path` (key is `id`, else `path`)
- **Public route with access (`mount`):** throws naming `path` (or `id`) when `access` and `auth: { use: false }` are combined.

## Mount a filtered list

Filter `Feature.read()` and pass the result to `<ArdorApplication features={features} />`. Pass a stable array reference and remount with a `key` when the filter input changes:

```tsx
import React from 'react';
import { type Store } from '@reduxjs/toolkit';
import { ArdorApplication, type BaseArdorApplication, Feature, type TFeature } from '@venizia/ardor';

interface IIndustryExtension { industries?: Array<string>; }

export const IndustryShell: React.FC<{ application: BaseArdorApplication; reduxStore: Store; industry: string }> = ({
  application,
  reduxStore,
  industry,
}) => {
  const features = React.useMemo(
    () => Feature.read<TFeature<IIndustryExtension>>({ container: application }).filter((f) => f.industries?.includes(industry) ?? false),
    [application, industry],
  );
  return <ArdorApplication key={industry} container={application} reduxStore={reduxStore} suspense={<div>Loading...</div>} features={features} />;
};
```

Omitting a feature from `features` skips mounting its resources and routes, but its container configurations and i18n messages remain bound (duplicate message keys are still checked).

## Message loading and suspense

Merge rules, duplicate-key errors, retries, and `i18nSources` overrides are in [Feature-contributed messages](./i18n#feature-contributed-messages).

## Menu entries

`useMenuEntries()` returns permitted `menu` entries from mounted features (see [useMenuEntries](./hooks#usemenuentries)).

- Link with `Link`, not `<a href>`; translate `label` with `useUntypedTranslate`.
- Access results share react-admin's cache under `['auth', 'canAccess', { resource, action }]`.
- Hiding a link is not protection: guard the route with `access` and enforce permissions on the backend.

## Reading features with useFeatures

`Ardor.useFeatures()` returns the mounted features (see [useFeatures](./hooks#usefeatures)).

## Related

- [Application](./application): lifecycle and `preConfigure()` bind order
- [Binding keys](./binding-keys): `CoreBindings.FEATURES`
- [Permission](./permission): permission vocabulary and provider
- [Internationalization](./i18n): feature messages and overrides
