---
title: Admin hooks
description: Hooks for translation, error notifications, the session, mounted features, menu entries, the document title and the page language.
---

# Admin hooks

These hooks work with ra-core and the ARDOR application: the i18n provider, the session, the features and the page head. Call the hooks as `Ardor.useX`; `ErrorText.resolve` is imported from `@venizia/ardor`.

```tsx
import { Ardor } from '@venizia/ardor';

export const SaveButton = () => {
  const translate = Ardor.useTranslate();

  return <button type="submit">{translate('ra.action.save')}</button>;
};
```

## Translate

Needs: the ra-core i18n context. Without one, ra-core's default provider is used.

`useTranslate()` returns `TUseTranslateFn`, `(key: TUseTranslateKeys, options?: TUseTranslateOptions) => string`. The key is checked at compile time, and you extend the key type by augmenting `IUseTranslateKeysOverrides` (see [Module augmentation](../../best-practices/module-augmentation)).

`useUntypedTranslate()` returns ra-core's `TranslateFunction`, which takes any `string` key. Use it for keys known only at runtime, such as a server error code or a data label. Use `useTranslate` for a key written in code. Both read the same i18n provider.

```tsx
import { Ardor } from '@venizia/ardor';

export const ErrorLine = (props: { code: string }) => {
  const translate = Ardor.useUntypedTranslate();

  return <p>{translate(`errors.${props.code}`, { _: 'Something went wrong' })}</p>;
};
```

With no i18n provider mounted, ra-core's default provider does not throw. It returns `options._` when present, otherwise the key, and fills `%{token}` placeholders from `options`. A key missing from the catalogs behaves the same way.

## Notify an error: `useNotifyError`

Needs: the ra-core notification context.

`useNotifyError()` returns a callback `(error: ApplicationError, options?: NotificationOptions & { type?: NotificationType }) => void`. `options` apply to every notification it shows, `type` defaults to `'error'`, and `options.messageArgs` replaces the arguments of the error.

```tsx
import { Ardor } from '@venizia/ardor';
import { ApplicationError } from '@venizia/ignis-inversion';

export const DeleteAction = (props: { onDelete: () => Promise<void> }) => {
  const notifyError = Ardor.useNotifyError();
  const logger = Ardor.useApplicationLogger();

  const handleClick = () => {
    props.onDelete().catch((error: unknown) => {
      if (ApplicationError.isApplicationError(error)) {
        notifyError(error);

        return;
      }

      logger.error('[DeleteAction] delete failed | error: %o', error);
    });
  };

  return <button onClick={handleClick}>Delete</button>;
};
```

The notification uses `error.normalized?.code` as the translation key and `error.normalized?.args` as the arguments. A hidden 5xx is a status of 500 or higher other than `core.fetch.schema_mismatch`.

| The error | What shows |
| --- | --- |
| Status below 500, or `core.fetch.schema_mismatch`, with a code | the sentence for its code, whatever the arguments |
| Hidden 5xx with a complete sentence for its code | that sentence |
| Any other hidden 5xx | `ra.notification.http_error`, with no arguments |
| No code, and a status of 500 or higher, or an `Error` that is not an `AbortError` | `ra.notification.http_error` |
| No code, anything else (an `AbortError` below 500, a string, an object with only a message) | nothing |

A sentence is complete when every `%{token}` is filled, a plural form matches, no argument is an object, `null` or an array, and the server sent no argument named `_`. The server's own text is never shown. To show your own text for a failure that shows nothing, call react-admin's `notify`.

Error codes are lowercase (`server.pluralWords` becomes `server.pluralwords`), so write your catalog keys in lowercase: a key with a capital never matches.

For the sentences of a 5xx:

- Write them without parameters: an IGNIS server outside development sends no arguments for a 5xx.
- `core.system_error` is the code of every server error without one of its own, so a sentence for it shows for every unexpected failure.
- Give your codes a namespace of their own: a code that is also a key of another message, such as `ra.action.delete`, shows that message.
- A custom i18n provider that ignores `_` and decorates a missing key shows the decorated text.

The callback changes whenever the i18n provider object changes. Create the provider once, outside render, or an effect that depends on the callback runs on every render.

