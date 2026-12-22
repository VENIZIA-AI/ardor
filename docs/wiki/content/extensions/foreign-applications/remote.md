---
title: Build a remote
description: Build an app that a host can load, with its Vite build, scoped CSS and support for other frameworks.
---

# Build a remote

A remote exposes one module whose default export is a factory returning `{ render, destroy }`. `ForeignApplication.fromArdor` builds it for an ARDOR app, and `ForeignApplication.from` builds it for any other app. Remotes built with the Module Federation bridge work too.

## The smallest remote

Save this entry as `src/expose.ts`. `fromArdor` starts your application and calls `render`. When the host destroys the remote, it calls the application's `stop()` if it has one. `expose` must equal the key under `exposes` in the Vite config below.

```tsx
import type { AbstractArdorApplication } from '@venizia/ardor';
import { ForeignApplication, IPCContract } from '@venizia/ardor/remote';
import { ForeignReact } from '@venizia/ardor/remote/react';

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
  render: ForeignReact.render({
    component: () => <p>Inventory</p>,
  }),
});
```

For React remotes, `ForeignReact.render({ component })` (from `@venizia/ardor/remote/react`) mounts `component` with `createRoot`, wraps it in `IPCChannelProvider` with the host's [channel](./ipc), passes `{ application, portalContainer, basePath, navigation, ipc, props }` (`navigation` is the shell's route, see [Keep the routes in step](./routes); `ipc` is the raw channel for `ForeignTunnel.open`; absent when the host opens none), and unmounts it on destroy (so you return nothing). A custom `render` receives `{ application, container, portalContainer, basePath, navigation, props, ipc }` (`ipc` is absent when the host opens none) and returns a function that removes what it rendered; if the host destroys the remote while `render` still runs, the removal waits for `render` to finish. After `destroy` or a failed `render`, the host also empties `container` with `replaceChildren()`. With `contract`, the provider carries the contract (with its version in `contract.version`) and the host reads it before render; without one, the host has no contract for the remote (and rejects the mount with `409 foreign.contract_mismatch` if the list entry sets `contractVersion`).

| Option | Default | Meaning |
|---|---|---|
| `name` | required | The federation name of this remote, as in its Vite config. It also names the CSS scope. |
| `expose` | required | The key of this module under `exposes` in the Vite config. |
| `contract` | none | The remote's `IIPCContract`: the provider carries it, the host reads it before render and compares `contract.version` with its list entry. |
| `canLeave` | none | Returns whether the user may leave, see [the leave check](./leave-check). |
| `tunnel` | none | `ForeignTunnel.serve({ accept, onOpen })` from `@venizia/ardor/remote/tunnel`; needs `contract`. `fromArdor` serves its IPC controllers; `from` serves in `onOpen` with `channel.handle`. Without it, offers answer `403`. |
| `createApplication` | required | `fromArdor` only: makes the ARDOR application. |
| `render` | required | `fromArdor` only: `ForeignReact.render({ component })` for React remotes, or a custom function that renders into `container` and returns the cleanup. |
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
  IPCContract,
} from '@venizia/ardor/remote';

const WidgetContract = IPCContract.define({
  contract: { version: '1', description: 'The widget app.', commands: {}, events: {} },
});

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
  contract: WidgetContract,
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

## Talk to another remote

Import `ForeignTunnel` from `@venizia/ardor/remote/tunnel`:

- **As callee:** pass `tunnel: ForeignTunnel.serve({ accept })` to `ForeignApplication.fromArdor` (its IPC controllers serve every tunnel) or `ForeignTunnel.serve({ accept, onOpen })` to `ForeignApplication.from` (`onOpen` registers handlers with `channel.handle`, each command carrying a `scope`). Both require `contract`; without `tunnel`, offers answer `403 ipc.command_forbidden`.
- **As caller:** call `ForeignTunnel.open({ channel: ipc, to, contract })` to get a typed handle with `invoke` (validates results against `contract`, returning the validated value or rejecting with `422 ipc.invalid`) and `close()`.
- **From a React remote:** under `ForeignReact.render` the component gets the channel as a prop: `component: ({ ipc }) => ...` then `ForeignTunnel.open({ channel: ipc, to, contract })` (check `ipc` first, it is absent when the host opens none).
- **In a framed page:** pass `tunnel: ForeignTunnel.serve({ accept, onOpen })` alongside `contract` to `ForeignFrame.connect` (needs `canFrameTunnel: true` on the shell) to take tunnels, and call `ForeignTunnel.open({ channel, to, contract })` to open them.

See [Tunnels](./ipc#tunnels) for the handshake, scope rules, and error codes.

## Limits

- `ForeignApplication.fromBridge` is not built.
- A fallback stylesheet for browsers without `@scope` is not built.
