---
title: Browser and UI hooks
description: Hooks for debouncing, autosave, confirmation, the clipboard, leaving a page, element size, visibility, the viewport and the network status.
---

# Browser and UI hooks

These hooks wrap browser APIs and common UI patterns. None needs the application container. Where the browser API is missing (a server render), each hook returns a fixed first value, named under its entry.

```tsx
import React from 'react';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { Ardor } from '@venizia/ardor';

export function ProductSearch() {
  const [term, setTerm] = React.useState('');
  const { debouncedValue } = Ardor.useDebounce({
    value: term,
    delay: { value: 400, unit: DurationUnits.MILLISECOND },
  });

  return <input value={term} onChange={(event) => setTerm(event.target.value)} placeholder={debouncedValue} />;
}
```

## Editing

### `useDebounce`

Returns `{ debouncedValue }`: the last `value` that stayed unchanged for `delay`, and the first `value` until then.

| Option | Default | Meaning |
| --- | --- | --- |
| `value` | required | The value to follow. |
| `delay` | 500 milliseconds (`App.DEFAULT_DEBOUNCE_TIME`) | An `IDuration`: how long `value` must stay still. |
| `enabled` | `true` | When `false`, or outside the browser, no timer runs and `debouncedValue` keeps its last value. |

### `useAutosave`

Calls `onSave` with the latest `data` once it has been still for `interval`. It returns `void`, skips the initial render, and logs a rejection of `onSave` through a logger scoped `useAutosave` without throwing.

| Option | Default | Meaning |
| --- | --- | --- |
| `data` | required | The value to save. |
| `onSave` | required | `(data) => TValueOrPromise<TReturn | void>`. |
| `interval` | 2 seconds | An `IDuration`. |
| `enableSaveOnUnmount` | `false` | Save the latest `data` on unmount. |
| `enabled` | `true` | Turns the hook off. |

```tsx
import React from 'react';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { Ardor } from '@venizia/ardor';

export function NotePad(props: { onSave: (text: string) => Promise<void> }) {
  const [text, setText] = React.useState('');

  Ardor.useAutosave({
    data: text,
    onSave: props.onSave,
    interval: { value: 2, unit: DurationUnits.SECOND },
    enableSaveOnUnmount: true,
  });

  return <textarea value={text} onChange={(event) => setText(event.target.value)} />;
}
```

### `useConfirm`

A Promise-based confirmation. It takes no options and returns `{ message?, confirm, handleClose, handleConfirm, handleAbort }`. `confirm({ message })` resolves `true` after `handleConfirm` and `false` after `handleAbort`; `handleClose` clears the state without resolving. Calling `confirm` while one is pending resolves the earlier Promise with `false` and shows the new message.

```tsx
import { Ardor } from '@venizia/ardor';

export function DeleteConfirmation(props: { onDelete: () => Promise<void> }) {
  const { message, confirm, handleConfirm, handleAbort } = Ardor.useConfirm();

  const handleClick = async () => {
    if (await confirm({ message: 'Delete this item?' })) {
      await props.onDelete();
    }
  };

  return (
    <div>
      <button onClick={handleClick}>Delete</button>
      {message && <button onClick={handleConfirm}>Confirm</button>}
      {message && <button onClick={handleAbort}>Cancel</button>}
    </div>
  );
}
```

### `useBeforeUnload`

Makes the browser ask before the user leaves the page. It returns `void` and calls `event.preventDefault()` on `beforeunload`; browsers show their own text, so there is no `message` option.

| Option | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Turns the guard on or off. |

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export function EditFormGuard() {
  const [dirty, setDirty] = React.useState(false);

  Ardor.useBeforeUnload({ enabled: dirty });

  return <input onChange={() => setDirty(true)} />;
}
```

### `useCopyToClipboard`

Returns `{ copy, isCopied }`. `copy({ value })` returns `Promise<boolean>`: `false`, with a warning logged through a logger scoped `useCopyToClipboard`, whenever the text is not on the clipboard (no `navigator`, no `navigator.clipboard` in non-HTTPS environments or an old WebView, a denied permission, a failed write). It never throws. `isCopied` is the result of the last copy; a new copy restarts the timer and a refused copy sets it to `false`. `copy` keeps its identity while `reset` stays the same, and the timer is cleared on unmount. Outside React, call [`BrowserClipboard.writeText`](../index#browser-clipboard), which the hook uses.

| Option | Default | Meaning |
| --- | --- | --- |
| `reset` | none | An `IDuration` after which `isCopied` goes back to `false`; with none, or `0` or less, it never resets. |

```tsx
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { Ardor } from '@venizia/ardor';

