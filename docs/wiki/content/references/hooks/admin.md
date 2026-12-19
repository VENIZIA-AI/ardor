---
title: Admin hooks
description: Hooks for translation, error notifications, the session, mounted features, menu entries, the document title and the page language.
---

# Admin hooks

These hooks work with ra-core and the ARDOR application: the i18n provider, the session, the features and the page head. Call them as `Ardor.useX`.

```tsx
import { Ardor } from '@venizia/ardor';

export function SaveButton() {
  const translate = Ardor.useTranslate();

  return <button type="submit">{translate('ra.action.save')}</button>;
}
```

## Translate

`useTranslate()` returns `TUseTranslateFn`, `(key: TUseTranslateKeys, options?: TUseTranslateOptions) => string`. The key is checked at compile time, and you extend the key type by augmenting `IUseTranslateKeysOverrides` (see [Module augmentation](../../best-practices/module-augmentation)).

`useUntypedTranslate()` returns ra-core's `TranslateFunction`, which takes any `string` key. Use it for a key that exists only at run time, such as a server error code or a data label; a key written in code belongs to `useTranslate`. Both read the same i18n provider.

```tsx
import { Ardor } from '@venizia/ardor';

export function ErrorLine(props: { code: string }) {
  const translate = Ardor.useUntypedTranslate();

  return <p>{translate(`errors.${props.code}`, { _: 'Something went wrong' })}</p>;
}
```

With no i18n provider mounted, ra-core's default provider answers instead of throwing: it returns the `_` text of the options when given, else the key, and fills `%{token}` placeholders from the options. A key the catalogs do not hold comes back the same way.

## Notify an error: `useNotifyError`

`useNotifyError()` returns a callback `(error: ApplicationError, options?: NotificationOptions & { type?: NotificationType }) => void`. It needs the ra-core notification context.

```tsx
import { Ardor } from '@venizia/ardor';
import { ApplicationError } from '@venizia/ignis-inversion';

export function DeleteAction(props: { onDelete: () => Promise<void> }) {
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
}
```

The text shown comes from `error.normalized?.code` (the translation key) and `error.normalized?.args` (`messageArgs`). `options.messageArgs` replace the error's arguments.

| The error | What shows |
| --- | --- |
| Status below 500, or `core.fetch.schema_mismatch` | the sentence for its code |
| 5xx whose code has a complete sentence in the catalog | that sentence |
| Any other 5xx, and an `Error` that an untyped `catch` handed over (an `abort(new Error())` reason too) | `ra.notification.http_error`, with no arguments |
| An `AbortError` below 500, or a text or object with only a message | nothing |

A sentence is complete when every `%{token}` is filled, a plural form is picked, no argument is an object or `null`, and the server sent no argument named `_`. The server's own text is never shown. To show a text of your own for a failure that shows nothing, call react-admin's `notify`.

Write the sentences for a 5xx without parameters: an IGNIS server outside development sends no arguments for a 5xx. `core.system_error` is the code of every server error without one of its own, so a sentence for it shows for every unexpected failure. Codes are lower case (`server.pluralWords` becomes `server.pluralwords`): write the keys in lower case, and give your codes a namespace of their own, because a code that is also a key of another message (such as `ra.action.delete`) shows that message. A custom i18n provider that ignores `_` and decorates a missing key shows that decorated text.

The callback changes with the i18n provider object: build the provider once, outside the render, or an effect that depends on the callback runs on every render.

react-admin's own notifications keep the generic message for a 5xx, because `DefaultRestDataProvider` rejects it with that key as its `message`. To show your sentence there, call the hook in the mutation's `onError`:

```tsx
import { Ardor } from '@venizia/ardor';
import { ApplicationError } from '@venizia/ignis-inversion';
import { useDelete } from 'ra-core';

export function DeleteProduct(props: { id: number }) {
  const notifyError = Ardor.useNotifyError();
  const [deleteOne] = useDelete();

  const handleClick = () => {
    void deleteOne(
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
}
```

### `ErrorText.resolve`

`ErrorText.resolve` makes the choice in the table above, with no React and no ra-core import. Call it when you build your own error text and want the same decision as the notification.

```tsx
import { ErrorText, useUntypedTranslate } from '@venizia/ardor';
import type { ApplicationError } from '@venizia/ignis-inversion';

export function useErrorLabel() {
  const translate = useUntypedTranslate();

  return (error: ApplicationError): string | undefined => {
    const text = ErrorText.resolve({ error, translate });

    return text.type === 'none'
      ? undefined
      : translate(text.key, text.type === 'text' ? text.args : undefined);
  };
}
```

| Option | Default | Meaning |
| --- | --- | --- |
| `error` | required | The `ApplicationError`. |
| `translate` | required | A `(key: string, options?: Record<string, unknown>) => string` function. |
| `messageArgs` | the error's own arguments | Replaces them for the text. |

Pass `useUntypedTranslate`, ra-core's `useTranslate` or `i18nProvider.translate` as `translate`. ARDOR's typed `useTranslate` does not fit: its key type is narrower.

