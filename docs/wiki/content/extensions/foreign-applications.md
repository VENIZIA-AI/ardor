---
title: Foreign applications
description: Load an app built by another team or framework into an ARDOR host as a remote, with its CSS scoped at build time. What the host and remote entries hold today, and what is not built yet.
---

# Foreign applications

A foreign application is an app that is built and deployed on its own and loaded into a host at run time through Module Federation. It can be an ARDOR app or any other app. The host keeps one list of remotes and loads the one a user opens; the remote keeps its own build, its own release and its own CSS.

This page covers the first part, which needs nothing new from IGNIS: the remote list and loader of the host (`@venizia/ardor/host`), the stylesheet side of the remote (`@venizia/ardor/remote`), and the Vite plugin that scopes a remote's CSS (`@venizia/ardor/vite`). The component that mounts a remote, the IPC channel between host and remote, and the iframe path for untrusted apps come in later releases.

| Entry | For | Needs |
|---|---|---|
| `@venizia/ardor/host` | The app that loads others. It imports no ARDOR core, no React and no react-admin. | `@module-federation/runtime` |
| `@venizia/ardor/remote` | The app that is loaded. | nothing beyond ARDOR's own dependencies |
| `@venizia/ardor/vite` | The build of the remote. | `vite`; `postcss` only when you use `foreignScope` |

> [!WARNING]
> A `FEDERATION` remote runs as code of the host's page: it reads the same DOM, cookies and tokens as the host. List only remotes you trust. Whoever can change the list the function returns, or the files of a listed remote, can run code in the host. An app you do not trust belongs on the iframe path, which is not built yet.

## List the remotes

The host reads its remotes from a function you give it: `remotes: () => TForeignRemote[] | Promise<TForeignRemote[]>`. The function returns a literal list or fetches one. Each entry has a `type`: `FEDERATION` for an app loaded as code of the host's page, `FRAME` for an app shown in its own document (the frame path is not built yet). A `FEDERATION` entry points at the `mf-manifest.json` of the remote.

An entry looks like this: `{ type: 'FEDERATION', name: 'inventory', entry: 'https://inventory.example.com/mf-manifest.json' }`.

Every entry the function returns is checked when the list is read, and a bad entry rejects with `foreign.list_unreadable`:

| Field | Rule |
|---|---|
| `name` | Starts with a lower-case letter; then lower-case letters, digits, `_` and `-`. Names are unique. |
| `entry` (FEDERATION), `url` (FRAME) | An `http:` or `https:` URL |
| `origin` (FRAME) | Equal to the origin of `url` |
| `contractVersion` | A string, when present |

Serve each `mf-manifest.json` with `cache-control: no-cache`. A cached manifest keeps pointing the host at the old build after a deploy. The host calls the function once per `ForeignRemotes` and keeps the result: a remote removed from the list stays loadable until the page is reloaded.

## Load a remote

```ts
import { ForeignRemotes } from '@venizia/ardor/host';
import { RetryBackoffStrategies, RetryJitterModes } from '@venizia/ignis-helpers/core';

const remotes = new ForeignRemotes({
  name: 'shell',
  remotes: async () => {
    const response = await fetch('/api/remotes');

    return response.json();
  },
  retry: {
    maxAttempts: 3,
    backoff: { strategy: RetryBackoffStrategies.FIXED, initialDelayMs: 500, jitter: RetryJitterModes.NONE },
  },
});

const provider = await remotes.load({ remote: 'inventory' });
```

`remotes` is called once, and a failed call is tried again on the next use; `retry` covers the loading of a remote, not this call, so retry inside your function if you need it. Fetch the list from your own origin: the host loads whatever it returns. A literal list works as well: `remotes: () => [{ type: 'FEDERATION', name: 'inventory', entry }]`. `load()` registers the remote in the host's own Module Federation instance (one per `ForeignRemotes`), loads its `application` module, and returns the provider factory the remote exports. A provider has two functions, `render({ dom, basename })` and `destroy({ dom })`: this is the wire of the Module Federation bridge, so a remote built with the bridge loads too.

| Option of `load()` | Default | Meaning |
|---|---|---|
| `remote` | none | The `name` of a list entry |
| `expose` | `application` | The module the remote exposes |
| `isFresh` | `false` | Registers the remote again with force, so a redeployed build is read |

