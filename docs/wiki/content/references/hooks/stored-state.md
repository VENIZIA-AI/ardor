---
title: useStoredState
description: Keep a value in localStorage or sessionStorage, in step across hooks and tabs, with a delayed write and a key that is not known yet.
---

# `useStoredState`

Keeps a value in `localStorage` or `sessionStorage`, synced across hooks and tabs. Returns `{ value, setValue, remove }`: `setValue` accepts a value or an updater, and `remove()` resets `value` to `defaultValue`.

| Option | Default | Meaning |
| --- | --- | --- |
| `key` | required | Verbatim storage key, or `null` (see [A key that is not known yet](#a-key-that-is-not-known-yet)) |
| `defaultValue` | required | Value while the key holds nothing; pass a stable value |
| `storage` | `'local'` | `'local'` or `'session'` |
| `codec` | JSON | Stable `IStorageCodec` (when given, `defaultValue` is checked against the codec type) |
| `writeDelay` | none (writes at once) | `IDuration` delay after the last `setValue`; `<= 0` writes at once |

Name keys `@app/prefs/<name>` to survive sign-out, or `@app/store/<name>` so sign-out removes them. For a bare string, pass [`StorageCodec.text()`](../browser-helpers#a-bare-string-as-the-stored-text) as `codec`.

```tsx
import { Ardor } from '@venizia/ardor';
import { DurationUnits } from '@venizia/ignis-helpers/common';

export const ThemeToggle = () => {
  const { value, setValue } = Ardor.useStoredState({
    key: '@app/prefs/theme',
    defaultValue: 'light',
    writeDelay: { value: 200, unit: DurationUnits.MILLISECOND },
  });

  return (
    <button
      onClick={() => {
        return setValue((current) => {
          return current === 'light' ? 'dark' : 'light';
        });
      }}
    >
      {value}
    </button>
  );
};
```

How it behaves:

- Updaters run against the current value at call time, so multiple updaters in one tick compose like functional `setState`.
- Hooks on the same key stay synced via [`BrowserStorage`](../browser-helpers#browser-storage) writes and cross-tab `storage` events.
- Missing or throwing storage falls back to `defaultValue`; SSR renders `defaultValue`.
- A refused write or remove (private mode, full quota) stays in the hook until storage next notifies it. An updater builds on that kept value, not on a raw `localStorage.setItem` that fired no event.

With `writeDelay`:

- Values wait in the hook; other hooks and tabs see them after the write.
- `remove()` or an external change (`BrowserStorage` write or `storage` event) cancels the pending write so the later write wins.
- Unmount, changing `key` or `storage`, `pagehide`, or hiding the tab flushes the pending write to its original key.
- Two hooks on the same key keep separate timers and the first write cancels the other: give a key one writer.

## A key that is not known yet

Pass `key: null` until the key is known. While `null`, the hook reads, writes, and subscribes to nothing: `setValue` keeps the value in memory only, and `remove()` resets to `defaultValue`. Switching to a string reads that key and drops the in-memory value. Switching back to `null` leaves storage intact, shows `defaultValue`, and flushes any pending delayed write to the old key.

## Sign out without a flash

`remove()` and `setValue` notify every mounted hook on the key in this tab, and the browser notifies other tabs on its own. There is no `silent` option because it would desync hooks in the tab. Instead:

- Remove session keys after the protected tree unmounts (navigate to login first).
- Gate storage-writing effects on signed-in state, or an unmounting effect can write defaults back.
- Or render nothing when a screen sees a missing value while signing out.
