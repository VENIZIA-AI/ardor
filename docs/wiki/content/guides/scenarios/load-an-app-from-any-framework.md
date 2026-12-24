---
title: Load an app written in any framework
description: Show an app written in Vue, Svelte, Preact, Next.js or plain JavaScript inside an ARDOR host, by Module Federation or in a frame, and see which of them the repository tests.
---

# Load an app written in any framework

You need an ARDOR host that lists remotes ([Foreign applications](../../extensions/foreign-applications/)). The host only talks to a remote name, a contract, and a channel of commands and events.

## What is tested

Browser tests run in Chrome in CI; Firefox and WebKit were run by hand only. Edge and Safari on macOS were not run.

| Framework | Mode | Example | Tested |
| --- | --- | --- | --- |
| Vue 3 | Module Federation, and frame | `examples/foreign-vue-remote` | yes |
| Svelte 5 | Module Federation | `examples/foreign-svelte-remote` | yes |
| Preact | Module Federation | `examples/foreign-preact-remote` | yes |
| Next.js (App Router) | Frame | `examples/foreign-next-app` | yes (`next build` + `next start`, not `next dev`) |
| Plain JS / other | Either | none | no |

Take Module Federation first when the app uses Vite and you trust it in the host's page and memory. Take a frame (iframe) when it cannot be federated or needs origin isolation. See [Foreign applications](../../extensions/foreign-applications/) for how trust decides between them.

## Module Federation

Install the remote packages and your framework's Vite plugin (`@sveltejs/vite-plugin-svelte` for Svelte; Preact needs none). `foreignScope` needs `postcss`, an optional peer of `@venizia/ardor`.

```bash
bun add @venizia/ardor@next @venizia/ignis-helpers@next @venizia/ignis-inversion@next
bun add -d vite @module-federation/vite postcss @vitejs/plugin-vue
```

### 1. Write the application

Extend `AbstractForeignApplication` in `src/application.ts`. It attaches stylesheets and creates `opts.mountElement`; implement `doMount` and `doUnmount`.

Serve host commands with `opts.ipc?.bind({ command, schema, handler })`, which validates `args` against the contract entry (`handle` has no schema and checks nothing). `opts.ipc` is absent when the host opens no channel, and `args` arrives as `unknown`: narrow it in the handler.

Vue 3:

```ts no-check
// ... './stock.vue' is your Vue component.
import Stock from '#src/stock.vue';
import { AbstractForeignApplication, type IForeignDoMountOptions } from '@venizia/ardor/remote';
import { type App, createApp } from 'vue';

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
```

Other frameworks differ only in `doMount` and `doUnmount`:

- **Svelte 5:** call `mount(Tally, { target: opts.mountElement, props: { ipc: opts.ipc } })`, and `await unmount(instance)` in `doUnmount` (it returns a promise).
- **Preact:** call `render(h(App, { ipc: opts.ipc }), opts.mountElement)` and `render(null, opts.mountElement)`.

> [!WARNING]
> Remove in `doUnmount` every listener added outside the mount element (such as `window` listeners). Otherwise each mount leaks another listener.

### 2. Expose it

Create `src/expose.ts`. Pass the shared `contract` (`IIPCContract`); `ForeignApplication.from` sends its `version` to the host and does not take a `contractVersion` option.

```ts no-check
// ... StockApplication is the class of step 1.
import { StockApplication } from '#src/application';
import { ForeignApplication } from '@venizia/ardor/remote';
// 'foreign-host/contract' is the examples' shared contract module; use your own.
import { InventoryContract } from 'foreign-host/contract';

export default ForeignApplication.from({
  name: 'stock',
  expose: './application',
  contract: InventoryContract,
  create: (opts) => {
    return new StockApplication(opts);
  },
});
```

### 3. Configure Vite

Add `foreignScope`, your framework plugin, and `federation` with `cssInjection: 'manual'` so remote CSS lands inside `@scope` and `:root` becomes `:scope`. `cors: true` lets the host fetch `mf-manifest.json` and chunks; `build.target: 'esnext'` is required by Module Federation.

```ts no-check
// ... needs vite, @module-federation/vite and your framework's plugin installed.
import { federation } from '@module-federation/vite';
import { foreignScope } from '@venizia/ardor/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const PORT = 5175;
const ORIGIN = `http://localhost:${PORT}`;

