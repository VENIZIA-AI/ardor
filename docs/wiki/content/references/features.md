---
title: Features
description: Package domain modules with configurations, resources, routes, and messages, mount them in BaseArdorApplication, and read them with useFeatures.
---

# Features

Features package domain configurations, stereotyped classes, react-admin resources, custom routes, menu entries and localized messages into self-contained modules mounted by `BaseArdorApplication`.

```tsx
import React from 'react';
import {
  BaseArdorApplication,
  BaseService,
  BindingKey,
  configuration,
  CoreBindings,
  Feature,
  provide,
  service,
  type IApplicationInfo,
  type IFeatureBase,
} from '@venizia/ardor';

@service()
export class OrderService extends BaseService {
  constructor() {
    super({ scope: OrderService.name });
  }
}

// A value with no class has a key: keep it in a constants class.
export class OrdersBindings {
  static readonly PAGE_SIZE = BindingKey.build<number>({ key: 'orders.pageSize' });
}

@configuration()
export class OrdersConfiguration {
  @provide({ key: OrdersBindings.PAGE_SIZE })
  pageSize(): number {
    return 25;
  }
}

const OrderList: React.FC = () => {
  return <div>Order list</div>;
};

const OrderAnalyticsPage: React.FC = () => {
  return <div>Order analytics</div>;
};

export const ordersFeature = Feature.define({
  name: 'orders',
  configurations: [OrdersConfiguration],
  artifacts: { services: [OrderService] },
  resources: [{ name: 'orders', list: OrderList }],
  routes: [{ path: '/orders/analytics', element: <OrderAnalyticsPage /> }],
  messages: {
    en: { orders: { title: 'Orders', analytics: 'Analytics' } },
    vi: () => {
      return Promise.resolve({ orders: { title: 'Đơn hàng', analytics: 'Thống kê' } });
    },
  },
  permissions: ['orders.read', 'orders.export'],
  menu: [
    { label: 'orders.title', to: '/orders', icon: 'cart' },
    {
      label: 'orders.analytics',
      to: '/orders/analytics',
      access: { resource: 'orders', action: 'export' },
    },
  ],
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
| `Feature` | class | Static helpers to define, read and mount features and to load their messages |
| `TFeature<TExtension>` | type | Full feature specification including resources, routes, messages, menu, and optional shell extensions |
| `IFeatureBase` | interface | Container-level feature contract (`name`, `configurations`, `artifacts`, `permissions`) |
| `IMenuEntry` | interface | A menu link of a feature: `label`, `to`, optional `access` and `icon` |
| `TFeatureMessages` | type | Map of locale codes to message dictionary objects or asynchronous loader functions |
| `TArdorRoute` | type | A React Router route plus `access`, `auth` and `layout`: who may open it, and where it renders |
| `IRouteAccess` | interface | The `resource` and `action` a route with `access` asks the permission provider |
| `useFeatures` | hook | The features `ArdorApplication` mounts, within React components |
| `useMenuEntries` | hook | The menu entries of the mounted features that the user may open |
| `CoreBindings.FEATURES` | binding key | Key `'@app/application/features'`, where `preConfigure()` binds the array that `features()` returns |

The `Feature` helpers:

- **`define()`** types a feature.
- **`read()`** resolves the bound features.
- **`mount()`** merges resources and routes.
- **`hasPendingMessages()`** returns whether a lazy i18n source of the current locale is still to load.
- **`loadMessages()`** loads the lazy i18n sources.
- **`verifyMessages({ features, locales })`** loads and merges the features' messages of each locale, without changing a provider's locale, and rejects on the first failure. `assertArdorApplicationBoots` uses it.

## Options

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | required | Unique identifier for the feature within an application. |
| `configurations` | `Array<TClass<unknown>>` | `undefined` | Stereotyped `@configuration()` classes of the feature. |
| `artifacts` | `IArtifactIndex` | `undefined` | The feature's own stereotyped classes, by value, per group (`services`, `repositories`, ...). |
| `resources` | `Array<ResourceProps>` | `undefined` | React-admin `<Resource>` definitions mounted into the view tree. |
| `routes` | `Array<TArdorRoute>` | `undefined` | Custom routes; each may declare `access`, `auth` and `layout`. |
| `messages` | `TFeatureMessages` | `undefined` | Locale codes mapped to message objects or lazy loaders. |
| `menu` | `Array<IMenuEntry>` | `undefined` | Menu links, in order. `useMenuEntries()` lists those the user may open. |
| `permissions` | `Array<string>` | `undefined` | Permission names the feature's pages use. Metadata only: it enforces nothing. |
| Fields of `TExtension` | `TExtension` | `undefined` | Custom shell metadata you add to the feature, such as the industries it serves. |

- **`name`:** Used in resource ownership checks and diagnostic errors.
- **`configurations`:** Listing them by value prevents bundlers from dropping unreferenced modules under `sideEffects: false`, and the application registers them. A class that is not a `@configuration()` class makes `start()` throw.
- **`artifacts`:** One index, the shape of an entry of the application's `artifacts()`. A feature package that lists its own classes carries them: the application registers what the index lists, with the application's own.
- **`menu`:** Each entry is `{ label, to, access?, icon? }`. `label` is a translation key; `icon` is a name your shell maps to an icon, since ARDOR renders no menu. See [Menu entries](#menu-entries).
- **`resources`:** Mounted after the application's own resources, in the order of the features that `ArdorApplication` mounts (see [Mount order and conflict checks](#mount-order-and-conflict-checks)).
- **`routes`:** A route without `access` or `auth: { use: true }` is open to anyone who types its path, signed in or not, unless the application sets `requireAuth`. See [A route that needs permission](#a-route-that-needs-permission) and [Public pages and pages outside the layout](#public-pages-and-pages-outside-the-layout).
- **`messages`:** A dictionary mapping locale codes to message objects or lazy loader functions returning `Promise<object>`.
- **`permissions`:** Descriptive metadata: the permission names the feature's pages use, for a role editor to list. ARDOR enforces nothing with it. A permission is enforced only by `access`, on a route or on a menu entry. See [Permission](./permission).
- **Fields of `TExtension`:** Preserved by `Feature.define<TExtension>()`. ARDOR carries the extension and never reads it. An extension must not declare a field ARDOR declares, such as `menu`.

## A route that needs permission

react-admin checks neither sign-in nor `canAccess` on a custom route. A route with `access: { resource, action }` is rendered inside react-admin's `Authenticated` and `CanAccess`: a signed-out user is sent to the sign-in page, and a signed-in user is checked with `canAccess` on the [permission provider](./permission) for that `resource` and `action`.

```tsx
import React from 'react';
import { Feature, type TFeature } from '@venizia/ardor';

