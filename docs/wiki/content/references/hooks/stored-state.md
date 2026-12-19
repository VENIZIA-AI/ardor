---
title: useStoredState
description: Keep a value in localStorage or sessionStorage, in step across hooks and tabs, with a delayed write and a key that is not known yet.
---

# `useStoredState`

Keeps a value in `localStorage` or `sessionStorage`, synchronized across hooks and tabs. It returns `{ value, setValue, remove }`: `setValue` takes a value or an updater, and `remove()` returns `value` to `defaultValue`.

| Option | Default | Meaning |
| --- | --- | --- |
| `key` | required | A `string`, used verbatim, or `null` (see [A key that is not known yet](#a-key-that-is-not-known-yet)). |
| `defaultValue` | required | The value while the key holds nothing. Pass a stable one. |
| `storage` | `'local'` | The storage: `'local'` or `'session'`. |
| `codec` | JSON | An `IStorageCodec`; pass a stable one. |
| `writeDelay` | none (writes at once) | An `IDuration`: storage is written once, that long after the last `setValue`. `0` or less writes at once. |

Name a key `@app/prefs/<name>` to keep it after a sign-out, and `@app/store/<name>` for the user's data, which sign-out removes. For a key whose data is a bare string, use [`StorageCodec.text()`](../browser-helpers#a-bare-string-as-the-stored-text) as the `codec`.

```tsx
import { Ardor } from '@venizia/ardor';

export const ThemeToggle = () => {
  const { value, setValue } = Ardor.useStoredState({
    key: '@app/prefs/theme',
    defaultValue: 'light',
  });

  return (
    <button
      onClick={() => {
        return setValue(value === 'light' ? 'dark' : 'light');
      }}
    >
      {value}
    </button>
  );
};
```

A value that changes many times a second, such as the width of a panel while the user drags its edge, writes the storage once with `writeDelay`:

```tsx
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { Ardor } from '@venizia/ardor';

export const SidebarWidth = () => {
  const { value, setValue } = Ardor.useStoredState({
    key: '@app/prefs/sidebar-width',
    defaultValue: 240,
    writeDelay: { value: 200, unit: DurationUnits.MILLISECOND },
  });

  return (
    <input
      type="range"
      min={160}
      max={480}
      value={value}
      onChange={(event) => {
        return setValue(event.target.valueAsNumber);
      }}
    />
  );
};
```

How the value behaves:

- An updater passed to `setValue` runs against the value at the moment you call it, so several updaters in one tick compose like a functional `setState`.
- Hooks on the same key stay in sync in one tab. A write through [`BrowserStorage`](../browser-helpers#browser-storage) reaches them, and a change in another tab arrives through the `storage` event.
- Where storage is missing or throws, `value` is `defaultValue`. On a server the first render is `defaultValue`.
- A `setValue` or `remove` that the storage refuses (private mode, a full quota) is kept in the hook until the storage next changes: the UI updates, but nothing is stored and other hooks do not see it. An updater builds on that kept value, not on a raw `localStorage.setItem` that fired no event.

With `writeDelay`:

- The value waits in the hook, so an updater builds on it; other hooks and tabs see it after the write.
- `remove()` cancels the pending write, and so does any change of the storage from outside (a `BrowserStorage` write, or a `storage` event): the later write wins.
- An unmount, a new `key` or `storage`, a `pagehide` event, or the page becoming hidden writes the pending value at once, to the key it was set for: a tab closed inside the delay loses nothing.
- Two hooks on one key in a tab each keep their own timer, and the first write to land cancels the other: give a key one writer.

## A key that is not known yet

A hook call cannot be conditional, so pass `key: null` until the key is known (a user id, a flag). With `null` the hook reads, writes and subscribes to nothing: `value` starts from `defaultValue`, `setValue` keeps the value in memory only, as `useState` does, and `remove()` returns to `defaultValue`. When the key becomes a string the hook reads that key and drops the value held in memory. When it goes back to `null`, the stored value is left alone, `value` is `defaultValue`, and a delayed write still pending is written to the old key.

## Sign out without a flash

`remove()` and `setValue` notify every hook mounted on the key in this tab, so a screen still mounted re-renders with `defaultValue` while you sign out. The browser notifies the other tabs on its own, and no option stops that. There is no `silent` option, because it would leave the hooks of this tab out of sync with the storage. Instead:

- Remove the stored session keys after the protected tree has unmounted: navigate to the login page first, or unmount the tree, then remove the keys.
- Gate every effect that writes to storage on the signed-in state. An effect still mounted when the keys are removed can write its defaults back, and the next sign-in starts from them.
- Or let a screen treat a missing value as "signing out" and render nothing.
