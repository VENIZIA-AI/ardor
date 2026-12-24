---
title: Browser storage and clipboard
description: BrowserStorage and BrowserClipboard read and write the browser from code outside React, and never throw for what the browser refuses.
---

# Browser storage and clipboard

Two classes in `@venizia/ardor` access browser APIs from code outside React, such as services. Their React equivalents are [`useStoredState`](./hooks#usestoredstate) and [`useCopyToClipboard`](./hooks#usecopytoclipboard).

## Browser storage

`BrowserStorage` wraps `localStorage` and `sessionStorage`. Missing areas (SSR), blocked accessors (private mode), quota errors, and invalid codec text never throw: calls return the fallback or `false`. Only a bad `prefix` throws (in `removeWhere` and `keys`). Nothing touches `window` at import.

```typescript
import { BrowserStorage, StorageAreas } from '@venizia/ardor';

BrowserStorage.set({ key: '@app/prefs/theme', value: { mode: 'dark' } });
export const theme = BrowserStorage.get({ key: '@app/prefs/theme', fallback: { mode: 'light' } });
BrowserStorage.remove({ key: '@app/prefs/theme', storage: StorageAreas.LOCAL });
```

| Method | Returns | Behavior |
|---|---|---|
| `get({ key, fallback, storage?, codec? })` | value or `fallback` | Returns `fallback` when missing, blocked, or `decode` throws |
| `set({ key, value, storage?, codec? })` | `boolean` | `false` on missing area, quota error, encode failure, or `@app/auth/` key |
| `remove({ key, storage? })` | `boolean` | `false` on missing area, `@app/auth/` key, or throw; `true` if key was absent |
| `keys({ storage?, prefix? })` | `Array<string>` | Matches `prefix` when given (`[]` if unavailable); includes `@app/auth/` keys; throws if `prefix` is passed and not a non-empty string |
| `removeWhere({ storage?, prefix })` | `number` | Removes keys starting with `prefix`; required non-empty string (throws otherwise); skips and does not count `@app/auth/` keys; counts keys removed concurrently by another tab |
| `subscribe({ key, storage?, listener })` | unsubscribe `() => void` | Calls `listener({ isExternal })`: `false` for local `BrowserStorage` writes, `true` for cross-tab changes/clears; `removeWhere` notifies every subscriber under `prefix`; throwing listeners are caught and logged at debug |

`storage` defaults to `StorageAreas.LOCAL` (`'local'`); use `StorageAreas.SESSION` (`'session'`) for `sessionStorage`. `codec` is `{ encode(value): string; decode(text): TValue }`, JSON by default. With a custom `codec`, `fallback` can have another type (such as `null`).

### A bare string as the stored text

A bare string (`dark`, not `"dark"`) is not valid JSON. Use `StorageCodec.text()` to store raw strings; pass `allowed` to restrict both the TypeScript type and runtime values. Values outside `allowed` return `fallback` on read or `false` on `set` (leaving storage unchanged).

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

Create the codec once outside a component (`useStoredState` requires a stable `codec`). `StorageCodec.text()` errors omit the value, so a token never lands in a log.

Storage prefixes:

- **`@app/prefs/<name>`** (`LocalStorageKeys.PREFIX_PREFS`): survives sign-out (avoid `@app/prefs/locale` and `@app/prefs/<id>/locale`, used by i18n).
- **`@app/store/<name>`** (`LocalStorageKeys.PREFIX_STORE`): cleared in both `localStorage` and `sessionStorage` on sign-out (scoped to `@app/store/<id>/` with an app `id`; override `DefaultAuthProvider.clearStoredData` to change).
- **`@app/auth/`** (`LocalStorageKeys.PREFIX_AUTH`): reserved for sessions; `BrowserStorage` refuses writes and removals.

> [!WARNING]
> Without an application `id`, the sign-out sweep removes `@app/store/`, which also deletes `@app/store/<id>/` data belonging to other apps on the same origin. Give every app on an origin an `id` ([Two applications on one origin](./binding-keys#two-applications-on-one-origin)).

## Browser clipboard

`BrowserClipboard` reads and writes clipboard text outside React without throwing or rejecting. Missing `navigator` (SSR), missing `navigator.clipboard` (insecure context, old WebView), denied permission, missing user gesture, or unfocused document all return `false` or `undefined`. Nothing touches `navigator` at import.

```typescript
import { BrowserClipboard } from '@venizia/ardor';

export const copyShareLink = async (): Promise<boolean> => {
  return BrowserClipboard.writeText({ text: 'https://example.com/share/42' });
};

export const readPastedText = async (): Promise<string | undefined> => {
  return BrowserClipboard.readText();
};
```

| Method | Returns | Meaning |
|---|---|---|
| `writeText({ text })` | `Promise<boolean>` | `true` when written, `false` on refusal |
| `readText()` | `Promise<string \| undefined>` | Clipboard text, or `undefined` on refusal (normal when permission/support is missing) |

There is no fallback to deprecated `document.execCommand('copy')`. On refusal, `BrowserClipboard` logs only the error name at debug level (never the copied text); [`useCopyToClipboard`](./hooks#usecopytoclipboard) wraps it and logs warnings.
