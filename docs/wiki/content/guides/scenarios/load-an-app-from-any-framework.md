---
title: Load an app written in any framework
description: Show an app written in Vue, Svelte, Preact, Next.js or plain JavaScript inside an ARDOR host, by Module Federation or in a frame, and see which of them the repository tests.
---

# Load an app written in any framework

**Goal:** show an app that is not written in React inside an ARDOR host, with the channel between them working.

You need an ARDOR host that lists remotes ([Foreign applications](../../extensions/foreign-applications/)). The host does not care what the other app is written in: it only talks to a small contract: a remote name, a contract version and the channel of commands and events.

## What is tested

Only what is in this table has run. Each example has a browser test that runs in Chrome in CI; Firefox and WebKit were run by hand and no job repeats them.

| Framework | How the host loads it | Example | Tested |
| --- | --- | --- | --- |
| Vue 3 | Module Federation, and as a frame | `examples/foreign-vue-remote` | yes |
| Svelte 5 | Module Federation | `examples/foreign-svelte-remote` | yes |
| Preact | Module Federation | `examples/foreign-preact-remote` | yes |
| Next.js (App Router) | A frame | `examples/foreign-next-app` | yes, with `next build` and `next start`; not `next dev` |
| Plain JavaScript | Module Federation | none | no: the snippet below follows the same two calls |
| Any other framework | Either way | none | no |

Edge and Safari on a Mac were not run (the test runner can drive Edge).

## Choose how the host loads it

| | Module Federation | A frame (iframe) |
| --- | --- | --- |
| The app runs | In the host's page | In its own page inside the host |
| Its CSS | Scoped by the `foreignScope` Vite plugin | Cannot reach the host |
| Trust | The host trusts it: same page, same memory | Its own origin keeps it out of the host's memory |
| Its router | Routes under a base path the host gives it; the host owns the address bar | Keeps its route itself and tells the host; the host owns the address bar |
| Needs a Vite build with Module Federation | Yes | No: any page that can run a script |
| Fits | Vue, Svelte, Preact, plain JavaScript | A framework you cannot federate, such as the Next.js App Router |

Take Module Federation first. Take a frame when the app cannot be built as a federated remote or you do not trust it.

## Steps for Module Federation

### 1. Write the application

`AbstractForeignApplication` attaches the stylesheets and makes the mount element. You write two methods: `doMount` renders your app into `opts.mountElement`, and `doUnmount` removes it. Serve the host's commands with `opts.ipc.bind({ command, schema, handler })`, where `schema` is the contract entry, so the args are checked before your handler runs (`handle` has no schema and checks nothing).

Vue 3:

```ts no-check
import { AbstractForeignApplication, type IForeignDoMountOptions } from '@venizia/ardor/remote';
import { type App, createApp } from 'vue';

import Stock from '#src/stock.vue';

export class StockApplication extends AbstractForeignApplication {
  private app: App | undefined;

  protected doMount(opts: IForeignDoMountOptions): Promise<void> {
    this.app = createApp(Stock, { ipc: opts.ipc });
    this.app.mount(opts.mountElement);

    return Promise.resolve();
  }

  protected doUnmount(): Promise<void> {
    this.app?.unmount();
    this.app = undefined;

    return Promise.resolve();
  }
}

// ... the rest of the file
```

Svelte 5 (`mount` and `unmount` come from `svelte`; `unmount` answers a promise):

```ts no-check
import { mount, unmount } from 'svelte';

import Tally from '#src/tally.svelte';

// In the class: the same shape as the Vue one, with a field `instance`.
protected doMount(opts: IForeignDoMountOptions): Promise<void> {
  this.instance = mount(Tally, { target: opts.mountElement, props: { ipc: opts.ipc } });

  return Promise.resolve();
}

protected async doUnmount(): Promise<void> {
  const instance = this.instance;

  this.instance = undefined;

  if (instance) {
    await unmount(instance);
  }
}

// ... the rest of the file
```

Plain JavaScript (not tested):

```ts no-check
private element: HTMLElement | undefined;

protected doMount(opts: IForeignDoMountOptions): Promise<void> {
  const button = document.createElement('button');

  button.textContent = 'Ask the host';
  button.addEventListener('click', () => {
    // Rejects when no channel is open: handle that in real code.
    opts.ipc?.invoke({ command: 'shell.get_auth_token' });
  });
  opts.mountElement.append(button);
  this.element = opts.mountElement;

  return Promise.resolve();
}

protected doUnmount(): Promise<void> {
  this.element?.replaceChildren();
  this.element = undefined;

  return Promise.resolve();
}

// ... the rest of the file
```

