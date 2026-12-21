---
title: Build a remote
description: Build an app that a host can load, with its Vite build, scoped CSS and support for other frameworks.
---

# Build a remote

A remote exposes one module whose default export is a factory returning `{ render, destroy }`. `ForeignApplication.fromArdor` builds it for an ARDOR app, and `ForeignApplication.from` builds it for any other app. Remotes built with the Module Federation bridge work too.

## The smallest remote

Save this entry as `src/expose.ts`. `fromArdor` starts your application and calls `render`. When the host destroys the remote, it calls the application's `stop()` if it has one. `expose` must equal the key under `exposes` in the Vite config below.

```ts
import type { AbstractArdorApplication } from '@venizia/ardor';
import { ForeignApplication, IPCContract } from '@venizia/ardor/remote';

const InventoryContract = IPCContract.define({
  contract: { version: '1', description: 'What the inventory app serves.', commands: {}, events: {} },
});

// Your own factory, such as `() => new MyApplication()`.
declare function createApplication(): AbstractArdorApplication;

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  contract: InventoryContract,
  createApplication,
  render: ({ container }) => {
    container.textContent = 'Inventory';

    return () => {
      container.replaceChildren();
    };
  },
});
```

`render` receives `container`, `portalContainer`, `basePath`, `props` and `ipc`, the remote's end of the [channel](./ipc) (absent when the host opens none). It returns a function that removes what it rendered. If the host destroys the remote while `render` still runs, the removal waits for `render` to finish. If `render` failed, there is nothing to remove. With `contract`, the remote takes its version from `contract.version` (`contractVersion` is ignored) and serves `foreign.describe` with `IPCContract.describe`; without a contract, `contractVersion` must match the host's list entry and `foreign.describe` is not served.

