---
title: Admin hooks
description: Hooks for translation, error notifications, session, features, menu entries, document title, and page language.
---

# Admin hooks

Call these hooks through `Ardor.useX`. `ErrorText.resolve` is a top-level export from `@venizia/ardor`.

## Translate

Needs ra-core's i18n context. A missing provider or key falls back to `options._` or the key, interpolating `%{token}`.

- `useTranslate()`: typed `(key: TUseTranslateKeys, options?: TUseTranslateOptions) => string` for static keys. Extend keys with `IUseTranslateKeysOverrides` (see [Module augmentation](../../best-practices/module-augmentation)).
- `useUntypedTranslate()`: accepts any `string` key for runtime keys (error codes, data labels).

```tsx
import { Ardor } from '@venizia/ardor';

export const ErrorLine = (props: { code: string }) => {
  const translate = Ardor.useUntypedTranslate();

  return <p>{translate(`errors.${props.code}`, { _: 'Something went wrong' })}</p>;
};
```

## Notify an error: `useNotifyError`

Needs ra-core's notification context. Returns `(error: ApplicationError, options?: NotificationOptions & { type?: NotificationType }) => void` (`type` defaults to `'error'`). Passing `options.messageArgs` replaces `error.normalized?.args`, even when `undefined`.

```tsx
import { Ardor } from '@venizia/ardor';
import { ApplicationError } from '@venizia/ignis-inversion';
import { useDelete } from 'ra-core';

export const DeleteProduct = (props: { id: number }) => {
  const notifyError = Ardor.useNotifyError();
  const [deleteOne] = useDelete();
  const onError = (error: unknown) => {
    if (ApplicationError.isApplicationError(error)) {
      notifyError(error);
    }
  };

  return (
    <button
      onClick={() => {
        return deleteOne('products', { id: props.id }, { onError });
      }}
    >
      Delete
    </button>
  );
};
```

`error.normalized?.code` is the catalog key. A hidden 5xx is any status `>= 500` except `core.fetch.schema_mismatch`:

| Error | Shown |
| --- | --- |
| Code present, status `< 500` or `core.fetch.schema_mismatch` | Catalog sentence (or raw code if missing) |
| Hidden 5xx with complete sentence | That sentence |
| Any other hidden 5xx | `ra.notification.http_error` (no args) |
| No code, status `>= 500`, or non-`AbortError` `Error` | `ra.notification.http_error` |
| No code, anything else (`AbortError` `< 500`, primitive, plain object) | Nothing |

- Hidden 5xx sentence is complete only when every `%{token}` fills, a plural matches, no arg is an object/`null`/array, and the server sent no `_` arg.
- Server message text is never shown. Write 5xx messages without parameters; production servers send none.
- Namespace error codes so they never collide with `ra.*`. Create the i18n provider outside render to keep the callback stable.

### `ErrorText.resolve`

Runs the same logic without React. Pass `{ error, translate, messageArgs? }` with `useUntypedTranslate` or `i18nProvider.translate` (not typed `useTranslate`). Returns `{ type: 'text', key, args }`, `{ type: 'generic', key: 'ra.notification.http_error' }`, or `{ type: 'none' }`. Hidden 5xx returns `text` only if `translate(code, { ...args, _: '' })` is non-empty, differs from `code`, has no `%{` or `||||`, and `args` pass the check above.

## Session

### `useRefreshToken`

Needs auth context and `QueryClientProvider`. Returns `() => Promise<boolean>` (`true` refreshed, `false` unavailable/nothing to refresh; rejects if `refreshToken` rejects). Invalidates `['auth', 'canAccess']`, not `getPermissions`.

### `useRoles`

Needs `ApplicationContext` (throws without). Returns a stable `ReadonlySet<string>` from `DefaultAuthService.getRoles()`, updating across session changes and tabs (empty when signed out or `DEFAULT_AUTH_SERVICE` unbound; refreshes keep roles). **UI only:** enforce permissions on the backend (see [Permission provider](../permission)).

## Features and menus

### `useFeatures`

Needs `ApplicationContext` (throws without). Inside `ArdorApplication`, returns mounted features (`features` prop or all bound); outside, reads `CoreBindings.FEATURES` (`[]` if unbound).

### `useMenuEntries`

Needs `ArdorApplication` (shares `['auth', 'canAccess']`). Returns `Array<TFeatureMenuEntry>` (`IMenuEntry & { feature }`) in feature order. Entries with `access` appear once `canAccess` allows them (hidden while pending/failing); without `canAccess`, all appear. See [Menu entries](../features#menu-entries).

## The page head

### `useDocumentTitle`

Needs DOM. Sets `document.title` and restores it on unmount only if unchanged since this hook wrote it.

| Option | Default | Meaning |
| --- | --- | --- |
| `title` | required | Segment or array (falsy/empty dropped) |
| `appTitle` | required | Final segment |
| `separator` | `' · '` | Segment separator |
| `enabled` | `true` | `false` skips writing |
| `fallback` | `false` | Layout base title; shows when no non-fallback mounts (last wins) |

Child effects run before parent effects, so pass `fallback: true` in layouts so screen titles win on first mount.

```tsx
import type React from 'react';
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

No options; returns `void`. Syncs `<html lang>` with `useLocaleState`. Needs DOM.

### `useRequestHeaderLocale`

Returns `void`. Sends the locale on REST data provider requests. Needs `useLocaleState` and `ApplicationContext` with `CoreBindings.DEFAULT_REST_DATA_PROVIDER`. Option: `key` (default `'x-locale'`, `HTTP.Headers.LOCALE`; empty falls back to default).
