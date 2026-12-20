---
title: Admin hooks
description: Hooks for translation, error notifications, session, features, menu entries, document title, and page language.
---

# Admin hooks

Call these hooks through `Ardor.useX`. `ErrorText.resolve` is imported from `@venizia/ardor`.

## Translate

Needs: ra-core i18n context (missing provider or key falls back to `options._` or the key, interpolating `%{token}`).

- `useTranslate()`: typed `(key: TUseTranslateKeys, options?: TUseTranslateOptions) => string` for static keys. Extend via `IUseTranslateKeysOverrides` (see [Module augmentation](../../best-practices/module-augmentation)).
- `useUntypedTranslate()`: accepts any `string` key for runtime keys (error codes, data labels).

```tsx
import { Ardor } from '@venizia/ardor';

export const ErrorLine = (props: { code: string }) => {
  const translate = Ardor.useUntypedTranslate();
  return <p>{translate(`errors.${props.code}`, { _: 'Something went wrong' })}</p>;
};
```

## Notify an error: `useNotifyError`

Needs: ra-core notification context. Returns `(error: ApplicationError, options?: NotificationOptions & { type?: NotificationType }) => void` (`type` defaults to `'error'`; `options.messageArgs` overrides `error.normalized?.args`).

```tsx
import { Ardor } from '@venizia/ardor';
import { ApplicationError } from '@venizia/ignis-inversion';
import { useDelete } from 'ra-core';

export const DeleteProduct = (props: { id: number }) => {
  const notifyError = Ardor.useNotifyError();
  const [deleteOne] = useDelete();
  return (
    <button
      onClick={() =>
        deleteOne('products', { id: props.id }, {
          onError: (error: unknown) => {
            if (ApplicationError.isApplicationError(error)) notifyError(error);
          },
        })
      }
    >
      Delete
    </button>
  );
};
```

Uses `error.normalized?.code` as the catalog key (always lowercase) and `error.normalized?.args`. A hidden 5xx is status `>= 500` other than `core.fetch.schema_mismatch`:

| Error | Shown |
| --- | --- |
| Code present, status `< 500` or `core.fetch.schema_mismatch` | The code's catalog sentence. With no sentence in the catalog, react-admin shows the code itself |
| Hidden 5xx with complete sentence for code | That sentence |
| Any other hidden 5xx | `ra.notification.http_error` (no args) |
| No code, status `>= 500`, or non-`AbortError` `Error` | `ra.notification.http_error` |
| No code, anything else (`AbortError` `< 500`, string, plain object) | Nothing |

- A sentence is complete when every `%{token}` fills, a plural matches, no argument is an object, `null`, or an array, and no argument is named `_`.
- The server's own text is never shown.
- Write 5xx messages without parameters. Production servers send no arguments for a 5xx.
- `core.system_error` matches every unexpected server error without its own code.
- Give your error codes a dedicated namespace so they never collide with `ra.*` keys.
- Create the i18n provider once outside render so the callback stays stable.

### `ErrorText.resolve`

Runs the same decision table without React/ra-core. Pass `error`, `translate` (`useUntypedTranslate` or `i18nProvider.translate`, not typed `useTranslate`), and optional `messageArgs`. Returns `{ type: 'text', key, args }`, `{ type: 'generic', key: 'ra.notification.http_error' }`, or `{ type: 'none' }`. For a hidden 5xx, returns `text` only when `translate(code, { ...args, _: '' })` is non-empty, differs from `code`, and contains no `%{` or `||||`.

## Session

### `useRefreshToken`

Needs: ra-core auth context and `QueryClientProvider`. Returns `() => Promise<boolean>` (`true` if refreshed, `false` if unavailable/nothing to refresh; rejects if provider rejects). Invalidates `['auth', 'canAccess']` queries (not `getPermissions`).

### `useRoles`

Needs: `ApplicationContext` with a container (throws outside). Returns a stable `ReadonlySet<string>` from `DefaultAuthService.getRoles()`, updating across session changes and tabs. Empty without error when signed out or `DEFAULT_AUTH_SERVICE` is unbound. Token refreshes keep stored roles. **UI only**: enforce permissions on the backend (see [Permission provider](../permission)).

## Features and menus

### `useFeatures`

Needs: `ApplicationContext` with a container (throws without). Inside `ArdorApplication`, returns the mounted features (`features` prop or all bound); outside, reads `CoreBindings.FEATURES` (`[]` if unbound).

### `useMenuEntries`

Needs: `ArdorApplication` (auth context + `QueryClientProvider`, sharing `['auth', 'canAccess']`). Returns `Array<TFeatureMenuEntry>` (`IMenuEntry & { feature }`) in feature order. Entries with `access` appear once `canAccess` allows them (hidden while pending/failing); without `canAccess`, all entries appear. See [Menu entries](../features#menu-entries).

```tsx
import { Link } from 'react-router-dom';
import { Ardor } from '@venizia/ardor';

export const ShellNavigation = () => {
  const entries = Ardor.useMenuEntries();
  const translate = Ardor.useUntypedTranslate();

  return (
    <nav>
      {entries.map((entry) => (
        <Link key={`${entry.feature}:${entry.to}`} to={entry.to}>
          {translate(entry.label)}
        </Link>
      ))}
    </nav>
  );
};
```

## The page head

### `useDocumentTitle`

Needs: browser DOM. Sets `document.title` and restores the previous title on unmount (only if `document.title` still matches what this hook wrote).

| Option | Default | Meaning |
| --- | --- | --- |
| `title` | required | Segment or array of segments (falsy/empty values dropped) |
| `appTitle` | required | Final segment |
| `separator` | `' · '` | Segment separator |
| `enabled` | `true` | `false` skips writing |
| `fallback` | `false` | Layout base title; shows only when no non-fallback call is mounted (last fallback wins) |

Because child effects run before parent effects, set `fallback: true` on layout calls so screen titles win on first mount.

```tsx
import React from 'react';

import { Ardor } from '@venizia/ardor';

export const AppLayout = (props: { appName: string; children: React.ReactNode }) => {
  Ardor.useDocumentTitle({ title: undefined, appTitle: props.appName, fallback: true });
  return props.children;
};

export const OrderPage = (props: { orderNumber?: string }) => {
  Ardor.useDocumentTitle({
    title: [props.orderNumber && `Order #${props.orderNumber}`, 'Orders'],
    appTitle: 'Back Office',
  });
  return null;
};
```

### `useHtmlLang`

No options; returns `void`. Keeps `<html lang>` synced with ra-core's `useLocaleState`. Needs browser DOM.

### `useRequestHeaderLocale`

Returns `void`. Sends the active locale on every REST data provider request. Needs `useLocaleState` and `ApplicationContext` with `CoreBindings.DEFAULT_REST_DATA_PROVIDER`. Option: `key` (default `'x-locale'`, `HTTP.Headers.LOCALE`; empty falls back to default).
