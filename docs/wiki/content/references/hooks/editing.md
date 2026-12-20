---
title: Editing and UI hooks
description: Hooks for debouncing a value, autosaving, asking for a confirmation, guarding a page and copying text.
---

# Editing and UI hooks

These hooks help with forms and user actions. They need the browser; none needs the application container.

## Debounce and save

### `useDebounce`

Returns `{ debouncedValue }`, which equals `value` at first and updates once `value` has stayed unchanged for `delay`.

| Option | Default | Meaning |
| --- | --- | --- |
| `value` | required | The value to follow. |
| `delay` | 500 milliseconds (`App.DEFAULT_DEBOUNCE_TIME`) | An `IDuration`: how long `value` must stay unchanged. |
| `enabled` | `true` | When `false`, or outside the browser, no timer runs and `debouncedValue` keeps its last value. |

```tsx
import React from 'react';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { Ardor } from '@venizia/ardor';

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

Calls `onSave` with the latest `data` once it stops changing for `interval`. It returns `void`, skips the initial render, and saves only a `data` that differs from the last saved one (`Object.is`). A rejection of `onSave`, or a throw, is logged through a logger scoped `useAutosave` and not rethrown. The failed value counts as unsaved: it is saved again on unmount with `enableSaveOnUnmount`, or when `data` returns to it.

| Option | Default | Meaning |
| --- | --- | --- |
| `data` | required | The value to save. |
| `onSave` | required | `(data) => TValueOrPromise<TReturn \| void>`. |
| `interval` | 2 seconds | An `IDuration`. |
| `enableSaveOnUnmount` | `false` | Save unsaved `data` on unmount, while `enabled` is `true`. |
| `enabled` | `true` | When `false`, autosave is off. |

```tsx
import React from 'react';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { Ardor } from '@venizia/ardor';

export const NotePad = (props: { onSave: (text: string) => Promise<void> }) => {
  const [text, setText] = React.useState('');

  Ardor.useAutosave({
    data: text,
    onSave: props.onSave,
    interval: { value: 2, unit: DurationUnits.SECOND },
    enableSaveOnUnmount: true,
  });

  return (
    <textarea
      value={text}
      onChange={(event) => {
        return setText(event.target.value);
      }}
    />
  );
};
```

## Prompts, guards and the clipboard

### `useConfirm`

Shows a Promise-based confirmation. It takes no options and returns `{ message?, confirm, handleClose, handleConfirm, handleAbort }`. `confirm({ message })` resolves `true` after `handleConfirm` and `false` after `handleAbort`; `handleClose` clears the state without resolving. Calling `confirm` while one is pending resolves the earlier Promise with `false` and shows the new message.

```tsx
import { Ardor } from '@venizia/ardor';

export const DeleteConfirmation = (props: { onDelete: () => Promise<void> }) => {
  const { message, confirm, handleConfirm, handleAbort } = Ardor.useConfirm();

  const handleClick = async () => {
    const result = await confirm({ message: 'Delete this item?' });

    if (result) {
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

Triggers the browser's confirmation dialog before the user leaves the page. It returns `void`; browsers show their own text, so there is no `message` option. The `opts` object is required: pass `{}` for the default.

| Option | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Turns the guard on or off. |

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export const EditFormGuard = () => {
  const [dirty, setDirty] = React.useState(false);

  Ardor.useBeforeUnload({ enabled: dirty });

  return (
    <input
      onChange={() => {
        return setDirty(true);
      }}
    />
  );
};
```

### `useCopyToClipboard`

Returns `{ copy, isCopied }`. `copy({ value })` returns `Promise<boolean>` and never throws. It returns `false`, and logs a warning through a logger scoped `useCopyToClipboard`, when the text is not on the clipboard: there is no `navigator`, no `navigator.clipboard` (non-HTTPS pages, an old WebView), the permission is denied, or the write fails.

- `isCopied` is the result of the last copy. A new copy restarts the reset timer, and a failed copy sets it to `false`.
- `copy` keeps its identity while `reset` stays the same, and the timer is cleared on unmount.
- A `copy` still pending when the component unmounts starts a timer that sets nothing visible.
- Outside React, call [`BrowserClipboard.writeText`](../browser-helpers#browser-clipboard), which the hook uses.

| Option | Default | Meaning |
| --- | --- | --- |
| `reset` | none | An `IDuration` after which `isCopied` goes back to `false`. With none, or `0` or less, it never resets. |

```tsx
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { Ardor } from '@venizia/ardor';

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