It returns `{ type: 'text', key, args }` (the key is the lower case code), `{ type: 'generic', key: 'ra.notification.http_error' }` or `{ type: 'none' }`. For a hidden 5xx the result is `text` only when `translate(code, { ...args, _: '' })` is not empty, is not the code itself, and holds no `%{` and no `||||`. A hidden 5xx with an object, `null` or array argument, or an argument named `_` in the error's own arguments, is `generic` without translating.

## Session

### `useRefreshToken`

Returns `() => Promise<boolean>`: `true` when the token was refreshed, `false` when there is no auth provider or nothing to refresh. It rejects when the auth provider's `refreshToken` rejects. It needs the ra-core auth provider context and a TanStack `QueryClientProvider`. After a refresh it invalidates the cached `canAccess` answers (queries under `['auth', 'canAccess']`), not `getPermissions`.

```tsx
import { Ardor } from '@venizia/ardor';

export function RefreshTokenButton() {
  const refreshToken = Ardor.useRefreshToken();

  return <button onClick={() => void refreshToken()}>Refresh token</button>;
}
```

### `useRoles`

Returns `ReadonlySet<string>`, the role names `DefaultAuthService.getRoles()` holds. It is the same set while the roles stay the same, so it is safe in a dependency array. It re-renders when the session changes, in this tab or another, and is empty when nobody is signed in or no `CoreBindings.DEFAULT_AUTH_SERVICE` is bound. Roles are read at sign-in: a token refresh keeps them. It throws outside `ApplicationContext`.

```tsx
import { Ardor } from '@venizia/ardor';

export function AdminBadge() {
  const roles = Ardor.useRoles();

  return roles.has('admin') ? <span>Administrator</span> : null;
}
```

Roles only show or hide interface. The backend must check every request: see [Permission provider](../permission).

## Features and menus

### `useFeatures`

Returns `Array<TItem>` (`TItem extends TFeature`, `TFeature` by default). Inside `ArdorApplication` it is the mounted features: the `features` prop when the shell passed one, else every bound feature. Outside it, the hook reads `CoreBindings.FEATURES` from the container of `ApplicationContext` (`[]` when unbound) and throws without a container.

```tsx
import { Ardor } from '@venizia/ardor';

export function FeatureNavigation() {
  const features = Ardor.useFeatures();

  return <nav>{features.map((feature) => <span key={feature.name}>{feature.name}</span>)}</nav>;
}
```

### `useMenuEntries`

Returns `Array<TFeatureMenuEntry>`: each `IMenuEntry` of a mounted feature plus `feature`, its name, in feature order. Call it inside `ArdorApplication`. An entry with `access` is listed once `canAccess` allows it; while the check runs, or when it fails, it is left out. With no `canAccess` (no sign-in or no permission provider) every entry is listed. See [Menu entries](../features#menu-entries).

```tsx
import { Link } from 'react-router-dom';
import { Ardor } from '@venizia/ardor';

export function ShellNavigation() {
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
}
```

## The page head

### `useDocumentTitle`

Sets `document.title` and restores the previous one when the component unmounts.

```tsx
import { Ardor } from '@venizia/ardor';

export function OrderPage(props: { orderNumber?: string }) {
  Ardor.useDocumentTitle({
    title: [props.orderNumber && `Order #${props.orderNumber}`, 'Orders'],
    appTitle: 'Back Office',
  });

  return null;
}
```

| Option | Default | Meaning |
| --- | --- | --- |
| `title` | required | A segment or a list of segments in order; `false`, `null`, `undefined` and empty segments are dropped. |
| `appTitle` | required | The last segment of the tab title. |
| `separator` | `' · '` | Joins the segments. |
| `enabled` | `true` | When `false` the call writes no title. |
| `fallback` | `false` | A base title for a layout: it shows only while no other call is mounted. |

Child effects run before parent effects, so when a layout and a screen both call the hook, the layout's title wins on the first mount. Give the layout `fallback: true`: the screen's title wins, the fallback shows again when the screen unmounts, and of two fallbacks the one mounted last shows.

```tsx
import { Ardor } from '@venizia/ardor';

export function AppLayout(props: { appName: string; children: React.ReactNode }) {
  Ardor.useDocumentTitle({ title: undefined, appTitle: props.appName, fallback: true });

  return props.children;
}
```

On cleanup the title is restored only if `document.title` still equals what this hook set: an update from a later writer stays. A base title that never changes can be the `<title>` of `index.html`.

### `useHtmlLang`

Keeps `<html lang>` equal to the active locale. It takes no options, returns `void`, needs ra-core's `useLocaleState` in the tree and a browser DOM.

```tsx
import { Ardor } from '@venizia/ardor';

export function HtmlLangSync() {
  Ardor.useHtmlLang();

  return null;
}
```

### `useRequestHeaderLocale`

Sends the active locale with every request of the REST data provider. It returns `void` and needs `CoreBindings.DEFAULT_REST_DATA_PROVIDER` bound in the container.

| Option | Default | Meaning |
| --- | --- | --- |
| `key` | `'x-locale'` (`HTTP.Headers.LOCALE`) | The header the locale is sent in. |

```tsx
import { Ardor } from '@venizia/ardor';

export function LocaleHeaderSync() {
  Ardor.useRequestHeaderLocale({ key: 'accept-language' });

  return null;
}
```