const SettingsPage: React.FC = () => {
  return <h1>Settings</h1>;
};

export const SettingsFeature: TFeature = Feature.define({
  name: 'settings',
  routes: [
    {
      path: '/settings',
      element: <SettingsPage />,
      access: { resource: 'settings', action: 'edit' },
    },
  ],
});
```

- An app with an `access` route fails at mount, naming the route, when sign-in is off or no permission provider is bound: nothing could check it, and the route would be open. A route with `auth: { use: true }` fails the same way when sign-in is off.
- A user who is not allowed is sent to the default access-denied page, as for a denied resource. The `show` and `edit` pages of a resource are mounted only after their own access check, so a denied user sends no `getOne`.
- `access` works the same in the `routes` prop of `ArdorApplication`, and with a route that gives `Component` instead of `element`.
- Hiding a page is not protection: the backend must check every request.

## Public pages and pages outside the layout

Two more fields sit next to `access` on a route:

| Field | Effect |
| --- | --- |
| None | Inside the layout. Signed in only when the application sets `requireAuth`. |
| `auth: { use: true }` | Renders only for a signed-in user, with no permission check. A signed-out user goes to sign-in. With sign-in off, the app fails at mount and names the route, as for `access`. |
| `auth: { use: false }` | Marks the route public. With `access` as well, `Feature.mount()` throws. |
| `layout: { use: false }` | Renders in `<CustomRoutes noLayout>`; under `requireAuth` it waits for sign-in. |

```tsx
import React from 'react';
import { Feature, type TFeature } from '@venizia/ardor';

const AcceptInvitePage: React.FC = () => {
  return <h1>Accept the invite</h1>;
};

const ProfilePage: React.FC = () => {
  return <h1>My profile</h1>;
};

