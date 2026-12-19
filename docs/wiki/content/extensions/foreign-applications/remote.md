---
title: Build a remote
description: Build an app that a host can load, with its Vite build, scoped CSS and support for other frameworks.
---

# Build a remote

A remote exposes one module. Its default export is a provider that the host calls to render and destroy the app. `ForeignApplication.fromArdor` builds that provider for an ARDOR app, and `ForeignApplication.from` for any other app. A remote built with the Module Federation bridge works too.

## The smallest remote

`fromArdor` starts your application, calls `render`, and stops the application when the host destroys the remote:

```ts
import type { AbstractArdorApplication } from '@venizia/ardor';
import { ForeignApplication } from '@venizia/ardor/remote';

declare function createApplication(): AbstractArdorApplication;

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  contractVersion: '1',
  createApplication,
  render: ({ container }) => {
    container.textContent = 'Inventory';

    return () => {
      container.replaceChildren();
    };
  },
});
```

`render` receives `container`, `portalContainer`, `basePath`, `props` and `ipc`, the remote's end of the [channel](./ipc) (absent when the host opens none). It answers the function that removes what it rendered. A `destroy` that runs while the remote is still rendering waits for the render, then unmounts. The `contractVersion` must match the one of the host's list entry.

Each application is its own DI container, and host and remote share one page. An application registers only what its `artifacts()` and `features()` list, so neither binds the other's classes. Both return `[AutoArtifacts]` from `artifacts()` and add `IgnisArtifactsVitePlugin.create()` to their own Vite config.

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

A remote's CSS must not leak into the host. `foreignScope` wraps each stylesheet in native `@scope ([data-foreign-scope="inventory"])` at build time, in dev and in the build. This keeps styles apart; it is not a security boundary. `name` follows the rule for list names. The plugin needs `postcss`, a peer you install.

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
- `@scope` needs a browser that supports it.

## Stylesheets and portals

`ForeignApplication` attaches the stylesheets when the remote mounts. You write no code for it.

- It adds one `<link>` per stylesheet of the build. Every mount of the same remote shares it, and the last unmount removes it. The `<link>` that Vite's preload helper adds is never removed, and it does not grow over mounts. In `vite dev` the CSS arrives as scoped `<style>` tags that ARDOR does not manage.
- It creates a mount element inside `container` and a portal container at the end of `<body>`, gives both `data-foreign-scope`, and copies the `class` and `data-*` attributes of `<html>` onto them, so `:root.dark`, `html.dark` and `.dark` rules keep matching.
- Render menus, dialogs and tooltips into `portalContainer`.
- A stylesheet that cannot load rejects the mount with `foreign.stylesheet_unreadable` and leaves no `<link>`.

## A remote in another framework

A remote needs no React. `ForeignApplication.from` takes a `create` function that answers an application. Extend `AbstractForeignApplication` and write two methods: `doMount` renders your framework into `mountElement`, and `doUnmount` calls its own unmount.

```ts
import {
  AbstractForeignApplication,
  ForeignApplication,
  type IForeignDoMountOptions,
} from '@venizia/ardor/remote';

// Stands for your framework: it renders into an element and answers the function that removes it.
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
  contractVersion: '1',
  create: (opts) => {
    return new WidgetApplication(opts);
  },
});
```

The build is the same as above, plus your framework's Vite plugin. `doUnmount` must remove everything the app added outside its elements: a `window` listener that is never removed stays for every mount. `ipc` gives `invoke`, `listen`, `emit`, `bind` and `handle` with no hook or provider, see [Channel](./ipc#serve-commands-in-the-remote). The examples `foreign-vue-remote`, `foreign-svelte-remote` and `foreign-preact-remote` do this. A framework that cannot be federated, such as the Next.js App Router, goes in a [frame](./frames): see `examples/foreign-next-app`.

## Limits

- `ForeignApplication.fromBridge` is not built.
- A plain CSS set for browsers without `@scope` is not built.
