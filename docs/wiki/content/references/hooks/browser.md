---
title: Element size, viewport and network hooks
description: Browser DOM hooks for ResizeObserver, IntersectionObserver, window size, media queries, breakpoints, visibility, and online status.
---

# Element size, viewport and network hooks

These hooks need a browser DOM and no application container. On SSR (missing API), each returns its listed fallback. For testing, see [`FakeResizeObserver`](../testing#fake-the-browser-apis-your-code-reads).

## Element size and visibility

### `useElementSize`

Returns `{ width, height, measured }` (plus a stable `ref` callback when `ref` option is omitted; prefer omitting `ref` for conditionally mounted elements). Starts at `{ width: 0, height: 0, measured: false }` until first measurement or when `ResizeObserver` is missing.

| Option | Default | Meaning |
| --- | --- | --- |
| `ref` | returned `ref` | Stable `React.RefObject<Element \| null>` (read when effect runs; replaced `.current` is not seen) |
| `box` | `'content-box'` | `'content-box'` or `'border-box'` (falls back to content size if `borderBoxSize` missing) |
| `round` | `false` | Round dimensions to whole pixels |

Updates at most once per animation frame (skips unchanged sizes). Changing `box`, `round`, or `ref` resets to `0x0` (`measured: false`).

```tsx
import { Ardor } from '@venizia/ardor';

export const Panel = ({ open }: { open: boolean }) => {
  const { ref, width, measured } = Ardor.useElementSize({ round: true });
  return open ? <div ref={ref}>{measured ? `${width}px` : '...'}</div> : null;
};
```

### `useResizeEffect`

Runs `onResize` on resize without keeping size in state; returns `void`. Uses one `ResizeObserver` for all targets (no-op if `ResizeObserver` is missing).

| Option | Default | Meaning |
| --- | --- | --- |
| `targets` | required | Array of elements, refs, or `null` (read every render; same-element arrays do not re-observe) |
| `onResize` | required | `(entries: ResizeObserverEntry[]) => void` (kept in a ref so inline functions do not re-observe) |
| `box` | `'content-box'` | `'content-box'` or `'border-box'` |
| `children` | `false` | Also observe direct children (never grandchildren) |
| `beforePaint` | `false` | Run inside the observer callback before paint (avoid resizing observed elements inside it) |

Runs at most once per animation frame (or per observer callback with `beforePaint`). Fires once when observing starts. For conditional elements, store the element in state via a callback setter ref.

```tsx
import React from 'react';

import { Ardor } from '@venizia/ardor';

export const Toolbar = () => {
  const ref = React.useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = React.useState(false);
  Ardor.useResizeEffect({
    targets: [ref],
    onResize: () => setOverflowing(ref.current !== null && ref.current.scrollWidth > ref.current.clientWidth),
  });
  return <div ref={ref}>{overflowing ? 'More...' : 'All'}</div>;
};
```

### `useIntersection`

Returns the latest `IntersectionObserverEntry | undefined` (or an array matching target order when `target` is an array). `undefined` before first report, during SSR, while `target` is `null`, or right after option changes.

| Option | Default | Meaning |
| --- | --- | --- |
| `target` | required | Element, ref, `null`, or array of them (read every render; same-element arrays reuse observer) |
| `root` | viewport | Scrolling container element or ref |
| `rootMargin` | `'0px'` | CSS margin string |
| `threshold` | `0` | Number or number array in `[0, 1]` (compared by value) |

Re-renders only when `isIntersecting` or `intersectionRatio` changes (entry rects may lag one callback). Guard async load-more callbacks against duplicate in-flight loads. For a single callback, use `IntersectionObserver` directly.

## Viewport and network

### `useWindowDimensions`

Returns `{ width, height }` from `window.innerWidth` / `window.innerHeight` (SSR fallback: `{ width: 0, height: 0 }`).

### `useMediaQuery`

Takes `{ query: string }` and returns `boolean` (SSR fallback: `false`, skips `window.matchMedia`). Re-subscribes when `query` changes.

### `useBreakpoint`

Takes optional `{ breakpoints }` (default `DefaultBreakpoints`: `sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536) and returns `{ name, isAtLeast(name), isBelow(name) }` (SSR fallback: `name: null`).

- Reads one `(min-width)` media query per entry (follows CSS zoom); selects the widest match or `null` below smallest.
- Typed to the table's keys; re-renders only when `name` changes. Inline tables do not re-subscribe.

```tsx
import { Ardor } from '@venizia/ardor';

export const Navigation = () => {
  const { name, isAtLeast } = Ardor.useBreakpoint();
  return <nav data-breakpoint={name}>{isAtLeast('md') ? 'Sidebar' : 'Drawer'}</nav>;
};
```

### `useDocumentVisibility`

Returns `'visible' | 'hidden'` from `document.visibilityState` (SSR fallback: `'visible'`).

### `useOnlineStatus`

Returns `navigator.onLine` as a `boolean` (reports network link status, not server reachability; SSR fallback: `true`).
