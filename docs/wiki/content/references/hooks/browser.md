---
title: Element size, viewport and network hooks
description: Browser DOM hooks for ResizeObserver, IntersectionObserver, window size, media queries, breakpoints, visibility, and online status.
---

# Element size, viewport and network hooks

These hooks need a browser DOM and no application container. On SSR (missing API), each returns its listed fallback. For testing, see [`FakeResizeObserver`](../testing#fake-the-browser-apis-your-code-reads).

## Element size and visibility

### `useElementSize`

Returns `{ width, height, measured }`, plus a stable `ref` callback when `ref` is omitted (prefer omitting for conditional elements). Starts at `{ width: 0, height: 0, measured: false }` until measured or without `ResizeObserver`.

| Option | Default | Meaning |
| --- | --- | --- |
| `ref` | returned `ref` | Stable `RefObject<Element \| null>` (replaced `.current` is ignored) |
| `box` | `'content-box'` | `'content-box'` or `'border-box'` (falls back if `borderBoxSize` missing) |
| `round` | `false` | Round to whole pixels |

Updates at most once per animation frame and skips unchanged sizes. Changing `box`, `round`, or `ref` resets to `0x0` (`measured: false`).

```tsx
import { Ardor } from '@venizia/ardor';

export const Panel = (props: { open: boolean }) => {
  const { ref, width, measured } = Ardor.useElementSize({ round: true });

  return props.open ? <div ref={ref}>{measured ? `${width}px` : '...'}</div> : null;
};
```

### `useResizeEffect`

Runs `onResize` on resize without state (`void`); uses one `ResizeObserver` (no-op without it). Fires once when observing starts, then once per animation frame (or per observer callback with `beforePaint`).

| Option | Default | Meaning |
| --- | --- | --- |
| `targets` | required | Elements, refs, or `null` (read every render; same list does not re-observe) |
| `onResize` | required | `(entries: ResizeObserverEntry[]) => void` (inline functions do not re-observe) |
| `box` | `'content-box'` | `'content-box'` or `'border-box'` |
| `children` | `false` | Observe direct children (not grandchildren) |
| `beforePaint` | `false` | Run before paint; avoid resizing observed elements inside it |

For an element that renders conditionally, keep it in state through a callback ref.

```tsx
import React from 'react';

import { Ardor } from '@venizia/ardor';

export const Toolbar = () => {
  const ref = React.useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = React.useState(false);

  Ardor.useResizeEffect({
    targets: [ref],
    onResize: () => {
      const element = ref.current;
      setOverflowing(element !== null && element.scrollWidth > element.clientWidth);
    },
  });

  return <div ref={ref}>{overflowing ? 'More...' : 'All'}</div>;
};
```

### `useIntersection`

Returns the latest `IntersectionObserverEntry | undefined`, or an array in target order when `target` is an array. Returns `undefined` before first report, during SSR, while `target` is `null`, or right after option changes.

| Option | Default | Meaning |
| --- | --- | --- |
| `target` | required | Element, ref, `null`, or array of them (read every render) |
| `root` | viewport | Scrolling container element or ref (nothing observed while a ref's `current` is `null`) |
| `rootMargin` | `'0px'` | CSS margin string |
| `threshold` | `0` | Number or number array in `[0, 1]` (compared by value) |

Re-renders only when `isIntersecting` or `intersectionRatio` changes, so entry rects may lag one callback. Guard async load-more callbacks against duplicate in-flight loads.

## Viewport and network

### `useWindowDimensions`

Returns `{ width, height }` from `window.innerWidth` / `window.innerHeight` (SSR fallback: `{ width: 0, height: 0 }`).

### `useMediaQuery`

Takes `{ query: string }` and returns `boolean` (SSR fallback: `false`, skips `window.matchMedia`). Re-subscribes when `query` changes.

### `useBreakpoint`

Takes optional `{ breakpoints }` (default `DefaultBreakpoints`: `sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536) and returns `{ name, isAtLeast(name), isBelow(name) }` (SSR fallback: `name: null`).

Reads one `(min-width)` query per entry (so browser zoom applies), picks the widest match or `null` below the smallest, and re-renders only when `name` changes. Inline tables do not re-subscribe.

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

Returns `navigator.onLine` (reports network link status, not server reachability; SSR fallback: `true`).