react-admin's own notifications keep the generic message for a 5xx, because `DefaultRestDataProvider` rejects with `ra.notification.http_error` as the `message`. To show your own sentence there, call the hook in the mutation's `onError`:

```tsx
import { Ardor } from '@venizia/ardor';
import { ApplicationError } from '@venizia/ignis-inversion';
import { useDelete } from 'ra-core';

export const DeleteProduct = (props: { id: number }) => {
  const notifyError = Ardor.useNotifyError();
  const [deleteOne] = useDelete();

  const handleClick = async () => {
    await deleteOne(
      'products',
      { id: props.id },
      {
        onError: (error: unknown) => {
          if (ApplicationError.isApplicationError(error)) {
            notifyError(error);
          }
        },
      },
    );
  };

  return <button onClick={handleClick}>Delete</button>;
};
```

### `ErrorText.resolve`

`ErrorText.resolve` makes the choice in the table above, with no React and no ra-core import. Call it when you build your own error text and want the same decision as the notification.

```tsx
import { ErrorText, useUntypedTranslate } from '@venizia/ardor';
import type { ApplicationError } from '@venizia/ignis-inversion';

export const useErrorLabel = () => {
  const translate = useUntypedTranslate();

  return (error: ApplicationError): string | undefined => {
    const text = ErrorText.resolve({ error, translate });

    return text.type === 'none'
      ? undefined
      : translate(text.key, text.type === 'text' ? text.args : undefined);
  };
};
```

| Option | Default | Meaning |
| --- | --- | --- |
| `error` | required | The `ApplicationError`. |
| `translate` | required | A `(key: string, options?: Record<string, unknown>) => string` function. |
| `messageArgs` | the error's own arguments | Replaces them for the check and for the returned `args`, whenever the property is present. |

Pass `useUntypedTranslate`, ra-core's `useTranslate` or `i18nProvider.translate` as `translate`. ARDOR's typed `useTranslate` does not fit, because its key type is narrower.

It returns `{ type: 'text', key, args }` (the key is the error code), `{ type: 'generic', key: 'ra.notification.http_error' }` or `{ type: 'none' }`. For a hidden 5xx, it returns `text` only when `translate(code, { ...args, _: '' })` is not empty, differs from the code, and holds no `%{` and no `||||`. With an object, `null` or array argument, or an argument named `_` in the error's own arguments, a hidden 5xx is `generic` without translating.

## Session

### `useRefreshToken`

Needs: the ra-core auth provider context and a TanStack `QueryClientProvider`.

Returns `() => Promise<boolean>`: `true` when the token was refreshed, `false` when there is no auth provider or nothing to refresh. It rejects when the auth provider's `refreshToken` rejects. After a refresh it invalidates the cached `canAccess` results (queries under `['auth', 'canAccess']`), not `getPermissions`, which the default auth provider always resolves with `undefined`.

```tsx
import { Ardor } from '@venizia/ardor';

export const RefreshTokenButton = () => {
  const refreshToken = Ardor.useRefreshToken();

  return (
    <button
      onClick={async () => {
        await refreshToken();
      }}
    >
      Refresh token
    </button>
  );
};
```

### `useRoles`

Needs: `ApplicationContext` with a container. It throws outside it.

Returns `ReadonlySet<string>`, the role names `DefaultAuthService.getRoles()` holds. It keeps the same set while the roles stay the same, so it is safe in a dependency array.

- It re-renders when the session changes, in this tab or another.
- It is empty, without an error, when nobody is signed in or no `CoreBindings.DEFAULT_AUTH_SERVICE` is bound.
- Roles are read at sign-in: a token refresh keeps them.

```tsx
import { Ardor } from '@venizia/ardor';

export const AdminBadge = () => {
  const roles = Ardor.useRoles();

  return roles.has('admin') ? <span>Administrator</span> : null;
};
```

Roles only show or hide the interface. The backend must check every request: see [Permission provider](../permission).

## Features and menus

### `useFeatures`

Needs: `ApplicationContext` with a container.

