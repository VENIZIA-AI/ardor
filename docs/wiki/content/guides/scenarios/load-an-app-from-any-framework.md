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
| Plain JavaScript | Module Federation | none | no: it uses the same two calls |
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

### Install what a remote needs

A remote is a Vite project with your framework. Install ARDOR and its IGNIS packages from the `next` tag while `latest` is the older release, the Vite pieces, and the plugin of your framework:

```bash
bun add @venizia/ardor@next @venizia/ignis-helpers@next @venizia/ignis-inversion@next
bun add -d vite @module-federation/vite postcss @vitejs/plugin-vue
```

Use `@sveltejs/vite-plugin-svelte` instead of `@vitejs/plugin-vue` for Svelte. Preact needs no plugin. `foreignScope` needs `postcss`, an optional peer of `@venizia/ardor`.

### 1. Write the application

Save it as `src/application.ts`. `AbstractForeignApplication` attaches the stylesheets and makes the mount element. You write two methods: `doMount` renders your app into `opts.mountElement`, and `doUnmount` removes it.

Serve the host's commands with `opts.ipc?.bind({ command, schema, handler })`, where `schema` is the contract entry, so the args are checked before your handler runs (`handle` has no schema and checks nothing). `opts.ipc` is absent when the host opens no channel. `args` arrives as `unknown`: narrow it in the handler.

Vue 3:

```ts no-check
// ... './stock.vue' is your Vue component.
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
```

Svelte 5 (`mount` and `unmount` come from `svelte`; `unmount` returns a promise):

```ts no-check
// ... './tally.svelte' is your Svelte component.
import { AbstractForeignApplication, type IForeignDoMountOptions } from '@venizia/ardor/remote';
import { mount, unmount } from 'svelte';

import Tally from '#src/tally.svelte';

export class TallyApplication extends AbstractForeignApplication {
  private instance: ReturnType<typeof mount> | undefined;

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
}
```

For Preact, `render(h(App, { ipc }), element)` mounts and `render(null, element)` unmounts. For another framework, call its mount in `doMount` and its unmount in `doUnmount`. Remove in `doUnmount` everything the app added outside its own elements: a `window` listener it never removes stays for every show and hide of the remote. The browser tests check this over 100 cycles.

### 2. Expose it

Save it as `src/expose.ts`:

```ts no-check
// ... StockApplication is the class of step 1.
import { ForeignApplication } from '@venizia/ardor/remote';

import { StockApplication } from '#src/application';

export default ForeignApplication.from({
  name: 'stock',
  expose: './application',
  contractVersion: '1',
  create: (opts) => {
    return new StockApplication(opts);
  },
});
```

### 3. Build it

Save it as `vite.config.ts`. It adds `foreignScope`, your framework's Vite plugin and `federation` with `cssInjection: 'manual'`. The remote's own CSS then lands inside `@scope`, and a `:root` rule becomes `:scope`.

```ts no-check
// ... the imports need vite, @module-federation/vite and your framework's plugin installed.
import { federation } from '@module-federation/vite';
import { foreignScope } from '@venizia/ardor/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const PORT = 5175;

// Chunks load from the remote's origin, not the host's page: the base is absolute.
const ORIGIN = `http://localhost:${PORT}`;

