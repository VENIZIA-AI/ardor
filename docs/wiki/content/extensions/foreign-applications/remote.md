---
title: Turn an app into a remote
description: Let a shell open your app, build it on its own if you want, and keep its CSS to itself.
---

# Turn an app into a remote

A normal app starts by itself when the page loads. A remote does not. It waits until the shell says "draw yourself here", and later "clean up, the user is leaving".

So a remote is your app plus one file that answers those two requests. ARDOR writes the hard part of that file for you:

| Your app is | Use |
|---|---|
| An ARDOR app | `ForeignApplication.fromArdor` |
| Anything else: Vue, Svelte, plain JavaScript | `ForeignApplication.from`, see [Another framework](#a-remote-in-another-framework) |

## The smallest remote

Save this as `src/expose.tsx`:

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

What `fromArdor` does for you:

1. The shell wants the remote: it calls `createApplication` and starts your application.
2. It calls `render`. `ForeignReact.render` draws your component and connects it to the shell.
3. The user leaves: it removes your component and calls your application's `stop()`, if it has one.

You return nothing and clean up nothing yourself.

### What your component receives

| Prop | What it is |
|---|---|
| `application` | Your started ARDOR application |
| `basePath` | The path the shell shows you under, such as `/inventory` |
| `navigation` | The shell's current screen, to [stay in step with it](./routes). Absent when the shell does not share it |
| `portalContainer` | Where to draw menus, dialogs and tooltips, so they keep your styles |
| `ipc` | Your line to the shell; a [hook](./ipc#call-the-host-from-the-remote) is easier. Absent if the shell has none |
| `props` | The extra values the outlet passed |

### Does it need IPCComponent?

Only if other apps call **it**. A remote that only calls the shell needs nothing: it gets a line when it opens. See [who registers what](./index).

## Where to go from here

- **In the same build as the shell?** You are done. Add the remote to the [shell's list](./host#list-the-remotes) with `load: () => import('./inventory/expose')`. Skip the Vite part below: the shell's build already includes your code and your CSS. Nothing fences that CSS, so give your class names a prefix or use CSS modules.
- **Built and deployed on its own?** Read on.

## Build it with Vite

The shell will load your files from another address. Three things make that work: a plugin that shares your module, a plugin that keeps your CSS to yourself, and settings that let the shell's page fetch your files.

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
      exposes: { './application': { import: './src/expose.tsx', cssInjection: 'manual' } },
    }),
  ],
});
```

| Setting | Why it is there |
|---|---|
| `exposes` | The door of your app. The key, `./application`, must be the same as `expose` in `src/expose.tsx`. |
| `base` | A full address, so your files load from your server and not from the shell's. |
| `server.origin` | The same, for the dev server. |
| `server.cors`, `preview.cors` | Let the shell's page fetch your files. |
| `manifest: true` | Writes `mf-manifest.json`, the file the shell reads first. |
| `cssInjection: 'manual'` | Leaves the CSS in files, so ARDOR can add and remove it. |

Do not set `filename`. The plugin then puts a hash in the file name, and a new version gets a new name.

## Scope the remote's CSS

The shell and the remote share one page, so they also share styles. A rule like `h1 { font-size: 40px }` in your remote would change the shell's headings too.

`foreignScope` prevents that. It wraps your CSS, in dev and in the build, so it works only inside your remote. Think of a fence around your garden: your plants stay in. It is about tidiness, not security.

Two things the fence does not do:

- **The shell's CSS still comes in**, for anything you do not style yourself.
- **It does not work in a browser without CSS `@scope`.** Your remote then shows without its styles.

To plan for:

- Install `postcss`. The plugin needs it.
- If you also open the remote on its own, put `data-foreign-scope="inventory"` on `<html>` or your root element. Otherwise your styles match nothing.
- Keep a `@keyframes` and the rules that use it in the same file. The plugin renames both, one file at a time.
- Two versions of the same remote on one page share one fence, so the newer CSS restyles the older one.
- Not using the ARDOR plugin? `foreignScopeCss({ name })` from `@venizia/ardor/vite` does the same in your `postcss.config`.

What it changes in your CSS:

| It does | Detail |
|---|---|
| Wraps stylesheets | A stylesheet that already holds this `@scope` is left alone; one with another `@scope` is wrapped like any other. |
| Rewrites roots | `:root`, `:host`, `html` and `body` become `:scope`; `html body` folds into one. |
| Renames keyframes | `@keyframes x` becomes `inventory__x`, with its uses in the same file. |
| Keeps outside | `@charset`, `@import`, `@font-face`, `@property`, `@namespace`, `@page`, `@keyframes`, `@layer a, b;` |

## Stylesheets and portals

You write no code for this. When the remote opens, `ForeignApplication`:

- adds your stylesheets to the page, and removes them when the last copy of the remote closes;
- creates two elements for you: one to draw in, and `portalContainer` at the end of `<body>` for dialogs and menus;
- copies the `class` and `data-*` attributes of `<html>` to both, and keeps them up to date. So if the shell switches to dark with `<html class="dark">`, your `.dark` rules work too.

If a stylesheet cannot load, the remote does not open and the shell gets `foreign.stylesheet_unreadable`.

In `vite dev` the CSS comes in `<style>` tags that Vite manages, not ARDOR.

## A remote in another framework

A remote does not need React. You write the two answers yourself: `doMount` draws your app, `doUnmount` removes it.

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

- `doUnmount` must remove **everything** you added outside your element. A forgotten `window` listener stays, and you get one more each time the user comes back.
- `opts.ipc` is your line to the shell, with no hook needed, see [Answer calls in the remote](./ipc#serve-commands-in-the-remote).
- The build is the one above, plus your framework's Vite plugin. A file without JSX, like this one, can be `src/expose.ts`; write that name under `exposes`.
- Some frameworks cannot be loaded this way, such as the Next.js App Router. Show those in a [frame](./frames).

Working examples in the repository: `foreign-vue-remote`, `foreign-svelte-remote`, `foreign-preact-remote` and `foreign-next-app`.

## All options

| Option | For | What it does |
|---|---|---|
| `name` | both | The name of the remote. Use the same one in the Vite config and in the shell's list. |
| `expose` | both | The key under `exposes` in the Vite config. |
| `contract` | both | What this remote offers to others, see [Channel](./ipc#define-a-contract). |
| `canLeave` | both | Answers "may the user leave now?", see [Leave check](./leave-check). |
| `tunnel` | both | Lets other remotes call this one directly, see [Tunnels](./tunnels). |
| `createApplication` | `fromArdor` | Makes your ARDOR application. |
| `render` | `fromArdor` | Draws it: `ForeignReact.render({ component })`, or your own function. |
| `create` | `from` | Makes your `AbstractForeignApplication`. |

Your own `render` function receives `{ application, container, portalContainer, basePath, navigation, props, ipc }`. Draw into `container` and return a function that removes what you drew.

## Good to know

- **Each app keeps its own things.** Shell and remote each have their own dependency-injection container, so neither can overwrite the other's bindings.
- **`AutoArtifacts`.** An application registers only what its `artifacts()` and `features()` return. If you list `AutoArtifacts` from `@venizia/ignis-boot/auto`, add `IgnisArtifactsVitePlugin.create()` to the Vite config of the shell and of the remote.
- **In one build, register by hand.** The bundle holds the classes of every remote, so `AutoArtifacts` cannot tell whose they are.

## Not built yet

- `ForeignApplication.fromBridge`, a helper for a remote made with the Module Federation bridge.
- Styles for a browser without CSS `@scope`.
