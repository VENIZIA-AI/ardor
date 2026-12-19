---
title: Element size, viewport and network hooks
description: Hooks that measure elements, watch what is in view, and read the window, the media queries, the tab visibility and the network status.
---

# Element size, viewport and network hooks

These hooks read the browser: `ResizeObserver`, `IntersectionObserver`, `window`, `document` and `navigator`. They need a browser DOM and no application container. Where the API is missing (a server render), each hook returns the fallback named in its entry.

## Element size and visibility

### `useElementSize`

Returns `{ width, height, measured }`. Until the first measurement the size is `0` by `0` and `measured` is `false`, so a zero-sized element differs from one not measured yet. Without a `ref` option it also returns `ref`, a `React.RefCallback<Element>` whose identity never changes.

| Option | Default | Meaning |
| --- | --- | --- |
| `ref` | the returned `ref` | A `React.RefObject<Element \| null>` to measure. Pass a stable ref from `useRef`. |
| `box` | `'content-box'` | The box to measure: `'content-box'` or `'border-box'`. |
| `round` | `false` | Round width and height to whole pixels. |

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export const Chart = () => {
  const ref = React.useRef<HTMLDivElement>(null);
  const { width, height } = Ardor.useElementSize({ ref });

  return (
    <div ref={ref}>
      Width: {width}, Height: {height}
    </div>
  );
};
```

Leave `ref` out when the element mounts later or is replaced, and attach the returned `ref` to it. The hook then follows the element, including when it is removed.

```tsx
import { Ardor } from '@venizia/ardor';

export const Panel = ({ open }: { open: boolean }) => {
  const { ref, width, measured } = Ardor.useElementSize({ round: true });

  return open ? <div ref={ref}>{measured ? `${width}px` : '...'}</div> : null;
};
```

- The state changes at most once per animation frame, and not when the size is the same.
- A new `box` or `round` starts again from `0` by `0` with `measured` `false`. So does a new `ref`.
- With a `ref` object the element is read when the effect runs: a `ref.current` replaced later is not seen.
- With `box: 'border-box'`, a browser without `borderBoxSize` reports the content size.
- With no `ResizeObserver` the hook observes nothing and the size stays `0` by `0`.

To test a component that uses it, see [`FakeResizeObserver`](../testing#fake-the-browser-apis-your-code-reads).

### `useResizeEffect`

Runs a callback when elements resize, and keeps no size in state. Use it for an overflow test, the edges of a scroll area or a canvas fit. For the size itself, use `useElementSize`. It returns `void`.

| Option | Default | Meaning |
| --- | --- | --- |
| `targets` | required | An array of elements, refs to elements, or `null` (skipped). |
| `onResize` | required | `(entries: ResizeObserverEntry[]) => void`, with the latest entry of each element that resized since the last call. |
| `box` | `'content-box'` | The box to observe: `'content-box'` or `'border-box'`. |
| `children` | `false` | Also observe the direct children of each target (never a grandchild). |
| `beforePaint` | `false` | Call `onResize` inside the `ResizeObserver` callback, before paint. |

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export const Toolbar = () => {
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
};
```

Pass `children: true` to also observe the direct children of each target:

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export const Tabs = () => {
  const ref = React.useRef<HTMLUListElement>(null);
  const [resized, setResized] = React.useState<Array<string>>([]);

  Ardor.useResizeEffect({
    targets: [ref],
    children: true,
    onResize: (entries) => {
      setResized(
        entries.map((entry) => {
          return entry.target.tagName;
        }),
      );
    },
  });

  return <ul ref={ref} title={resized.join(', ')} />;
};
```

Keep an element that mounts conditionally, or that you find with a query, in state, and pass the setter as its `ref`:

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export const Popover = ({ open }: { open: boolean }) => {
  const [element, setElement] = React.useState<HTMLDivElement | null>(null);
  const [resizeCount, setResizeCount] = React.useState(0);

  Ardor.useResizeEffect({
    targets: [element],
    onResize: () => {
      setResizeCount((count) => {
        return count + 1;
      });
    },
  });

  return open ? <div ref={setElement} title={`resized ${resizeCount} times`} /> : null;
};
```

With `beforePaint: true`, direct DOM or style changes in `onResize` show in the frame that resized. A React state update renders later, and resizing an observed element inside `onResize` can report "ResizeObserver loop completed with undelivered notifications".

How it observes:

- One `ResizeObserver` watches all targets. `onResize` runs at most once per animation frame (with `beforePaint`, once per observer callback).
- The hook keeps the latest `onResize`, so a new function on each render does not observe again.
- Targets are read after every render, and the observer follows the set. A new array with the same elements observes nothing again.
- A ref whose `current` changes without a render of this component is not seen until its next render.
- `onResize` runs once when observing starts, with the first entries the browser delivers.
- With `children`, a child added later is observed and delivers its first entry, and a removed child is not observed any more.
- Where there is no `ResizeObserver`, the hook does nothing.

