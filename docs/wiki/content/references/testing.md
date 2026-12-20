---
title: Testing, boot checks and browser fakes
description: assertArdorApplicationBoots resolves an application's bindings with no browser; fakes for ResizeObserver, IntersectionObserver, matchMedia, storage and the clipboard.
---

# Testing, boot checks and browser fakes

A service whose injection nobody registered fails when something first resolves it, which in the browser is the first render. `assertArdorApplicationBoots` finds it in a unit test instead. It needs `@venizia/ignis-inversion` at the version `@venizia/ardor` names as a peer.

```ts
import { assertArdorApplicationBoots } from '@venizia/ardor/testing';

await assertArdorApplicationBoots(() => {
  return new Application();
});
```

`Application` is your application class; the call goes in a `bun:test` test, after `import 'reflect-metadata'`. An app made from the preset has it as `src/boot.test.ts`.

## What it does

In order, and it stops at the first failure with the error the app would raise:

1. Calls `start()`: the artifact index, the stereotype bindings, the features, `bindContext()`.
2. Resolves every binding of the namespaces `services`, `repositories`, `datasources`, `components` and `configurations`, collects every failure and throws once. The message names each binding that failed and the key or class it needed. Only the classes that `artifacts()`, `features()`, `bindingList()` or `bindContext()` register are bound: a stereotype alone registers nothing. A registered class that needs a binding this application lacks fails here, unless it is gated with `when` or injects it with `isOptional: true` (see [Auto-boot](../guides/core-concepts/auto-boot)).
3. Resolves what `ArdorApplication` resolves on mount: the data provider, the auth provider (only when `AUTH_PROVIDER_OPTIONS` is `{ use: true }`) and the i18n provider, through the same function the component calls.
4. Reads and mounts the features, and loads the features' messages of every locale the i18n provider offers, or its current locale when it lists none, and of the fallback locale (`Feature.verifyMessages`), so a key two features define, or a feature loader that fails, fails here in any language. The provider's locale is not switched. `fetch` is blocked, so a loader that downloads its messages fails here: limit the check with `locale` to a language whose loader does not.

`fetch` is replaced for the run by a function that rejects, so nothing leaves the process, and put back afterwards. The helper returns the application it started.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `skipBindings` | `Array<TClass \| string>` | `undefined` | Bindings left unresolved: a class, a class name or a binding key. |
| `locale` | `string` | every offered locale and the fallback locale | Check this one locale only. |
| `allowEmpty` | `boolean` | `false` | When `false`, rejects an application with no checked binding (a matched `skipBindings` entry counts) and no feature. The artifact index is usually empty then. |

`skipBindings` takes an exact class, a class name or a binding key, among the five namespaces of step 2. A skip that matches no binding rejects, so a typo does not skip silently.