For Preact, `render(h(App, { ipc }), element)` mounts and `render(null, element)` unmounts. Remove in `doUnmount` everything the app added outside its own elements: a `window` listener it never removes stays for every show and hide of the remote. The browser tests check this over 100 cycles.

### 2. Expose it

```ts no-check
import { ForeignApplication } from '@venizia/ardor/remote';

export default ForeignApplication.from({
  name: 'stock',
  expose: './application',
  contractVersion: '1',
  create: (opts) => {
    return new StockApplication(opts);
  },
});

// ... the rest of the file
```

### 3. Build it

Add `foreignScope`, your framework's Vite plugin and `federation` with `cssInjection: 'manual'`. The remote's own CSS then lands inside `@scope`, and a `:root` rule becomes `:scope`.

```ts no-check
export default defineConfig({
  base: 'http://localhost:5175/',
  plugins: [
    foreignScope({ name: 'stock' }),
    vue(), // or svelte(); Preact needs no plugin: set oxc.jsx to { runtime: 'automatic', importSource: 'preact' }
    federation({
      name: 'stock',
      manifest: true,
      dts: false,
      shared: {},
      exposes: { './application': { import: './src/expose.ts', cssInjection: 'manual' } },
    }),
  ],
});

// ... the rest of the file
```

The `base` is the remote's own origin, so its chunks load from there and not from the host's page.

### 4. List it in the host

In the host's remotes list (`remotes` in `examples/foreign-host/src/remotes.ts`), with `ForeignFederation` from `@venizia/ardor/federation`:

```ts no-check
ForeignFederation.remote({
  name: 'stock',
  entry: 'http://localhost:5175/mf-manifest.json',
  contractVersion: '1',
});

// ... the rest of the file
```

Add the name to `authorize.remotes` of every command the remote may call, and show it with `ForeignOutlet` from `@venizia/ardor/host`.

## Steps for a frame

The page is an ordinary page of your app. It needs two calls from `@venizia/ardor/remote`:

1. `ForeignFrame.connect({ contractVersion: '1' })` answers the host's handshake and gives the page its end of the channel.
2. `ForeignFrame.syncRoute({ channel, router })` keeps the page's route and the host's history in step. Call it straight after the channel resolves, in the same task: the host sends a deep link as soon as the channel opens, and an event with no handler is dropped.

`router` is an object with `state.location.pathname`, `subscribe` and `navigate`. A react-router router fits as it is. Other routers need a small adapter:

- Vue Router: `state` reads `router.currentRoute.value.path`, `subscribe` is `router.afterEach` (ignore a navigation that ended with a failure) and `navigate` is `router.push`. See `examples/foreign-vue-remote/src/framed.ts`.
- Next.js: the App Router has no `subscribe`, so the page feeds an adapter the pathname of `usePathname` and the `push` of `useRouter`. Next also writes its address bar with `pushState`, which in a frame would add entries to the history the host owns: replace `pushState` with `replaceState` while `ForeignFrame.isFramed()`. Call `connect` once per page, not in every run of an effect: React runs effects twice in development, and a second handshake makes the host close the first channel. See `examples/foreign-next-app/app`.

List the page in the host with `ForeignFrame.remote({ name, url, contractVersion: '1' })` (this `ForeignFrame` comes from `@venizia/ardor/frame`; the page's own `ForeignFrame` comes from `@venizia/ardor/remote`) and show it with `ForeignOutlet`, as for a federated remote. The page must be served from another origin than the host: the host refuses a page on its own origin.

## What you should see

- The remote appears in the host, with its own CSS and none of the host's.
- A button in the remote that calls the host (`ipc.invoke`) shows the host's answer; a host button that calls the remote shows the remote's answer.
- A frame: Back and Forward in the browser move the page through its routes, and a reload opens the path in the address bar.

## Common errors

| What you see | Why | What to do |
| --- | --- | --- |
| `503` or `504 foreign.frame_unreachable` | 503: the page runs outside a frame. 504: the host did not answer in time | Open the page from a host that lists it with `ForeignFrame.remote` |
| `409 foreign.contract_mismatch` | The page and the host name different contract versions | Use the same `contractVersion` |
| A deep link opens the first page | `syncRoute` ran after an `await` that followed `connect` | Call it straight after the channel resolves |
| Back steps through the page's own entries | The framework writes the address bar of the frame | Keep the route in memory, or replace `pushState` as above |
| The remote's text is the host's size | A `:root` rule in a plain stylesheet outside the Vite plugin | Build with `foreignScope` |