export const AccountFeature: TFeature = Feature.define({
  name: 'account',
  routes: [
    {
      path: '/accept-invite',
      element: <AcceptInvitePage />,
      layout: { use: false },
      auth: { use: false },
    },
    { path: '/profile', element: <ProfilePage />, auth: { use: true } },
  ],
});
```

- **A public page under `requireAuth`** needs both `layout: { use: false }` and `auth: { use: false }`. react-admin renders a route outside the layout before it checks sign-in, so ARDOR wraps such a route in `Authenticated` itself under `requireAuth`; `auth: { use: false }` lifts that. A route inside the layout waits for the sign-in check, so `auth: { use: false }` alone does not open it.
- **Outside the layout is still guarded** when the route has `access` or `auth: { use: true }`, and under `requireAuth` when it does not say `auth: { use: false }`: a signed-out user goes to the sign-in page, as react-admin's `Authenticated` does.
- **`requireAuth` needs sign-in.** With sign-in off, mounting throws, and the error names no route.
- **The fields work the same** in the `routes` prop of `ArdorApplication` and in the `routes` of a feature.

## Mixing public and signed-in pages

Whether a custom route asks for sign-in depends on its options. `requireAuth` is the prop of `ArdorApplication`.

| Route | Sign-in on | Sign-in on, with `requireAuth` |
|---|---|---|
| No option, inside the layout | Open | Signed-in users only (react-admin guards the layout) |
| `access` | Signed-in users that `canAccess` allows | Same |
| `auth: { use: true }` | Signed-in users only | Same |
| `auth: { use: false }`, inside the layout | Open | Signed-in users only (react-admin guards the layout) |
| No option, with `layout: { use: false }` | Open | Signed-in users only |
| `auth: { use: false }`, with `layout: { use: false }` | Open | Open |

A public page under `requireAuth` needs both `layout: { use: false }` and `auth: { use: false }`. Without `requireAuth`, a public page can stay inside the layout.

## Mount order and conflict checks

`ArdorApplication` calls `Feature.mount({ features, resources, routes })` to assemble the UI tree:

1. The application's own `resources` and `routes` passed to `<ArdorApplication>` are mounted first.
2. Each feature's `resources` and `routes` are mounted next, in the order listed in `features()`.

ARDOR enforces isolation during startup and mount:

- **Duplicate feature name (`start`):** If two features share a name, `start()` throws:
  `[features] Two features are named '${feature.name}' | A feature name is unique within an application`
- **Duplicate resource name (`mount`):** If a resource name is mounted more than once, `Feature.mount()` throws:
  `[features] Resource '${resource.name}' is mounted by both '${owner}' and '${entry.owner}' | A resource name is unique within an application`
- **Duplicate route path (`mount`):** Two routes with one path, or a route whose path is `/<resource name>`, throw and name both owners. Paths compare without leading and trailing slashes and in lower case unless the route sets `caseSensitive`, so `orders`, `/orders` and `/Orders/` are one path:
  `[features] Route '/orders' is mounted by both 'commerce' (resource 'orders') and 'shadow' | A route path is unique within an application and is not the path of a resource`
- **Route with no key (`mount`):** The React key of a route is its `id`, else its `path`. A route with neither throws `[features] A route of '<owner>' has neither an id nor a path`.
- **Public route with access (`mount`):** A route with `access` and `auth: { use: false }` throws and names its `path`, or its `id` when it has no path.

## Mount a filtered list

`ArdorApplication` mounts every bound feature unless you pass `features`. A shell that serves an industry, a plan or a role filters `Feature.read` with its own rule and passes the result:

```tsx
import React from 'react';
import { type Store } from '@reduxjs/toolkit';
import {
  ArdorApplication,
  type BaseArdorApplication,
  Feature,
  type TFeature,
} from '@venizia/ardor';

interface IIndustryExtension {
  industries?: Array<string>;
}

export const IndustryShell: React.FC<{
  application: BaseArdorApplication;
  reduxStore: Store;
  industry: string;
}> = ({ application, reduxStore, industry }) => {
  const features = React.useMemo(() => {
    return Feature.read<TFeature<IIndustryExtension>>({ container: application }).filter(
      (feature) => {
        return feature.industries?.includes(industry) ?? false;
      },
    );
  }, [application, industry]);

  // A new industry is a new application: the key remounts it.
  return (
    <ArdorApplication
      key={industry}
      container={application}
      reduxStore={reduxStore}
      suspense={<div>Loading...</div>}
      features={features}
    />
  );
};
```

- **The rule is yours.** ARDOR reads no context and has no predicate. `industries` is the shell's own extension, declared with `Feature.define<IIndustryExtension>`; ARDOR carries it and never reads it.
- **The list is read as given.** Pass the same array until the rule's input changes. ARDOR does not re-read it for a new workspace: remount the application with a `key` when the industry, plan or merchant changes. That remount is the app's job.
- **Left out is not unbound.** A feature missing from `features` mounts no resource and no route, but the container still holds its configurations, and the i18n provider still holds its messages. A key two features define is still checked and reported (see [Feature-contributed messages](./i18n#feature-contributed-messages)).

## Message loading and suspense

Feature messages are merged per locale, with no prefix added, and a lazy loader shows the `suspense` fallback until it resolves. The merge rules, the duplicate-key error, the retry of a failed loader and the override by the application's `i18nSources` are in [Feature-contributed messages](./i18n#feature-contributed-messages).

## Menu entries

`useMenuEntries()` returns the `menu` entries of the mounted features; which entries it lists and where it can be called are in [useMenuEntries](./hooks#usemenuentries).

- **Link with `Link`, not `<a href>`**: a plain anchor reloads the page. `label` is a translation key, so read it with `useUntypedTranslate`.
- **The results share react-admin's cache** under `['auth', 'canAccess', { resource, action }]`, so a sign-in of another user or `useRefreshToken` renews them.
- **Hiding a link is not protection.** Give the route the same `access`, and let the backend check every request.

## Reading features with useFeatures

The `useFeatures()` hook returns the features `ArdorApplication` mounts; its rules are in [useFeatures](./hooks#usefeatures).

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export const RoleEditorPermissions: React.FC = () => {
  const features = Ardor.useFeatures();

  return (
    <ul>
      {features.map((feature) => {
        return (
          <li key={feature.name}>
            {feature.name}: {(feature.permissions ?? []).join(', ')}
          </li>
        );
      })}
    </ul>
  );
};
```

## Related

- [Application](./application): Application lifecycle, container setup, and `preConfigure()` binding order
- [Binding keys](./binding-keys): Container keys in `CoreBindings`, including `CoreBindings.FEATURES`
- [Permission](./permission): Permission vocabulary declared on features
- [Internationalization](./i18n): Layering application dictionaries over feature messages