export function CopyShareLink(props: { url: string }) {
  const { copy, isCopied } = Ardor.useCopyToClipboard({
    reset: { value: 2, unit: DurationUnits.SECOND },
  });

  return <button onClick={() => copy({ value: props.url })}>{isCopied ? 'Copied' : 'Share'}</button>;
}
```

## Element size and visibility

### `useElementSize`

Returns `{ width, height, measured }`: `0` by `0` with `measured` `false` until the first measure, so an element measured at `0` by `0` can be told from one not read yet. Without a `ref` option it also returns `ref`, a `React.RefCallback<Element>` whose identity never changes.

| Option | Default | Meaning |
| --- | --- | --- |
| `ref` | the returned `ref` | A `React.RefObject<Element | null>` to measure. Pass a stable one, as `useRef` gives. |
| `box` | `'content-box'` | Or `'border-box'`. |
| `round` | `false` | Round width and height to whole pixels. |

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export function Chart() {
  const ref = React.useRef<HTMLDivElement>(null);
  const { width, height } = Ardor.useElementSize({ ref });

  return <div ref={ref}>Width: {width}, Height: {height}</div>;
}
```

Leave `ref` out when the element mounts later or is replaced, and give the returned `ref` to it. The hook then follows the element, including one that is removed.

```tsx
import { Ardor } from '@venizia/ardor';

export function Panel({ open }: { open: boolean }) {
  const { ref, width, measured } = Ardor.useElementSize({ round: true });

  return open ? <div ref={ref}>{measured ? `${width}px` : '...'}</div> : null;
}
```