| Option | Default | Meaning |
|---|---|---|
| `name` | required | The federation name of this remote, as in its Vite config. It also names the CSS scope. |
| `expose` | required | The key of this module under `exposes` in the Vite config. |
| `contract` | none | The remote's `IIPCContract`: sets the version (`contract.version`) and serves `foreign.describe`. |
| `contractVersion` | none | The contract version this remote was built for; used only when `contract` is absent. |
| `canLeave` | none | Returns whether the user may leave, see [the leave check](./leave-check). |
| `createApplication` | required | `fromArdor` only: makes the ARDOR application. |
| `render` | required | `fromArdor` only: renders into `container` and returns the function that removes it. |
| `create` | required | `from` only: makes the application object, see [A remote in another framework](#a-remote-in-another-framework). |

Host and remote share one page, so each application keeps its own dependency-injection container and neither overwrites the other's bindings. An application registers only what its `artifacts()` and `features()` methods return. If it lists `AutoArtifacts` (from `@venizia/ignis-boot/auto`, which finds the decorated classes of its own `src`), add `IgnisArtifactsVitePlugin.create()` to the Vite config of both host and remote.

## Build it with Vite

Three things go in the remote's Vite config: the `foreignScope` plugin, the federation plugin, and settings that let the host's page load the remote's files.

```ts
import { federation } from '@module-federation/vite';
import { foreignScope } from '@venizia/ardor/vite';
import { defineConfig } from 'vite';

const ORIGIN = 'http://localhost:5174';

export default defineConfig({
  base: `${ORIGIN}/`,
  server: { port: 5174, origin: ORIGIN, cors: true },
  preview: { port: 5174, cors: true },
  plugins: [
    foreignScope({ name: 'inventory' }),
    federation({
      name: 'inventory',
      manifest: true,
      exposes: { './application': { import: './src/expose.ts', cssInjection: 'manual' } },
    }),
  ],
});
```

| Setting | Why |
|---|---|
| `base` | An absolute URL, so a chunk loads from the remote and not from the host's page. |
| `server.origin` | The same origin, so the dev server writes absolute URLs for its assets. |
| `server.cors`, `preview.cors` | `true`, so the host's page may fetch the manifest and the chunks. |
| `manifest: true` | The host reads `mf-manifest.json`. |
| `cssInjection: 'manual'` | The CSS stays in files, so ARDOR can attach it. |

Leave `filename` out. `@module-federation/vite` then names the entry `remoteEntry-[hash]`, and the hash changes when the output changes. The ARDOR plugin cannot set these federation options for you.

### Write `foreign-contract.json`

Add `foreignContract({ contract })` from `@venizia/ardor/vite` to emit `foreign-contract.json` into the build output: `IPCContract.describe` of the contract without `callers` (the file is served at the deployed URL). It runs when the plugin is created, so a blank description fails the Vite config immediately.

- Keep the contract file pure (schemas and constants only, no app code) because the Vite config imports it.
- Build only: there is no dev-server route and no `fileName` option.

```ts file=src/contract.ts
import { IPCContract } from '@venizia/ardor/remote';

export const InventoryContract = IPCContract.define({
  contract: { version: '1', description: 'What the inventory app serves.', commands: {}, events: {} },
});
```

```ts
import { foreignContract, foreignScope } from '@venizia/ardor/vite';
import { defineConfig } from 'vite';
import { InventoryContract } from './src/contract';

export default defineConfig({
  plugins: [foreignScope({ name: 'inventory' }), foreignContract({ contract: InventoryContract })],
});
```

## Scope the remote's CSS

A remote's CSS must not leak into the host. `foreignScope` wraps each stylesheet in native `@scope ([data-foreign-scope="inventory"])` at build time, in dev and in the build. This keeps styles apart; it is not a security boundary. `name` follows the [list name rules](./host#list-the-remotes). The plugin needs `postcss`, a peer dependency you install.

| It does | Detail |
|---|---|
| Wraps stylesheets | A stylesheet that already holds this `@scope` is left alone; one with another `@scope` is wrapped like any other. |
| Rewrites roots | `:root`, `:host`, `html` and `body` become `:scope`; `html body` folds into one. |
| Renames keyframes | `@keyframes x` becomes `inventory__x`, with its uses in the same file. |
| Keeps outside | `@charset`, `@import`, `@font-face`, `@property`, `@namespace`, `@page`, `@keyframes`, `@layer a, b;` |

Keep a keyframes and the animations that use it in one file: a use in another file keeps the plain name and no longer finds it. A remote that does not use the ARDOR plugin (a Vue or React app) takes the same step as a PostCSS plugin, `foreignScopeCss({ name })` from `@venizia/ardor/vite`, in its `postcss.config`.

What to plan for:

- The host's CSS still reaches the remote for any property the remote does not set. `@scope` fences only the remote's own rules.
- Every build of a remote with one name uses the same scope attribute. A new build restyles older instances that are still alive.
- The remote's own page, opened without a host, needs `data-foreign-scope="inventory"` on `<html>` or its root element to be styled.
- A browser without CSS `@scope` support drops the whole `@scope` block, so the remote shows without its styles. There is no fallback stylesheet yet, see [Limits](#limits).

## Stylesheets and portals

`ForeignApplication` attaches the stylesheets when the remote mounts. You write no code for it.

- It adds one `<link>` per stylesheet of the build. Mounts of the same remote and expose share it, and the last unmount removes it. A `<link>` that Vite's preload helper adds stays in the DOM, but remounts do not duplicate it. In `vite dev` the CSS arrives as scoped `<style>` tags that ARDOR does not manage.
- It creates a mount element inside `container` and a portal container at the end of `<body>`, and gives both `data-foreign-scope`.
- It copies the `class` and `data-*` attributes of `<html>` onto both, and keeps them in step, so `:root.dark`, `html.dark` and `.dark` rules keep matching.
- Render menus, dialogs and tooltips into `portalContainer`.
- A stylesheet that cannot load rejects the mount with `foreign.stylesheet_unreadable` and leaves no `<link>`.

## A remote in another framework

A remote needs no React. `ForeignApplication.from` takes a `create` function that returns an application. Extend `AbstractForeignApplication` and write two methods: `doMount` renders your framework into `mountElement`, and `doUnmount` removes what it rendered.

```ts
import {
  AbstractForeignApplication,
  ForeignApplication,
  type IForeignDoMountOptions,
} from '@venizia/ardor/remote';

// Stands for your framework: it renders into an element and returns an object that removes it.
const startApp = (element: HTMLElement): { unmount(): void } => {
  element.textContent = 'Widget';

  return {
    unmount: () => {
      element.replaceChildren();
    },
  };
};

class WidgetApplication extends AbstractForeignApplication {
  private running: { unmount(): void } | undefined;

  protected doMount(opts: IForeignDoMountOptions): Promise<void> {
    this.running = startApp(opts.mountElement);

    return Promise.resolve();
  }

  protected doUnmount(): Promise<void> {
    this.running?.unmount();
    this.running = undefined;

    return Promise.resolve();
  }
}

export default ForeignApplication.from({
  name: 'widget',
  expose: './application',
  contractVersion: '1', // or pass `contract` instead
  create: (opts) => {
    return new WidgetApplication(opts);
  },
});
```

- The build is the same as above, plus your framework's Vite plugin.
- `doUnmount` must remove everything the app added outside its elements. A `window` listener that is never removed stays for every mount.
- `opts.ipc` in `doMount` gives `invoke`, `listen`, `emit`, `bind` and `handle` with no hook or provider, see [Channel](./ipc#serve-commands-in-the-remote).
- A framework that cannot be federated, such as the Next.js App Router, goes in a [frame](./frames).
- Runnable examples in the repository: `foreign-vue-remote`, `foreign-svelte-remote`, `foreign-preact-remote` and `foreign-next-app`.

## Limits

- `ForeignApplication.fromBridge` is not built.
- A fallback stylesheet for browsers without `@scope` is not built.