`retry` is the IGNIS retry setting: `maxAttempts` is the total number of tries, the first one included, and without `retry` a load is tried once. Errors carry a `normalized.code`:

| Code | Status | When |
|---|---|---|
| `foreign.remote_unknown` | 404 | The name is not in the list |
| `foreign.remote_not_federation` | 400 | `load()` was given a `FRAME` remote |
| `foreign.list_unreadable` | 502 | The list cannot be read, or an entry breaks a rule above |
| `foreign.load_failed` | 502 | Every try to load the remote failed; `cause` holds the last error |
| `foreign.provider_invalid` | 502 | The module exports no function (at `load()`), or the function returns no `{ render, destroy }` (when it is called) |

## Scope a remote's CSS

The CSS of a remote must not leak into the host, and the host's must not leak into the remote. ARDOR scopes the remote's CSS when it is built, with native `@scope`. This keeps styles apart; it is not a security boundary.

```ts
import { foreignScope } from '@venizia/ardor/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [foreignScope({ name: 'inventory' })],
});
```

`name` starts with a lower-case letter and holds lower-case letters, digits, `_` and `-` (the same rule as in the list). The plugin needs `postcss` (a peer you install) and runs in dev and in the build, after Vite's CSS step and before its CSS output:

- It wraps each stylesheet in `@scope ([data-foreign-scope="inventory"])`. A stylesheet that already holds this `@scope` is left as it is; one with another `@scope` is wrapped like any other.
- It rewrites `:root`, `:host`, `html` and `body` to `:scope`, and folds `html body` into one `:scope`.
- It renames each `@keyframes` to `inventory__<name>` and the uses of it in the same file. Keep a keyframes and the animations that use it in one file: a use in another file keeps the plain name and no longer finds the keyframes.
- It keeps `@charset`, `@import`, `@font-face`, `@property`, `@namespace`, `@page`, `@keyframes` and `@layer a, b;` outside the block.

A remote that does not use the ARDOR plugin (a Vue or React app) takes the same step as a PostCSS plugin, `foreignScopeCss({ name })` from the same entry, in its `postcss.config`.

Build the remote with its CSS left as files (`cssInjection: 'manual'` on each expose), a manifest (`manifest: true`) and an entry file name that changes with each build. These are options of the federation plugin; the ARDOR plugin cannot set them. `@module-federation/vite` names the entry `remoteEntry-[hash]` when you leave `filename` out, so leave it out (read in its source, version 1.26.1; not run in a browser).

```ts
import { federation } from '@module-federation/vite';
import { foreignScope } from '@venizia/ardor/vite';
import { defineConfig } from 'vite';

export default defineConfig({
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

All CSS of the remote sits inside `@scope`, so its own page, opened without a host, needs `data-foreign-scope="inventory"` on `<html>` (or on its root element) to be styled.

`@scope` needs a browser that supports it. A second CSS set for older browsers is planned.

## Attach the stylesheets in the remote

`ForeignStylesheets` is what a remote runs when it mounts. It adds one `<link>` per stylesheet of the build, shared by every mount of the same remote and expose and removed when the last one leaves, and it prepares the elements the app renders into. Make one instance per mount.

```ts
import { ForeignStylesheets } from '@venizia/ardor/remote';

export const mount = async (opts: { container: HTMLElement }) => {
  const stylesheets = new ForeignStylesheets({ name: 'inventory', expose: './application' });
  const { mountElement, portalContainer } = await stylesheets.attach({ container: opts.container });

  return { mountElement, portalContainer, detach: () => stylesheets.detach() };
};
```

`attach()` creates a mount element inside the container and a portal container at the end of `<body>`, gives both the `data-foreign-scope` attribute, and copies the `class` and `data-*` attributes of `<html>` onto them, so `:root.dark`, `html.dark` and `.dark` rules keep matching. Render menus, dialogs and tooltips into `portalContainer`. A second `attach()` on the same instance, or a `detach()` while `attach()` is waiting, rejects with a 409 error and leaves nothing behind. A stylesheet that cannot be loaded rejects with `foreign.stylesheet_unreadable` (502) and leaves no `<link>`.

## Not built yet

The host component that mounts a remote (`ForeignOutlet`), the IPC channel for commands and events between host and remote, the `fromBridge` and `fromArdor` wrappers, the plain CSS set, and the iframe path are later slices of the same plan.
