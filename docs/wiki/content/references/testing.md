---
title: Testing, boot checks and browser fakes
description: assertArdorApplicationBoots resolves an application's bindings with no browser; fakes for ResizeObserver, IntersectionObserver, matchMedia, storage, and clipboard.
---

# Testing, boot checks and browser fakes

`assertArdorApplicationBoots` catches missing container bindings in a unit test instead of the first browser render. Import it from `@venizia/ardor/testing` (requires `@venizia/ignis-inversion` matching the package peer range `^0.5.2-0`).

```ts
import { assertArdorApplicationBoots } from '@venizia/ardor/testing';

await assertArdorApplicationBoots(() => {
  return new Application();
});
```

Run it in `bun:test` after `import 'reflect-metadata'`. Pass a factory function rather than an instance: a failed start leaves a half-started instance that cannot be reused.

## What it checks

It runs in order (stopping at the first failure in steps 1, 3, and 4), replaces `globalThis.fetch` with a rejecting stub so nothing hits the network, restores `fetch` afterward, and returns the started application:

1. Calls `start()` (artifact index, stereotype bindings, features, `bindContext()`).
2. Resolves every binding in `services`, `repositories`, `datasources`, `components`, and `configurations`, reporting all failures at once with the missing key or class. A registered class missing an app-only binding fails unless gated with `when` or injected with `isOptional: true` (see [Auto-boot](../guides/core-concepts/auto-boot)).
3. Resolves the data provider, i18n provider, and (only when `AUTH_PROVIDER_OPTIONS` is `{ use: true }`) the auth provider.
4. Mounts features and verifies feature messages (`Feature.verifyMessages`) for every offered locale (or the current locale if none are listed) plus the fallback locale (`'en'` by default). Use `locale` if another language's loader uses `fetch`.

## Options

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `skipBindings` | `Array<TClass \| string>` | `undefined` | Classes, class names, or binding keys skipped in step 2 only; unmatched entries reject |
| `locale` | `string` | all offered locales + fallback | Check only this locale |
| `allowEmpty` | `boolean` | `false` | When `false`, fails when step 2 checks no binding (matched skips count) and no feature exists; pass `true` to allow an empty app |

Because `skipBindings` applies only to step 2, provider keys outside those five namespaces reject as unmatched. To skip auth checks in a guest app, leave `AUTH_PROVIDER_OPTIONS` unbound or bind `{ use: false }` (see [Authentication (No Sign-In)](../guides/core-concepts/providers#authentication-no-sign-in)).

Boot checks cannot catch browser-only issues (CSS, layout, router, page renders), custom transports or sockets (name those in `skipBindings`), or live backend errors.

## Testing a signed-in session

`DefaultAuthService` reads `localStorage`, so install `FakeStorage` and use the real service:

```ts
import { DefaultAuthService } from '@venizia/ardor';
import { FakeStorage } from '@venizia/ardor/testing';

export const restore = new FakeStorage().install();

new DefaultAuthService().saveAuth({ userId: '1', token: { value: 'test-token', type: 'Bearer' } });
```

## Fake the browser APIs your code reads

Test hosts such as happy-dom have no-op observers, no `matchMedia`, non-failing storage, and no `navigator.clipboard`. Each fake in `@venizia/ardor/testing` (and `@venizia/ardor-kernel/testing`) has an `install()` method returning a restore function to call in `afterEach`:

```ts
import {
  FakeClipboard,
  FakeIntersectionObserver,
  FakeMatchMedia,
  FakeResizeObserver,
  FakeStorage,
} from '@venizia/ardor/testing';

declare const element: Element;

const restore = [
  FakeResizeObserver.install(),
  FakeIntersectionObserver.install(),
  FakeMatchMedia.install(),
  new FakeStorage().install(),
  new FakeClipboard().install(),
];

FakeResizeObserver.flush({ element, width: 320, height: 200 });
FakeIntersectionObserver.flush({ element, isIntersecting: true });
FakeMatchMedia.set({ query: '(min-width: 600px)', matches: true });

restore.forEach((undo) => {
  return undo();
});
```

### `FakeResizeObserver` and `FakeIntersectionObserver`

- `install()` replaces both `globalThis` and `window` (when distinct, as in happy-dom) and clears previous observers.
- `all` lists created observers with `callback`, `targets`, `isDisconnected`, and `options` (`FakeResizeObserver` records `options` per `observe` call plus `unobserved`).
- `flush` notifies live observers watching `element`: `FakeResizeObserver.flush({ element, width, height })` sets matching content and border boxes; `FakeIntersectionObserver.flush({ element, isIntersecting, ratio? })` defaults `ratio` to `1` or `0`. Unobserved elements and disconnected observers are skipped.
- `FakeIntersectionObserver.settle({ isIntersecting?, ratio? })` emits the initial browser report (default `false`) once per unreported target. `live()` returns connected observers and `created` counts instances since `install()`.
- Animation frames are yours: `useElementSize` and `useResizeEffect` (without `beforePaint: true`) flush on the next `requestAnimationFrame`.

### `FakeMatchMedia`

- `install()` returns one list per query, defaulting to `false` until `FakeMatchMedia.set({ query, matches })` updates it and fires a `change` event.
- `FakeMatchMedia.queries` records asked queries; `FakeMatchMedia.of(query).listenerCount` counts active `change` listeners.

### `FakeStorage`

Keeps keys as own properties and logs accepted values in `writes`. `install()` targets `localStorage`; `install('session')` targets `sessionStorage`.

| Switch | Behavior |
| --- | --- |
| `failReads = true` | `getItem` throws `SecurityError` |
| `failListing = true` | `key` and `length` throw `SecurityError` |
| `failWrites = true` | `setItem` and `clear` throw `QuotaExceededError`; `removeItem` throws `SecurityError` |

A key matching a `FakeStorage` prototype member (`getItem`, `length`, `writes`, `failWrites`, and so on) throws `TypeError` in `setItem` even though real `Storage` accepts it.

### `FakeClipboard`

Tracks `written` (`writeText` calls) and `text` (returned by `readText`, updated by `writeText`). Setting `isDenied = true` rejects both with `NotAllowedError`. To test a missing clipboard or a synchronous throw, replace `navigator.clipboard` directly.