export default defineConfig({
  base: `${ORIGIN}/`,
  server: { port: PORT, strictPort: true, origin: ORIGIN, cors: true },
  preview: { port: PORT, strictPort: true, cors: true },
  build: { target: 'esnext' },
  plugins: [
    foreignScope({ name: 'stock' }),
    vue(), // or svelte(); for Preact set oxc.jsx to { runtime: 'automatic', importSource: 'preact' }
    federation({
      name: 'stock',
      manifest: true,
      dts: false,
      shared: {},
      exposes: { './application': { import: './src/expose.ts', cssInjection: 'manual' } },
    }),
  ],
});
```

### 4. Register it in the host

Register `IPCComponent`, `ForeignComponent`, and `ForeignHostProvider` as shown in [Load remotes in a host](../../extensions/foreign-applications/host), then add the remote:

```ts no-check
// ... one entry of the list the host gives to ForeignComponent.
import { ForeignFederation } from '@venizia/ardor/federation';

ForeignFederation.remote({
  name: 'stock',
  entry: 'http://localhost:5175/mf-manifest.json',
  contractVersion: '1',
});
```

Grant the remote every command scope it may call via `IPCGrantRules` (with its list name as `from`), and render it with `ForeignOutlet` from `@venizia/ardor/host`.

## Frame (iframe)

A framed page needs two calls from `@venizia/ardor/remote`: `ForeignFrame.connect` (takes `contract?: IIPCContract`, not `contractVersion`) and `ForeignFrame.syncRoute`:

```ts no-check
// ... router is described below.
import { ForeignFrame } from '@venizia/ardor/remote';
import { InventoryContract } from 'foreign-host/contract';

const channel = await ForeignFrame.connect({ contract: InventoryContract });
const stopSync = ForeignFrame.syncRoute({ channel, router });
```

`syncRoute` sends `READY` after subscribing, so the host replies with `NAVIGATE` for deep links even after an `await`. `router` needs `state.location.pathname`, `subscribe` (returning an unsubscribe function), and `navigate`.

- **Vue Router:** use `history: createMemoryHistory()` (the host owns the address bar), read `router.currentRoute.value.path`, subscribe with `router.afterEach` (skip failed navigations), and navigate with `router.push`. See `examples/foreign-vue-remote/src/framed.ts`.
- **Next.js App Router:** feed `usePathname` and `router.push` into an adapter. Replace `history.pushState` with `replaceState` while `ForeignFrame.isFramed()` so Next does not pollute the host's history. Call `connect` once per page, not per effect run: React runs effects twice in development, and a second handshake closes the first channel. See `examples/foreign-next-app/app`.

> [!WARNING]
> Serve the framed page from a different origin than the host. `ForeignFrame.remote` refuses a URL on the host's own origin because a same-origin frame escapes the sandbox. Set `Content-Security-Policy: frame-ancestors <host-origin>` on the framed page.

List it in the host with `ForeignFrame.remote({ name, url, contractVersion: '1' })` from `@venizia/ardor/frame`. See [Frame options](../../extensions/foreign-applications/frame-options) for sandbox and heartbeat options.

## Talking between two remotes

To let one remote call scoped commands on another directly, see [Tunnels](../../extensions/foreign-applications/tunnels). A non-React remote keeps its own `doMount` and `doUnmount`, and the host still empties its container on unmount.

## Common errors

| What you see | Why | What to do |
| --- | --- | --- |
| `503 foreign.frame_unreachable` | The page is not in a frame | Open it from a host that lists it with `ForeignFrame.remote` |
| `504 foreign.frame_unreachable` | No connect in time, or no answer to the heartbeat; `loading: 'lazy'` can cause it | Check the page's `url`; see [error codes](../../extensions/foreign-applications/reference#error-codes) |
| `502 foreign.frame_unreachable` | The host could not pass the channel to the page | See [error codes](../../extensions/foreign-applications/reference#error-codes) |
| `409 foreign.contract_mismatch` | Page and host name different contract versions | Align the contract `version` and `contractVersion` |
| Deep link opens the first page | Manual `NAVIGATE` listener never sends `READY` | Send `READY` after subscribing, or use `syncRoute` |
| Back steps through frame-internal entries | Framework writes to the frame's address bar | Use memory history, or replace `pushState` as above |
| Remote text inherits host sizing | `:root` rule outside the Vite plugin | Build with `foreignScope` |