Returns `Array<TItem>` (`TItem extends TFeature`, `TFeature` by default). Inside `ArdorApplication` it returns the mounted features: the `features` prop when the shell passed one, otherwise every bound feature. Outside it, the hook reads `CoreBindings.FEATURES` from the container of `ApplicationContext` (`[]` when unbound) and throws without a container.

```tsx
import { Ardor } from '@venizia/ardor';

export const FeatureNavigation = () => {
  const features = Ardor.useFeatures();

  return (
    <nav>
      {features.map((feature) => {
        return <span key={feature.name}>{feature.name}</span>;
      })}
    </nav>
  );
};
```

### `useMenuEntries`

Needs: `ArdorApplication`, which provides the ra-core auth provider context and a TanStack `QueryClientProvider`. The checks share the `['auth', 'canAccess']` cache.

Returns `Array<TFeatureMenuEntry>`: each `IMenuEntry` of a mounted feature plus `feature`, its name, in feature order.

- An entry with `access` is listed once `canAccess` allows it. While the check runs, or when it fails, the entry is left out.
- With no `canAccess` (no sign-in or no permission provider), every entry is listed.

See [Menu entries](../features#menu-entries).

```tsx
import { Link } from 'react-router-dom';
import { Ardor } from '@venizia/ardor';

export const ShellNavigation = () => {
  const entries = Ardor.useMenuEntries();
  const translate = Ardor.useUntypedTranslate();

  return (
    <nav>
      {entries.map((entry) => {
        return (
          <Link key={`${entry.feature}:${entry.to}`} to={entry.to}>
            {translate(entry.label)}
          </Link>
        );
      })}
    </nav>
  );
};
```

## The page head

### `useDocumentTitle`

Needs: a browser DOM.

Sets `document.title` and restores the previous one when the component unmounts.

```tsx
import { Ardor } from '@venizia/ardor';

export const OrderPage = (props: { orderNumber?: string }) => {
  Ardor.useDocumentTitle({
    title: [props.orderNumber && `Order #${props.orderNumber}`, 'Orders'],
    appTitle: 'Back Office',
  });

  return null;
};
```

| Option | Default | Meaning |
| --- | --- | --- |
| `title` | required | A segment or a list of segments in order; `false`, `null`, `undefined` and empty segments are dropped. |
| `appTitle` | required | The last segment of the tab title. |
| `separator` | `' · '` | Joins the segments. |
| `enabled` | `true` | When `false`, the call writes no title. |
| `fallback` | `false` | A base title for a layout: it shows only while no other call is mounted. |

Child effects run before parent effects, so when a layout and a screen both call the hook, the layout's title overrides the screen's on the first mount. Give the layout `fallback: true`: the screen's title takes precedence, and the fallback shows again when the screen unmounts. If two fallbacks are mounted, the last one mounted shows.

```tsx
import { Ardor } from '@venizia/ardor';

export const AppLayout = (props: { appName: string; children: React.ReactNode }) => {
  Ardor.useDocumentTitle({ title: undefined, appTitle: props.appName, fallback: true });

  return props.children;
};
```

On unmount, the hook restores the previous title only if `document.title` still equals what it set, so a later update from another writer stays. A base title that never changes can be the `<title>` of `index.html`.

### `useHtmlLang`

Keeps `<html lang>` equal to the active locale. It takes no options and returns `void`. Needs: ra-core's `useLocaleState` and a browser DOM.

```tsx
import { Ardor } from '@venizia/ardor';

export const HtmlLangSync = () => {
  Ardor.useHtmlLang();

  return null;
};
```

### `useRequestHeaderLocale`

Sends the active locale with every request of the REST data provider. It returns `void`. Needs: ra-core's `useLocaleState`, and `ApplicationContext` with `CoreBindings.DEFAULT_REST_DATA_PROVIDER` bound.

| Option | Default | Meaning |
| --- | --- | --- |
| `key` | `'x-locale'` (`HTTP.Headers.LOCALE`) | The header the locale is sent in. An empty `key` falls back to the default. |

```tsx
import { Ardor } from '@venizia/ardor';

export const LocaleHeaderSync = () => {
  Ardor.useRequestHeaderLocale({ key: 'accept-language' });

  return null;
};
```
