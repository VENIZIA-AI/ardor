---
title: Editing and UI hooks
description: Hooks for debouncing a value, autosaving, asking for a confirmation, guarding a page, and copying text.
---

# Editing and UI hooks

These hooks need a browser and no application container. Duration options must be `IDuration` objects (`{ value, unit }`); bare numbers or unknown units throw.

## Debounce and save

### `useDebounce`

Returns `{ debouncedValue }`, starting at `value` and updating once `value` stays unchanged for `delay`.

| Option | Default | Meaning |
| --- | --- | --- |
| `value` | required | Value to follow |
| `delay` | 500 ms (`App.DEFAULT_DEBOUNCE_TIME`) | `IDuration` wait after the last change |
| `enabled` | `true` | When `false`, or outside the browser, stops updating and keeps its last value |

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';
import { DurationUnits } from '@venizia/ignis-helpers/common';

export const ProductSearch = () => {
  const [term, setTerm] = React.useState('');
  const { debouncedValue } = Ardor.useDebounce({
    value: term,
    delay: { value: 400, unit: DurationUnits.MILLISECOND },
  });

  return (
    <input
      value={term}
      onChange={(event) => {
        return setTerm(event.target.value);
      }}
      placeholder={debouncedValue}
    />
  );
};
```

### `useAutosave`

Calls `onSave` with the latest `data` once it stops changing for `interval`. Skips the initial render and saves only when `data` differs from the last saved value (`Object.is`). Throws and rejections are logged (not rethrown), and the failed value stays unsaved for the next unmount save or when `data` returns to it.

| Option | Default | Meaning |
| --- | --- | --- |
| `data` | required | Value to save |
| `onSave` | required | `(data) => TValueOrPromise<TReturn \| void>` |
| `interval` | 2 seconds | `IDuration` wait |
| `enableSaveOnUnmount` | `false` | Save unsaved `data` on unmount while `enabled` is `true` |
| `enabled` | `true` | Turns autosave on or off |

```tsx
import { Ardor } from '@venizia/ardor';
import { DurationUnits } from '@venizia/ignis-helpers/common';

export const NotePad = (props: { text: string; onSave: (text: string) => Promise<void> }) => {
  Ardor.useAutosave({
    data: props.text,
    onSave: props.onSave,
    interval: { value: 2, unit: DurationUnits.SECOND },
    enableSaveOnUnmount: true,
  });

  return null;
};
```

## Prompts, guards and the clipboard

### `useConfirm`

Returns `{ message?, confirm, handleClose, handleConfirm, handleAbort }`. `confirm({ message })` resolves `true` on `handleConfirm` and `false` on `handleAbort`. `handleClose` clears state without resolving. Calling `confirm` while one is pending resolves the previous Promise with `false`.

```tsx
import { Ardor } from '@venizia/ardor';

export const DeleteConfirmation = (props: { onDelete: () => Promise<void> }) => {
  const { message, confirm, handleConfirm, handleAbort } = Ardor.useConfirm();

  const handleClick = async () => {
    if (await confirm({ message: 'Delete this item?' })) {
      await props.onDelete();
    }
  };

  return (
    <div>
      <button onClick={handleClick}>Delete</button>
      {message ? <button onClick={handleConfirm}>Confirm</button> : null}
      {message ? <button onClick={handleAbort}>Cancel</button> : null}
    </div>
  );
};
```

### `useBeforeUnload`

Triggers the browser's leave-page dialog (browsers show their own text, no `message` option). `opts` is required: pass `{}` for defaults. Option: `enabled` (default `true`).

```tsx
import { Ardor } from '@venizia/ardor';

export const EditFormGuard = (props: { dirty: boolean }) => {
  Ardor.useBeforeUnload({ enabled: props.dirty });

  return null;
};
```

### `useCopyToClipboard`

Returns `{ copy, isCopied }`. `copy({ value })` returns `Promise<boolean>` and never throws: when unavailable, denied, or failing, it returns `false` and logs a warning. Outside React, call [`BrowserClipboard.writeText`](../browser-helpers#browser-clipboard).

| Option | Default | Meaning |
| --- | --- | --- |
| `reset` | none | `IDuration` after which `isCopied` resets to `false`; none or `<= 0` never resets |

- `isCopied` reflects the last copy; a new copy restarts the reset timer and a failure sets it to `false`.
- A `copy` that finishes after unmount starts a timer that updates nothing visible.

```tsx
import { Ardor } from '@venizia/ardor';
import { DurationUnits } from '@venizia/ignis-helpers/common';

export const CopyShareLink = (props: { url: string }) => {
  const { copy, isCopied } = Ardor.useCopyToClipboard({
    reset: { value: 2, unit: DurationUnits.SECOND },
  });

  return (
    <button
      onClick={async () => {
        await copy({ value: props.url });
      }}
    >
      {isCopied ? 'Copied' : 'Share'}
    </button>
  );
};
```