The state changes once per animation frame, and not at all when the size is the same. With a `ref` object the element is read when the effect runs: a new `ref`, `box` or `round` starts again from `0` by `0`, and a `ref.current` replaced later is not seen. With `box: 'border-box'`, a browser without `borderBoxSize` reports the content size. With no `ResizeObserver` the size stays `0` by `0`. To test a component that uses it, see [`FakeResizeObserver`](../testing#fake-the-browser-apis-your-code-reads).

### `useResizeEffect`

Runs a callback when elements resize and keeps no size in state: an overflow test, the edges of a scroll area, a canvas fit. For the size itself use `useElementSize`. It returns `void`.

| Option | Default | Meaning |
| --- | --- | --- |
| `targets` | required | An array of elements, refs to elements, or `null` (skipped). |
| `onResize` | required | `(entries: ResizeObserverEntry[]) => void`, with the latest entry of each element that resized since the last call. |
| `box` | `'content-box'` | Or `'border-box'`. |
| `children` | `false` | Also observe the direct children of each target (never a grandchild). |
| `beforePaint` | `false` | Call `onResize` inside the `ResizeObserver` callback, before paint. |

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export function Toolbar() {
  const ref = React.useRef<HTMLDivElement>(null);
  const [isOverflowing, setOverflowing] = React.useState(false);

  Ardor.useResizeEffect({
    targets: [ref],
    onResize: () => {
      const element = ref.current;

      setOverflowing(element !== null && element.scrollWidth > element.clientWidth);
    },
  });

  return <div ref={ref}>{isOverflowing ? 'More...' : 'All'}</div>;
}
```

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export function Tabs() {
  const ref = React.useRef<HTMLUListElement>(null);
  const [resized, setResized] = React.useState<Array<string>>([]);

  Ardor.useResizeEffect({
    targets: [ref],
    children: true,
    onResize: (entries) => {
      setResized(entries.map((entry) => entry.target.tagName));
    },
  });

  return <ul ref={ref} title={resized.join(', ')} />;
}
```

An element that mounts conditionally goes in as state, with the setter as its `ref`:

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export function Popover({ open }: { open: boolean }) {
  const [element, setElement] = React.useState<HTMLDivElement | null>(null);
  const [resizeCount, setResizeCount] = React.useState(0);

  Ardor.useResizeEffect({ targets: [element], onResize: () => setResizeCount((count) => count + 1) });

  return open ? <div ref={setElement} title={`resized ${resizeCount} times`} /> : null;
}
```

With `beforePaint`, what `onResize` draws or styles directly shows in the frame that resized. A state update renders later, and resizing an observed element from it can report "ResizeObserver loop completed with undelivered notifications".

One `ResizeObserver` watches all the elements, and `onResize` runs at most once per animation frame (with `beforePaint`, once per observer callback). The hook keeps the latest `onResize`, so a new function each render does not observe again. The targets are read after every render and the observer follows the set: a list made anew each render observes nothing again while it holds the same elements. A ref whose `current` changes without a render of this component is not seen until its next render. The first entries arrive as the browser delivers them, so `onResize` runs once when observing starts. Where there is no `ResizeObserver` the hook does nothing. To test it, see [`FakeResizeObserver`](../testing#fake-the-browser-apis-your-code-reads).

### `useIntersection`

Returns the latest `IntersectionObserverEntry`, or `undefined` before the first entry, with no `IntersectionObserver` (a server render), while `target` is `null`, and again right after a new element, `root`, `rootMargin` or `threshold` starts a new observation. With an array as `target` it returns an array in target order: the entry of each target, `undefined` for one with no element or not reported yet. A caller that wants a boolean reads `entry?.isIntersecting`.

| Option | Default | Meaning |
| --- | --- | --- |
| `target` | required | An element, a ref to one, `null` (observes nothing), or an array of them. Read after every render. |
| `root` | the viewport | The scrolling container: an element or a ref to one. A ref with no element yet observes nothing until it has one. |
| `rootMargin` | `'0px'` | As the browser's. |
| `threshold` | `0` | A number or an array of numbers from `0` to `1`. Compared by value. |

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export function LoadMore({ onLoad }: { onLoad: () => void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const entry = Ardor.useIntersection({ target: ref, rootMargin: '200px' });
  const latest = React.useRef(onLoad);

  React.useEffect(() => {
    latest.current = onLoad;
  });

  React.useEffect(() => {
    if (entry?.isIntersecting) {
      latest.current();
    }
  }, [entry?.isIntersecting]);

  return <div ref={ref} />;
}
```

For a scroll-spy, pass the sections as a list and the scrolling container as `root`: `useIntersection({ target: sections, root: container, threshold: [0, 0.5, 1] })` returns one entry per section. An element that mounts conditionally goes in as state, as for `useResizeEffect`.

The state changes only when `isIntersecting` or `intersectionRatio` changed, so the rectangles of the entry can be one delivery old. A list of targets is watched by one observer, and a list made anew each render observes nothing again while it holds the same elements. The example calls `onLoad` once each time the sentinel enters view; the caller still guards against a load already in flight. For one delivery only, write an `IntersectionObserver` of your own.

## Viewport and network

`useWindowDimensions`, `useMediaQuery`, `useBreakpoint`, `useDocumentVisibility` and `useOnlineStatus` read the browser and re-render on change.

| Hook | Options | Returns | In a server render |
| --- | --- | --- | --- |
| `useWindowDimensions()` | none | `{ width, height }`, from `window.innerWidth` and `innerHeight` | `0` by `0` |
| `useMediaQuery({ query })` | `query: string` | `boolean`: whether the query matches now and after each change; a new `query` is read at once | `false`; `window.matchMedia` is not called |
| `useBreakpoint(opts?)` | `breakpoints`, default `DefaultBreakpoints` | `{ name, isAtLeast(name), isBelow(name) }` | `name` is `null`; `window.matchMedia` is not called |
| `useDocumentVisibility()` | none | `'visible' | 'hidden'`, from `document.visibilityState` | `'visible'` |
| `useOnlineStatus()` | none | `boolean`, from `navigator.onLine` | `true` |

```tsx
import { Ardor } from '@venizia/ardor';

export function ViewportInfo() {
  const { width, height } = Ardor.useWindowDimensions();

  return <span>Viewport: {width}x{height}</span>;
}
```

```tsx
import { Ardor } from '@venizia/ardor';

export function Layout() {
  const isWide = Ardor.useMediaQuery({ query: '(min-width: 768px)' });

  return <span>{isWide ? 'Wide' : 'Narrow'}</span>;
}
```

`useBreakpoint` takes a table of names and widths in CSS pixels. The default table follows Tailwind: `sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536. `name` is the widest name reached, or `null` below the smallest. `isAtLeast(name)` is true from the width of `name` up, and `isBelow(name)` is its opposite. The names are the keys of the table, so `isAtLeast('xxl')` on a table with no `xxl` does not compile. It reads one `(min-width)` media query per breakpoint, as CSS does, so browser zoom moves the name with the layout, and it re-renders only when the name changes. An inline table, new on every render, is not subscribed again.

```tsx
import { Ardor } from '@venizia/ardor';

export function Navigation() {
  const { name, isAtLeast } = Ardor.useBreakpoint();

  return <nav data-breakpoint={name}>{isAtLeast('md') ? 'Sidebar' : 'Drawer'}</nav>;
}
```

```tsx
import { Ardor } from '@venizia/ardor';

export function StopWhenHidden() {
  const visibility = Ardor.useDocumentVisibility();

  return <span>{visibility === 'visible' ? 'Live' : 'Paused'}</span>;
}
```

`navigator.onLine` says whether the browser has a network connection, not whether your server answers.

```tsx
import { Ardor } from '@venizia/ardor';

export function OfflineBanner() {
  const isOnline = Ardor.useOnlineStatus();

  return isOnline ? null : <p>You are offline.</p>;
}
```
