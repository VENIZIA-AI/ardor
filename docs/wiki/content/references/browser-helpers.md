---
title: Browser storage and clipboard
description: BrowserStorage and BrowserClipboard read and write the browser from code outside React, and never throw for what the browser refuses.
---

# Browser storage and clipboard

Two classes of `@venizia/ardor` reach browser APIs from code outside React, such as a service. The hooks of the same jobs are [`useStoredState`](./hooks#usestoredstate) and [`useCopyToClipboard`](./hooks#usecopytoclipboard).

## Browser storage

`BrowserStorage` reads and writes `localStorage` and `sessionStorage` outside React. A missing area (a server), a blocked accessor (private mode), a quota error or text the codec cannot read never throws: the call returns the fallback or `false`. Only a bad prefix throws, in `removeWhere` and in `keys`. Nothing touches `window` at import.

```typescript
import { BrowserStorage, StorageAreas } from '@venizia/ardor';

BrowserStorage.set({ key: '@app/prefs/theme', value: { mode: 'dark' } });

export const theme = BrowserStorage.get({ key: '@app/prefs/theme', fallback: { mode: 'light' } });

BrowserStorage.remove({ key: '@app/prefs/theme', storage: StorageAreas.LOCAL });
```

| Method | Returns |
|---|---|
| `get({ key, fallback, storage?, codec? })` | the stored value, else `fallback` |
| `set({ key, value, storage?, codec? })` | `boolean` |
| `remove({ key, storage? })` | `boolean` |
| `keys({ storage?, prefix? })` | `Array<string>` |
| `removeWhere({ storage?, prefix })` | `number` |
| `subscribe({ key, storage?, listener })` | a function that stops it |

- **`get`:** Returns `fallback` when the key is missing, the accessor throws, or `decode` throws.
- **`set`:** `false` when nothing was stored: no area, a quota error, a value the codec cannot encode, or a key under `@app/auth/`.
- **`remove`:** `false` when there is no area, the key is under `@app/auth/`, or the storage throws. It returns `true` for a key that was not stored.
- **`keys`:** The keys of the area, only those that start with `prefix` when it is given. `[]` where the area is missing or throws. A `prefix` that is given and is not a non-empty string throws; leave the option out to list every key. It lists the keys under `@app/auth/` too, because listing writes nothing.
- **`removeWhere`:** Removes every key that starts with `prefix` and returns how many it removed. `prefix` is required, and one that is not a non-empty string throws, so a call cannot clear a whole area, and a wrongly read name cannot pass for a sweep. A key under `@app/auth/` is never removed, as in `remove`, and is not counted. A key that another tab removed after the listing still counts, because removing a missing key does not throw.
- **`subscribe`:** `listener({ isExternal })` runs after a `set`, `remove` or `removeWhere` through `BrowserStorage` (`isExternal` is `false`) and after another tab changes the key or clears the area (`true`), so a listener can skip its own writes. `removeWhere` notifies every subscriber under `prefix`, even for keys that were not stored. A listener that throws is caught and logged at debug level, and a listener that takes no argument still works.

`storage` is `StorageAreas.LOCAL` (default, `local`) or `StorageAreas.SESSION` (`session`). `codec` is `{ encode(value): string; decode(text): TValue }`, JSON by default. With a `codec`, `fallback` may be of another type, such as `null` for "nothing is stored", and `get` returns either type.

### A bare string as the stored text

A key whose existing data is a bare string (`dark`, not `"dark"`) is not JSON, so the default codec cannot read it. `StorageCodec.text()` stores a string as it is. With `allowed`, the codec is typed by the list (`'light' | 'dark'` below), so a literal outside it is a compile error. A stored text outside the list gives the `fallback`. A value outside it, passed past the types, returns `false` from `set` and leaves the storage as it was.

```typescript
import { BrowserStorage, StorageCodec } from '@venizia/ardor';

const THEME = StorageCodec.text({ allowed: ['light', 'dark'] });

BrowserStorage.set({ key: '@app/prefs/theme', value: 'dark', codec: THEME });

export const theme = BrowserStorage.get({
  key: '@app/prefs/theme',
  fallback: 'light',
  codec: THEME,
});
```

Create the codec once, outside a component: `useStoredState` asks for a stable `codec`. If you call `encode` or `decode` yourself, the error for a refused value names no value, because a stored text can be a token; `BrowserStorage` catches it and returns `false` or the `fallback`.

Keys are used as you give them. Two prefixes are yours:

- **`@app/prefs/<name>`** (`LocalStorageKeys.PREFIX_PREFS`) is for what outlives a sign-out (a theme, a sidebar width). `@app/prefs/locale` and `@app/prefs/<id>/locale` hold the chosen language of the i18n provider, so do not use those keys.
- **`@app/store/<name>`** (`LocalStorageKeys.PREFIX_STORE`) is for the data of the signed-in user. Sign-out removes it in `localStorage` and `sessionStorage`, so the next user does not see it. With an application `id`, only the keys under `@app/store/<id>/` are removed. Override `DefaultAuthProvider.clearStoredData` to change that.

Without an application `id`, the prefix is `@app/store/`, which starts every `@app/store/<id>/`, so the sign-out of such an application also removes the stored data of the others on the same origin. Give every application on an origin an `id` (see [Two applications on one origin](./binding-keys#two-applications-on-one-origin)).

Never write under `@app/auth/` (`LocalStorageKeys.PREFIX_AUTH`): that prefix is the session, sign-out clears it, and `BrowserStorage` refuses it. The React side is [`useStoredState`](./hooks#usestoredstate).

## Browser clipboard

`BrowserClipboard` reads and writes the text on the clipboard of the browser from code outside React, such as a service or a toast action. Nothing throws or rejects: a refusal returns `false` or `undefined`. A refusal is any of these: no `navigator` (a server render), no `navigator.clipboard` (an insecure context, an old WebView), a denied permission, no user gesture, a document that is not focused. Nothing touches `navigator` at import.

```typescript
import { BrowserClipboard } from '@venizia/ardor';

export const copyShareLink = async (): Promise<boolean> => {
  const isCopied = await BrowserClipboard.writeText({ text: 'https://example.com/share/42' });

  return isCopied;
};

export const readPastedText = async (): Promise<string | undefined> => {
  const pasted = await BrowserClipboard.readText();

  return pasted;
};
```

| Method | Returns | Meaning |
|---|---|---|
| `writeText({ text })` | `Promise<boolean>` | `true` when the text is on the clipboard, `false` on any refusal. |
| `readText()` | `Promise<string \| undefined>` | The text, or `undefined` on any refusal. |

Reading needs a permission and a user gesture, and some browsers do not offer it, so `undefined` is a normal result.

There is no fallback to `document.execCommand('copy')`: it is deprecated and needs a DOM node, so a refusal returns `false` and the caller decides what to show. The helper logs nothing; [`useCopyToClipboard`](./hooks#usecopytoclipboard) calls it and keeps its warning.