export default defineConfig({
  base: `${ORIGIN}/`,
  server: { port: PORT, strictPort: true, origin: ORIGIN, cors: true },
  preview: { port: PORT, strictPort: true, cors: true },
  build: { target: 'esnext' },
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
```

`cors: true` lets the host's origin fetch `mf-manifest.json` and the chunks, and `build.target: 'esnext'` is needed by Module Federation.

### 4. List it in the host

The host registers `IPCComponent` and `ForeignComponent` and renders its outlets inside `ForeignHostProvider`: see [Load remotes in a host](../../extensions/foreign-applications/host). Then list the remote, with `ForeignFederation` from `@venizia/ardor/federation`:

```ts no-check
// ... one entry of the list the host gives to ForeignComponent.
ForeignFederation.remote({
  name: 'stock',
  entry: 'http://localhost:5175/mf-manifest.json',
  contractVersion: '1',
});
```

Grant the remote the scope of every command it may call (an `IPCGrantRules` rule with its list name as `from`), and show it with `ForeignOutlet` from `@venizia/ardor/host`.

## Steps for a frame

The page is an ordinary page of your app. It needs two calls from `@venizia/ardor/remote`: `ForeignFrame.connect` replies to the host's handshake and gives the page its end of the channel, and `ForeignFrame.syncRoute` keeps the page's route and the host's history in step.

```ts no-check
// ... router is described below.
import { ForeignFrame } from '@venizia/ardor/remote';

const channel = await ForeignFrame.connect({ contractVersion: '1' });

// Keep the returned function: calling it stops the sync.
const stopSync = ForeignFrame.syncRoute({ channel, router });
```

`syncRoute` sends `READY`, and the host replies with `NAVIGATE` when the address bar holds a deep link, so you may call it after an `await`. `router` is an object with `state.location.pathname`, `subscribe` (which returns a function that unsubscribes) and `navigate`. A react-router router fits as it is. Other routers need a small adapter:

- **Vue Router:** Create it with `history: createMemoryHistory()`, because the host owns the address bar. `state` reads `router.currentRoute.value.path`, `subscribe` is `router.afterEach` (ignore a navigation that ended with a failure) and `navigate` is `router.push`. See `examples/foreign-vue-remote/src/framed.ts`.
- **Next.js:** The App Router has no `subscribe`, so the page feeds an adapter the pathname of `usePathname` and the `push` of `useRouter`. Next also writes its address bar with `pushState`, which in a frame would add entries to the history the host owns: replace `pushState` with `replaceState` while `ForeignFrame.isFramed()`. Call `connect` once per page, not in every run of an effect: React runs effects twice in development, and a second handshake makes the host close the first channel. See `examples/foreign-next-app/app`.

List the page in the host with `ForeignFrame.remote({ name, url, contractVersion: '1' })` (this `ForeignFrame` comes from `@venizia/ardor/frame`; the page's own `ForeignFrame` comes from `@venizia/ardor/remote`) and show it with `ForeignOutlet`, as for a federated remote. The page must be served from another origin than the host: the host refuses a page on its own origin. More is in [Run an app in an iframe](../../extensions/foreign-applications/frames).

## Let two remotes talk

To let a `shop` remote call a scoped command on an `inventory` remote directly, define the contract with a `scope`, turn tunnels and grants on in the shell, serve tunnels on `inventory`, and open one from `shop`:

```ts file=tunnel-contract.ts
import { IPCContract } from '@venizia/ardor/host';
import { z } from 'zod';

export const InventoryContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'What the inventory remote serves.',
    commands: {
      COUNT: {
        command: 'inventory.count',
        description: 'Counts stock for a sku.',
        scope: { values: ['inventory.read'] },
        request: { args: z.object({ sku: z.string() }) },
        response: { schema: z.object({ count: z.number() }) },
      },
    },
    events: {},
  },
});
```

```tsx
import { type AbstractArdorApplication, IPCComponent, IPCGrantRules } from '@venizia/ardor';
import { ForeignApplication, type IForeignDoMountOptions } from '@venizia/ardor/remote';
import { ForeignReact } from '@venizia/ardor/remote/react';
import { ForeignTunnel } from '@venizia/ardor/remote/tunnel';
import { IPCTunnels } from '@venizia/ardor/tunnel';
import { InventoryContract } from './tunnel-contract';

declare const application: AbstractArdorApplication;
declare function createApplication(): AbstractArdorApplication;

// Shell: enable tunnels and grant shop access to inventory.read.
application.component(IPCComponent, {
  options: {
    grants: new IPCGrantRules({
      rules: [{ from: 'shop', to: 'inventory', scope: ['inventory.read'] }],
    }),
    tunnel: IPCTunnels.with(),
  },
});

// Callee (inventory): IPC controllers serve tunnel calls automatically.
export const inventoryRemote = ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  contract: InventoryContract,
  tunnel: ForeignTunnel.serve(),
  createApplication,
  render: ForeignReact.render({
    component: () => <span>Inventory</span>,
  }),
});

// Caller (shop): open, invoke (result is schema-checked), and close when done.
export const countFromShop = async (ipc: NonNullable<IForeignDoMountOptions['ipc']>) => {
  const handle = await ForeignTunnel.open({ channel: ipc, to: 'inventory', contract: InventoryContract });
  const result = await handle.invoke({ command: InventoryContract.commands.COUNT.command, args: { sku: 'A1' } });
  handle.close();

  return result;
};
```

A non-React remote keeps its own `doMount`/`doUnmount`, and the host still empties its container on unmount.

## What you should see

- The remote appears in the host, with its own CSS and none of the host's.
- A button in the remote that calls the host (`ipc.invoke`) shows the host's reply; a host button that calls the remote shows the remote's reply.
- A frame: Back and Forward in the browser move the page through its routes, and a reload opens the path in the address bar.

## Common errors

| What you see | Why | What to do |
| --- | --- | --- |
| `503`, `504` or `502 foreign.frame_unreachable` | 503: the page runs outside a frame. 504: the host did not reply in time (a heartbeat timeout or `loading: 'lazy'` also gives 504). 502: the host could not hand the channel to the frame | Open the page from a host that lists it with `ForeignFrame.remote`. All codes are in the [reference](../../extensions/foreign-applications/reference#error-codes) |
| `409 foreign.contract_mismatch` | The page and the host name different contract versions | Use the same `contractVersion` |
| A deep link opens the first page | The page listens for `NAVIGATE` by hand and never sends `READY` | Send `READY` once the page listens, or use `syncRoute` |
| Back steps through the page's own entries | The framework writes the address bar of the frame | Keep the route in memory, or replace `pushState` as above |
| The remote's text is the host's size | A `:root` rule in a plain stylesheet outside the Vite plugin | Build with `foreignScope` |