To test it, see [`FakeResizeObserver`](../testing#fake-the-browser-apis-your-code-reads).

### `useIntersection`

Returns the latest `IntersectionObserverEntry`. It is `undefined` before the first entry, on a server render (no `IntersectionObserver`), while `target` is `null`, and right after a new element, `root`, `rootMargin` or `threshold` starts a new observation. Read `entry?.isIntersecting` for a boolean.

With an array as `target` it returns an array in target order: the entry of each target, and `undefined` for one with no element or not reported yet. A change of any target, `root`, `rootMargin` or `threshold` starts every target again, and the browser reports each at once.

| Option | Default | Meaning |
| --- | --- | --- |
| `target` | required | An element, a ref to one, `null` (observes nothing), or an array of them. Read after every render. |
| `root` | the viewport | The scrolling container: an element or a ref to one. A ref with no element yet observes nothing until it has one. |
| `rootMargin` | `'0px'` | The margin around the root, as a CSS margin string. |
| `threshold` | `0` | A number or an array of numbers from `0` to `1`. Compared by value. |

```tsx
import React from 'react';
import { Ardor } from '@venizia/ardor';

export const LoadMore = ({ onLoad }: { onLoad: () => void }) => {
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
};
```

For a scroll-spy, pass the sections as a list and the scrolling container as `root`: `useIntersection({ target: sections, root: container, threshold: [0, 0.5, 1] })` returns one entry per section. An element that mounts conditionally goes in as state, as for `useResizeEffect`.

- The state changes only when `isIntersecting` or `intersectionRatio` changes, so the rectangles of the entry can lag one callback.
- One observer watches a list of targets, and a new array with the same elements observes nothing again.
- The load-more example calls `onLoad` each time the sentinel enters view. Guard against a load already in flight, and ask again when a load ends with the sentinel still in view (for example, key the effect on the item count).
- For a single callback, write an `IntersectionObserver` of your own.

## Viewport and network

### `useWindowDimensions`

Returns `{ width, height }` from `window.innerWidth` and `window.innerHeight`, and updates on resize. In a server render it is `0` by `0`.

```tsx
import { Ardor } from '@venizia/ardor';

export const ViewportInfo = () => {
  const { width, height } = Ardor.useWindowDimensions();

  return (
    <span>
      Viewport: {width}x{height}
    </span>
  );
};
```

### `useMediaQuery`

Takes `{ query: string }` and returns a `boolean`: whether the query matches now, and after each change. A new `query` is read at once and the old one is no longer listened to. In a server render it is `false` and `window.matchMedia` is not called.

```tsx
import { Ardor } from '@venizia/ardor';

export const Layout = () => {
  const isWide = Ardor.useMediaQuery({ query: '(min-width: 768px)' });

  return <span>{isWide ? 'Wide' : 'Narrow'}</span>;
};
```

### `useBreakpoint`

Returns `{ name, isAtLeast(name), isBelow(name) }`. In a server render `name` is `null` and `window.matchMedia` is not called.

| Option | Default | Meaning |
| --- | --- | --- |
| `breakpoints` | `DefaultBreakpoints` | Names and minimum widths in CSS pixels. The default is Tailwind's scale. |

```tsx
import { Ardor } from '@venizia/ardor';

export const Navigation = () => {
  const { name, isAtLeast } = Ardor.useBreakpoint();

  return <nav data-breakpoint={name}>{isAtLeast('md') ? 'Sidebar' : 'Drawer'}</nav>;
};
```

- The default is `sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536.
- `name` is the widest name reached, or `null` below the smallest. The table is read by width, not by key order.
- `isAtLeast(name)` is true from the width of `name` up, and `isBelow(name)` is its opposite.
- The names are the keys of the table, so `isAtLeast('xxl')` on a table with no `xxl` does not compile.
- It reads one `(min-width)` media query per breakpoint, as CSS does, so browser zoom moves the name with the layout. It re-renders only when the name changes, and an inline table, new on every render, is not subscribed again.

### `useDocumentVisibility`

Returns `'visible' | 'hidden'`, the value of `document.visibilityState`. In a server render it is `'visible'`.

```tsx
import { Ardor } from '@venizia/ardor';

export const StopWhenHidden = () => {
  const visibility = Ardor.useDocumentVisibility();

  return <span>{visibility === 'visible' ? 'Live' : 'Paused'}</span>;
};
```

### `useOnlineStatus`

Returns `navigator.onLine` as a `boolean`. It reports whether the browser has a network connection, not whether your server is reachable. In a server render it is `true`.

```tsx
import { Ardor } from '@venizia/ardor';

export const OfflineBanner = () => {
  const isOnline = Ardor.useOnlineStatus();

  return isOnline ? null : <p>You are offline.</p>;
};
```