`skipBindings` applies to step 2 only. Step 3 builds the data and i18n providers, and the auth provider when sign-in is on, so a provider that cannot be built fails the check even when you name its key, and the key, outside the five namespaces, rejects as a skip that matched nothing. An application that never signs in, such as a guest app, binds `AUTH_PROVIDER_OPTIONS` as `{ use: false }` or leaves it unbound, and step 3 builds no auth provider (see [Authentication (No Sign-In)](../guides/core-concepts/providers#authentication-no-sign-in)).

The first argument is an instance or a function that returns one. Pass a function: a failed start leaves a half-started instance, and the same instance cannot be passed twice.

## What it cannot catch

- Anything that fails only in a real browser: CSS, layout, the router, a page's own rendering.
- A request a service makes with its own transport, or a socket it opens when it is built. Name such a binding in `skipBindings`.
- A wrong API url, a server that is down, an expired token: nothing here reaches the network.

## A signed-in session needs no fake auth service

`DefaultAuthService` keeps the session in `localStorage`, so install a `FakeStorage` and use the real service. `install` returns the function that puts the storage back.

```ts
import { DefaultAuthService } from '@venizia/ardor';
import { FakeStorage } from '@venizia/ardor/testing';

export const restore = new FakeStorage().install();

new DefaultAuthService().saveAuth({ userId: '1', token: { value: 'test-token', type: 'Bearer' } });
// run the code under test, then call restore()
```

## Fake the browser APIs your code reads

happy-dom and some other test hosts have a `ResizeObserver` or `IntersectionObserver` whose `observe()` does nothing, no `matchMedia`, a `localStorage` that never fails and a `navigator.clipboard` that does not exist. ARDOR's hooks and helpers read all of them, so the same entry holds a fake of each. Each `install` returns a function that puts back what was there; call it in `afterEach`.

```ts
import {
  FakeClipboard,
  FakeIntersectionObserver,
  FakeMatchMedia,
  FakeResizeObserver,
  FakeStorage,
} from '@venizia/ardor/testing';

declare const element: Element; // an element the component under test observes

const restore = [
  FakeResizeObserver.install(),
  FakeIntersectionObserver.install(),
  FakeMatchMedia.install(),
  new FakeStorage().install(),
  new FakeClipboard().install(),
];

// render the component, then:
FakeResizeObserver.flush({ element, width: 320, height: 200 });

FakeIntersectionObserver.flush({ element, isIntersecting: true });

FakeMatchMedia.set({ query: '(min-width: 600px)', matches: true });

restore.forEach((undo) => {
  return undo();
});
```

The same classes are in `@venizia/ardor-kernel/testing`, for a project that uses the kernel without the umbrella. They need no DOM of their own.

### FakeResizeObserver and FakeIntersectionObserver

- **`install()`** puts the fake on `globalThis` and forgets the observers of an earlier install, so install once per test. It also puts the fake on `window` where that is another object (happy-dom), and the restore function puts both back.
- **`all`** lists the observers the code created. Each has its `callback`, `targets` (the elements observed now), `isDisconnected` and `options`. For `FakeResizeObserver`, `options` has an entry per `observe` call, and an `unobserved` list.
- **`flush`** calls every observer of `element` at once. `FakeResizeObserver.flush({ element, width, height })` sends one entry whose content box and border box have that size. `FakeIntersectionObserver.flush({ element, isIntersecting, ratio })` sends one entry, with `ratio` 1 or 0 by `isIntersecting` unless you give it.
- **Skipped by `flush`:** an element nobody observes, an element that was unobserved, and a disconnected observer. For an entry of your own, call `FakeResizeObserver.all[0].callback`.
- **`FakeIntersectionObserver.settle({ isIntersecting?, ratio? })`** is the first report of a browser, which it sends for every newly observed element. Each live observer is called once per element it has not reported on, and the element is not intersecting unless you say so. `flush` counts as a report, and an element observed again is reported again.
- **`FakeIntersectionObserver.live()`** lists the observers that are not disconnected, and `FakeIntersectionObserver.created` counts the ones made since the last `install`.
- **Animation frames are yours.** `useElementSize` and `useResizeEffect` apply a size on the next animation frame. `useResizeEffect` with `beforePaint: true` calls inside the observer callback, with no frame. The test runs its frames with a fake `requestAnimationFrame` or its runner's timers, inside `act`.

### FakeMatchMedia

- **`install()`** replaces `matchMedia` with a function that returns one list per query. A list is `false` until `FakeMatchMedia.set({ query, matches })` sets it, which also tells the listeners with a `change` event.
- **`FakeMatchMedia.queries`** holds the queries the code asked about, so `size === 0` shows that it never asked.
- **`FakeMatchMedia.of(query).listenerCount`** counts the `change` listeners of a query, so a test can assert a subscribe and an unsubscribe.

### FakeStorage

`new FakeStorage()` is a `Storage` that keeps its keys as own properties, as the real one does. `storage.install()` makes it `localStorage`, and `storage.install('session')` makes it `sessionStorage`. `writes` lists the values it accepted.

Each way to fail has its own switch. Flip them at any time to see the code recover.

| Switch | What throws |
|---|---|
| `failReads = true` | `getItem` throws `SecurityError` |
| `failListing = true` | `key` and `length` throw `SecurityError` |
| `failWrites = true` | `setItem` and `clear` throw `QuotaExceededError`, `removeItem` throws `SecurityError` |

A key named like a member of the fake (`getItem`, `length`, `writes`, `failWrites` and the rest) would shadow it, so `setItem` throws a `TypeError` for it, where the real `Storage` accepts it.

### FakeClipboard

`new FakeClipboard()` replaces `navigator.clipboard` with one that keeps the text. `written` lists every `writeText`, and `text` is what `readText` returns. `writeText` also replaces `text`. `isDenied = true` makes both reject with `NotAllowedError`. To test a missing clipboard, or one that throws before it returns a promise, replace `navigator.clipboard` yourself.
