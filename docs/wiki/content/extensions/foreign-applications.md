---
title: Foreign applications
description: Load an app built by another team or framework into an ARDOR host as a remote, show it with ForeignOutlet, and let host and remote talk over one typed channel of commands and events. What is built and what is not.
---

# Foreign applications

A foreign application is an app that is built and deployed on its own and loaded into a host at run time through Module Federation. It can be an ARDOR app or any other app. The host keeps one list of remotes and loads the one a user opens; the remote keeps its own build, its own release and its own CSS.

This page covers what is built: the remote list and loader of the host, the component that shows a remote, the typed channel between host and remote (commands with an answer, and events), the helpers a remote uses to start, the stylesheet side of the remote, and the Vite plugin that scopes a remote's CSS. The iframe path for untrusted apps is not built yet. The repository holds a runnable pair: `examples/foreign-host`, an ARDOR shell, and `examples/foreign-remote`, an ARDOR remote with Tailwind 4; each README gives the run steps.

To start from zero, follow the two examples in this order: build the remote (`examples/foreign-remote`: a `ForeignApplication.fromArdor` entry, its contract and the `foreignScope` plugin), list it in the host (`examples/foreign-host/src/remotes.ts`), show it with `ForeignOutlet`, then call across the channel in both directions (the example remote asks the host for a token with `GET_AUTH_TOKEN`; the host calls `COUNT_ITEMS`, which the remote's `InventoryController` serves, through the typed channel of Call a command of the remote). To test the pair, see Test a host and a remote. Each step has its section below; the examples run as they are. 

| Entry | For | Needs |
|---|---|---|
| `@venizia/ardor` | An ARDOR app: IPC controllers, `IPCComponent`, `ForeignComponent`. They need the IGNIS kernel. | `react` for `ForeignComponent` |
| `@venizia/ardor/host` | The app that loads others. No ARDOR core, no react-admin, no IGNIS kernel. | `@module-federation/runtime`, `react` |
| `@venizia/ardor/remote` | The app that is loaded. It exports the channel hooks and the channel types. | `react` for the channel hooks |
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
| `timeout` (FEDERATION) | When present, an `IDuration` (`{ unit, value }`) with a known unit and a value above 0 |

`timeout` sets how long a call on this remote's channel waits for an answer, in both directions: `{ type: 'FEDERATION', name: 'inventory', entry, timeout: { unit: 'second', value: 30 } }`. A `timeout` passed to one `invoke` beats it, and it beats the `timeout` of `IPCComponent` or `IPCServer`. Without any of them a call waits 10 seconds. The app's `timeout` applies to the calls of both ends of the mount.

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

The CSS of a remote must not leak into the host. ARDOR scopes the remote's CSS when it is built, with native `@scope`. This keeps styles apart; it is not a security boundary.

What a browser run on the built package showed, so you can plan for it:

- The host's CSS still reaches the remote for any property the remote does not set itself, for example a host rule `.shared { display: flex }` also applies to a `.shared` inside the remote. `@scope` fences only the remote's own rules.
- Every build of a remote with one name uses the same scope attribute. A new build restyles the older instances of that remote that are still alive, and the last stylesheet loaded wins.
- The `<link>` that Vite's preload helper adds for the remote's CSS is never removed. It stays in `<head>` after the last unmount, and it does not grow over repeated mounts. The links `ForeignStylesheets` adds are removed. In `vite dev` the remote's CSS arrives as `<style>` tags, which `ForeignStylesheets` does not manage: they are scoped, so the host is unaffected, but they stay in `<head>` after unmount.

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

Build the remote with its CSS left as files (`cssInjection: 'manual'` on each expose), a manifest (`manifest: true`) and an entry file name that changes when the build's output changes. These are options of the federation plugin; the ARDOR plugin cannot set them. `@module-federation/vite` names the entry `remoteEntry-[hash]` when you leave `filename` out, so leave it out. The hash follows the content: a rebuild of unchanged source keeps the name, and a change to the source gives a new one (measured on version 1.26.1 by the build test of `examples/foreign-remote`).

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

## Describe the contract

Host and remote share one contract. It is a value: a version, the commands one side answers, and the events one side sends. Names live in `ConstClass` classes. Each command has an `args` schema (leave out `request` when it takes none) and a `response` schema. An event has one schema.

A schema is any object in the Standard Schema shape, so zod, valibot and arktype work as they are. ARDOR depends on none of them. The first example writes a schema by hand: `schema()` turns a type guard into one, and `types` only carries the type to TypeScript.

```ts
import { IPCContract, type TIPCContract } from '@venizia/ardor/host';
import { ConstClass } from '@venizia/ignis-helpers/common';

function schema<T>(check: (value: unknown) => value is T) {
  const typed = (): { input: T; output: T } | undefined => {
    return undefined;
  };

  return {
    '~standard': {
      version: 1 as const,
      vendor: 'hand-written',
      validate: (value: unknown) => {
        return check(value) ? { value } : { issues: [{ message: 'does not match' }] };
      },
      types: typed(),
    },
  };
};

const hasString = (value: unknown, key: string): boolean => {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, key) === 'string';
};

const isTokenArgs = (value: unknown): value is { scope: string } => {
  return hasString(value, 'scope');
};

const isToken = (value: unknown): value is { token: string } => {
  return hasString(value, 'token');
};

const isTheme = (value: unknown): value is { mode: string } => {
  return hasString(value, 'mode');
};

const isItem = (value: unknown): value is { sku: string } => {
  return hasString(value, 'sku');
};

class ShellCommands extends ConstClass {
  static readonly GET_TOKEN = 'shell.get_token';
}

class ShellEvents extends ConstClass {
  static readonly THEME_CHANGED = 'shell.theme_changed';
}

class InventoryEvents extends ConstClass {
  static readonly ITEM_SELECTED = 'inventory.item_selected';
}

export const ShellContract = IPCContract.define({ contract: {
  version: '1',
  commands: {
    GET_TOKEN: {
      command: ShellCommands.GET_TOKEN,
      request: { args: schema(isTokenArgs) },
      response: { schema: schema(isToken) },
      authorize: { remotes: ['inventory'] },
    },
  },
  events: {
    THEME_CHANGED: { event: ShellEvents.THEME_CHANGED, schema: schema(isTheme) },
  },
} });

export const InventoryContract = IPCContract.define({ contract: {
  version: '1',
  commands: {},
  events: {
    ITEM_SELECTED: { event: InventoryEvents.ITEM_SELECTED, schema: schema(isItem) },
  },
} });

export type TShellContract = TIPCContract<typeof ShellContract>;
```

`IPCContract.define` returns the value with its literal names, so the types are inferred. `TIPCContract<typeof ShellContract>` gives, for each command, its `args` and `result`, and for each event its `data`.

| Entry of a command | Meaning |
|---|---|
| `command` | The name that crosses the channel |
| `request.args` | Schema of the args; leave it out when the command takes none |
| `response.schema` | Schema of the result |
| `authorize.remotes` | The remotes that may call it; any other remote gets `403 ipc.command_forbidden`. Every remote may call it when absent |

An event entry has `event` (the name) and `schema`. Put an event in the contract of the side that sends it. Here the host sends `THEME_CHANGED` and the remote sends `ITEM_SELECTED`. Change a contract only by adding to it, and raise `version` when you do (see the version check below).

## Serve commands in the host

A host serves a contract with a controller. Extend `BaseIPCController`, bind each command in `bindRoutes()` with `bindRoute` and each event in `bindEvents()` with `bindEvent`, then mark the class with `@controller({ transport: ControllerTransports.IPC, contract })`. The handler of a command gets the caller's name, the args as the schema parsed them, and a signal that aborts when the channel closes. `BaseIPCController`, `IPCComponent`, `IPCBindingKeys`, `IPCControllerErrorCodes`, `controller` and `ControllerTransports` all come from `@venizia/ardor`, so an app imports nothing from `@venizia/ignis-kernel/metadata`. `@venizia/ardor/host` and `@venizia/ardor/remote` carry no IGNIS kernel: they export only `IPCServer`, `IPCContract`, `IPCErrorCodes`, the contract types and the channel and carrier types (`IPCChannel`, the statuses and the carriers as types only).

```ts
import {
  BaseIPCController,
  controller,
  ControllerTransports,
  IPCBindingKeys,
  IPCComponent,
} from '@venizia/ardor';
import { IPCContract } from '@venizia/ardor/host';
import { ConstClass, DurationUnits } from '@venizia/ignis-helpers/common';

function schema<T>(check: (value: unknown) => value is T) {
  const typed = (): { input: T; output: T } | undefined => {
    return undefined;
  };

  return {
    '~standard': {
      version: 1 as const,
      vendor: 'hand-written',
      validate: (value: unknown) => {
        return check(value) ? { value } : { issues: [{ message: 'does not match' }] };
      },
      types: typed(),
    },
  };
};

const hasString = (value: unknown, key: string): boolean => {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, key) === 'string';
};

const isTokenArgs = (value: unknown): value is { scope: string } => {
  return hasString(value, 'scope');
};

const isToken = (value: unknown): value is { token: string } => {
  return hasString(value, 'token');
};

const isTheme = (value: unknown): value is { mode: string } => {
  return hasString(value, 'mode');
};

const isItem = (value: unknown): value is { sku: string } => {
  return hasString(value, 'sku');
};

class ShellCommands extends ConstClass {
  static readonly GET_TOKEN = 'shell.get_token';
}

class ShellEvents extends ConstClass {
  static readonly THEME_CHANGED = 'shell.theme_changed';
}

class InventoryEvents extends ConstClass {
  static readonly ITEM_SELECTED = 'inventory.item_selected';
}

export const ShellContract = IPCContract.define({ contract: {
  version: '1',
  commands: {
    GET_TOKEN: {
      command: ShellCommands.GET_TOKEN,
      request: { args: schema(isTokenArgs) },
      response: { schema: schema(isToken) },
      authorize: { remotes: ['inventory'] },
    },
  },
  events: {
    THEME_CHANGED: { event: ShellEvents.THEME_CHANGED, schema: schema(isTheme) },
  },
} });

export const InventoryContract = IPCContract.define({ contract: {
  version: '1',
  commands: {},
  events: {
    ITEM_SELECTED: { event: InventoryEvents.ITEM_SELECTED, schema: schema(isItem) },
  },
} });

@controller({ transport: ControllerTransports.IPC, contract: ShellContract })
class ShellController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: ShellContract.commands.GET_TOKEN }).to({
      handler: ({ remote, args }) => {
        return { token: remote + ':' + args.scope };
      },
    });
  }

  override bindEvents(): void {}
}

@controller({ transport: ControllerTransports.IPC, contract: InventoryContract })
class InventoryController extends BaseIPCController {
  private readonly selected = new Map<string, string>();

  override bindRoutes(): void {}

  override bindEvents(): void {
    this.bindEvent({ configs: InventoryContract.events.ITEM_SELECTED }).to({
      handler: ({ remote, data }) => {
        this.selected.set(remote, data.sku);
      },
    });
  }
}

const application = new Application();

application.controller(ShellController);
application.controller(InventoryController);
application.component(IPCComponent, {
  options: {
    timeout: { unit: DurationUnits.SECOND, value: 5 },
    onError: ({ remote, error }) => {
      reportError(new Error('channel of ' + remote + ' failed', { cause: error }));
    },
  },
});

await application.start();

export const server = application.get({ key: IPCBindingKeys.SERVER });
```

`IPCComponent` finds every controller whose metadata names the IPC transport and ignores the others. It builds one `IPCServer`, binds it under `IPCBindingKeys.SERVER` and gives it each controller. The option `timeout` sets the default timeout of the calls of both ends on every channel; a remote's list entry with its own `timeout` replaces it for that remote. The option `onError` is described under the errors of the channel below. The `contract` in `@controller` is not read by `IPCComponent`: the controller's own `bindRoute` and `bindEvent` entries carry the schemas, and the result of a command the host invokes is validated only when you bind an `IPCServer` that has a contract.

| Rule | Detail |
|---|---|
| One handler per command | Binding a command twice throws `ipc.command_duplicate` |
| Many handlers per event | Each `bindEvent` adds one |
| A class that is not a `BaseIPCController` | Throws `ipc.controller_invalid` when the component starts |
| A handler that throws | The remote gets `500 ipc.handler_failed` with a fixed text, never the text of your error; `onError` hears the error |
| `authorize.remotes` | Checked before the handler runs |

## Show a remote

`ForeignHostProvider` gives the outlets below it the loader, the channel server, who the user is and what to show while a remote loads or fails. `ForeignOutlet` shows one remote. The `IPCServer` you pass as `ipc` is the one from `IPCBindingKeys.SERVER` in an ARDOR host. Without it a remote gets no channel.

```tsx
import { ForeignHostProvider, ForeignOutlet, ForeignRemotes, IPCServer } from '@venizia/ardor/host';

const remotes = new ForeignRemotes({
  name: 'shell',
  remotes: () => {
    return [
      {
        type: 'FEDERATION',
        name: 'inventory',
        entry: 'https://inventory.example.com/mf-manifest.json',
        contractVersion: '1',
      },
    ];
  },
});

const server = new IPCServer();

export const Page = (props: { tenantId: string; userId: string }) => {
  return (
    <ForeignHostProvider
      remotes={remotes}
      ipc={server}
      identity={{ tenantId: props.tenantId, userId: props.userId }}
      fallback={{
        loading: <p>Loading</p>,
        error: ({ retry }) => {
          return <button onClick={retry}>Try again</button>;
        },
      }}
      onError={({ remote, error }) => {
        reportError(new Error('remote ' + remote + ' failed', { cause: error }));
      }}
    >
      <ForeignOutlet remote="inventory" basePath="/inventory" />
    </ForeignHostProvider>
  );
};
```

| Prop of `ForeignOutlet` | Default | Meaning |
|---|---|---|
| `remote` | none | The `name` of a list entry |
| `basePath` | none | The path the remote is mounted under |
| `expose` | `application` | The module the remote exposes |
| `isFresh` | `false` | Registers the remote again, so a redeployed build is read |
| `props` | none | Extra fields for the remote's `render` |
| `ipc` | the provider's | The channel server for this outlet |
| `fallback` | the provider's | `loading` and `error({ error, retry })`, merged key by key |
| `identity` | the provider's | `tenantId` and `userId`, merged key by key |
| `onMounted` | none | `({ channel })`, called once each time the remote mounts, with the host's end of its channel (`undefined` without an `ipc` server) |
| `onBeforeLeave` | none | `({ check })`, called each time the remote mounts; `check` asks the remote if the user may leave |

A prop that is `undefined` leaves the context's value in place; it does not wipe it. The outlet remounts the remote when `remote`, the tenant or the user changes, because its key is `remote:tenantId:userId`. The identity only forms that key: it is not passed to the remote. A change of `expose`, `basePath` or `isFresh` loads it again. A change of `props`, `ipc`, `onMounted` or `onBeforeLeave` does not remount. The `retry` of the error fallback loads the remote again with `isFresh`. `onError({ remote, error })` on the provider hears every failure. An outlet outside a provider throws `foreign.host_missing`.

Read the provider's value in your own component with `ArdorHost.useForeignHost()`. The host entry exports no bare `useForeignHost` and no context.

```tsx
import { ArdorHost } from '@venizia/ardor/host';

export const Who = () => {
  const host = ArdorHost.useForeignHost();

  return <span>{host.identity.userId ?? 'anonymous'}</span>;
};
```

### Fill the provider from the application

An ARDOR shell can leave the provider props out. Register `ForeignComponent` with the options every outlet shares and wrap the outlets in `ForeignShellProvider`, both from `@venizia/ardor`. The options are `remotes` (a `ForeignRemotes` built from `@venizia/ardor/host`) and, when you want them, `identity`, `fallback` and `onError`. `ForeignShellProvider` reads them, and the channel server `IPCComponent` binds, so the shell writes no provider props. A prop of `ForeignShellProvider` beats the same option. The `identity` in the options is fixed for the life of the application; when the tenant or the user can change, pass the `identity` prop to `ForeignShellProvider` instead. Render the provider inside the application's React context. A `ForeignComponent` registered without options throws `500 foreign.component_unconfigured` when the provider reads it.

```tsx
import { ForeignComponent, ForeignShellProvider, IPCComponent } from '@venizia/ardor';
import { ForeignOutlet, ForeignRemotes } from '@venizia/ardor/host';

const remotes = new ForeignRemotes({
  name: 'shell',
  remotes: () => {
    return [
      { type: 'FEDERATION', name: 'inventory', entry: 'https://inventory.example.com/mf-manifest.json' },
    ];
  },
});

const application = new Application();

application.component(IPCComponent);
application.component(ForeignComponent, {
  options: { remotes, fallback: { loading: <p>Loading</p> } },
});

export const Page = (props: { tenantId: string; userId: string }) => {
  return (
    <ForeignShellProvider identity={{ tenantId: props.tenantId, userId: props.userId }}>
      <ForeignOutlet remote="inventory" basePath="/inventory" />
    </ForeignShellProvider>
  );
};
```

A host without React uses `ForeignMount`. It loads the remote, checks its contract version, opens the channel and renders. `destroy()` removes the remote and closes its own channel, and may be called twice. A `render` that fails closes the channel, calls the remote's `destroy` (its failure is ignored) and rejects.

```ts
import { ForeignMount, ForeignRemotes, IPCServer } from '@venizia/ardor/host';

const remotes = new ForeignRemotes({
  name: 'shell',
  remotes: () => {
    return [
      { type: 'FEDERATION', name: 'inventory', entry: 'https://inventory.example.com/mf-manifest.json' },
    ];
  },
});

const container = document.createElement('div');

document.body.append(container);

const mounted = await ForeignMount.mount({
  remotes,
  remote: 'inventory',
  container,
  basePath: '/inventory',
  ipc: new IPCServer(),
});

await mounted.destroy();
```

When a list entry has a `contractVersion`, the remote must report the same one (the `contractVersion` option of `ForeignApplication`). If it differs, nothing renders and `mount` rejects with 409 `foreign.contract_mismatch`. An entry without `contractVersion` is not checked.

### Call a command of the remote

Each mount has its own channel. The host reaches its end through the `onMounted` prop of `ForeignOutlet`, or through `channel` on what `ForeignMount.mount` returns. `channel.invoke({ command, args })` calls a command the remote serves. Give the outlet or `mount` the contract of the remote as a type argument, and the compiler checks the command name, the args and the result type. The contract adds nothing at run time: the side that serves a command checks its own args, and the host does not check the result.

```tsx
import { useRef } from 'react';
import { ForeignOutlet, IPCContract, type IIPCTypedChannel } from '@venizia/ardor/host';
import { ConstClass } from '@venizia/ignis-helpers/common';

function schema<T>(check: (value: unknown) => value is T) {
  const typed = (): { input: T; output: T } | undefined => {
    return undefined;
  };

  return {
    '~standard': {
      version: 1 as const,
      vendor: 'hand-written',
      validate: (value: unknown) => {
        return check(value) ? { value } : { issues: [{ message: 'does not match' }] };
      },
      types: typed(),
    },
  };
}

const isSku = (value: unknown): value is { sku: string } => {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, 'sku') === 'string';
};

const isCount = (value: unknown): value is number => {
  return typeof value === 'number';
};

class InventoryCommands extends ConstClass {
  static readonly COUNT = 'inventory.count';
}

const InventoryContract = IPCContract.define({ contract: {
  version: '1',
  commands: {
    COUNT: {
      command: InventoryCommands.COUNT,
      request: { args: schema(isSku) },
      response: { schema: schema(isCount) },
    },
  },
  events: {},
} });


export const Inventory = () => {
  const channel = useRef<IIPCTypedChannel<typeof InventoryContract> | undefined>(undefined);

  const refresh = async (): Promise<void> => {
    const count = await channel.current?.invoke({
      command: InventoryCommands.COUNT,
      args: { sku: 'A1' },
    });

    console.info(count);
  };

  return (
    <>
      <button onClick={refresh}>Refresh</button>
      <ForeignOutlet<typeof InventoryContract>
        remote="inventory"
        basePath="/inventory"
        onMounted={({ channel: mounted }) => {
          channel.current = mounted;
        }}
      />
    </>
  );
};
```

- `onMounted` runs once each time the remote mounts. A new tenant, user or remote mounts it again, so `onMounted` runs again with a new channel. The outlet reads the prop from its latest render, so a new function on each render does not remount.
- `channel` is `undefined` when neither the outlet nor the provider has an `ipc` server.
- The channel closes when the remote unmounts. A call on it then rejects with `503 ipc.channel_closed`.
- A command the remote does not serve rejects with `501 ipc.command_unknown`.
- Without a type argument the channel accepts any command name and any args, and the result is `unknown`.
- A remote that is not an ARDOR app serves the command with `ipc.handle({ command, handler })` on the `ipc` its `render` receives. Nothing checks those args.

Without React, `channel` is on the value `ForeignMount.mount` returns, and `destroy()` closes it:

```ts
import { ForeignMount, IPCContract, IPCServer, type IForeignRemotesLike } from '@venizia/ardor/host';
import { ConstClass } from '@venizia/ignis-helpers/common';

function schema<T>(check: (value: unknown) => value is T) {
  const typed = (): { input: T; output: T } | undefined => {
    return undefined;
  };

  return {
    '~standard': {
      version: 1 as const,
      vendor: 'hand-written',
      validate: (value: unknown) => {
        return check(value) ? { value } : { issues: [{ message: 'does not match' }] };
      },
      types: typed(),
    },
  };
}

const isSku = (value: unknown): value is { sku: string } => {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, 'sku') === 'string';
};

const isCount = (value: unknown): value is number => {
  return typeof value === 'number';
};

class InventoryCommands extends ConstClass {
  static readonly COUNT = 'inventory.count';
}

const InventoryContract = IPCContract.define({ contract: {
  version: '1',
  commands: {
    COUNT: {
      command: InventoryCommands.COUNT,
      request: { args: schema(isSku) },
      response: { schema: schema(isCount) },
    },
  },
  events: {},
} });

declare const remotes: IForeignRemotesLike;
declare const container: HTMLElement;

const mounted = await ForeignMount.mount<typeof InventoryContract>({
  remotes,
  remote: 'inventory',
  container,
  basePath: '/inventory',
  ipc: new IPCServer(),
});

const count = await mounted.channel?.invoke({
  command: InventoryCommands.COUNT,
  args: { sku: 'A1' },
});

await mounted.destroy();
```

The contract above is the remote's, written the way the page writes the host's. A real project imports both from one shared file.

## Write the remote application

A remote exposes a module whose default export is a provider. `ForeignApplication.fromArdor` makes one for a remote that is an ARDOR application: it starts the application, calls your `render`, and stops the application on destroy. `render` gets the container, the portal container, the base path, the props and `ipc`, the remote's end of the channel, which is absent when the host opens none. It answers the function that removes what it rendered. `IPCChannelHook.create` returns the React hook itself, typed by two contracts: `target` is the host's, whose commands it calls and whose events it listens to, and `source` is its own, whose events it emits. `IPCChannelProvider` is one component for every hook: give it the `ipc` that `render` received.

Each application is its own DI container, and a host and a remote share one page. An application registers only what its `artifacts()` and `features()` list, so neither binds the other's classes. The host and the remote each return `[AutoArtifacts]` from `artifacts()`, which lists the classes of their own `src`, and each adds `IgnisArtifactsVitePlugin.create()` to its own vite config.

The remote validates the args of the commands its controllers serve (see Serve commands in the remote); the host checks the args of its own commands and the events it receives, and nobody checks a result, so the data a remote's `listen` handler gets is trusted as the host sent it. The remote needs the contract only for its types. The example below repeats the contracts so it runs alone. In a project both sides import them from one package. `renderReact` stands for your own function that renders into the container.

```tsx
import {
  ForeignApplication,
  IPCChannelHook,
  IPCChannelProvider,
  IPCContract,
} from '@venizia/ardor/remote';
import { ConstClass, DurationUnits } from '@venizia/ignis-helpers/common';
import { type ReactElement, useEffect, useState } from 'react';

declare function renderReact(opts: { container: HTMLElement; element: ReactElement }): () => void;

function schema<T>(check: (value: unknown) => value is T) {
  const typed = (): { input: T; output: T } | undefined => {
    return undefined;
  };

  return {
    '~standard': {
      version: 1 as const,
      vendor: 'hand-written',
      validate: (value: unknown) => {
        return check(value) ? { value } : { issues: [{ message: 'does not match' }] };
      },
      types: typed(),
    },
  };
};

const hasString = (value: unknown, key: string): boolean => {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, key) === 'string';
};

const isTokenArgs = (value: unknown): value is { scope: string } => {
  return hasString(value, 'scope');
};

const isToken = (value: unknown): value is { token: string } => {
  return hasString(value, 'token');
};

const isTheme = (value: unknown): value is { mode: string } => {
  return hasString(value, 'mode');
};

const isItem = (value: unknown): value is { sku: string } => {
  return hasString(value, 'sku');
};

class ShellCommands extends ConstClass {
  static readonly GET_TOKEN = 'shell.get_token';
}

class ShellEvents extends ConstClass {
  static readonly THEME_CHANGED = 'shell.theme_changed';
}

class InventoryEvents extends ConstClass {
  static readonly ITEM_SELECTED = 'inventory.item_selected';
}

export const ShellContract = IPCContract.define({ contract: {
  version: '1',
  commands: {
    GET_TOKEN: {
      command: ShellCommands.GET_TOKEN,
      request: { args: schema(isTokenArgs) },
      response: { schema: schema(isToken) },
      authorize: { remotes: ['inventory'] },
    },
  },
  events: {
    THEME_CHANGED: { event: ShellEvents.THEME_CHANGED, schema: schema(isTheme) },
  },
} });

export const InventoryContract = IPCContract.define({ contract: {
  version: '1',
  commands: {},
  events: {
    ITEM_SELECTED: { event: InventoryEvents.ITEM_SELECTED, schema: schema(isItem) },
  },
} });

const useShellChannel = IPCChannelHook.create<{
  source: typeof InventoryContract;
  target: typeof ShellContract;
}>();

const Picker = () => {
  const channel = useShellChannel();
  const [token, setToken] = useState('');

  useEffect(() => {
    return channel.listen({
      event: ShellEvents.THEME_CHANGED,
      handler: ({ data }) => {
        document.documentElement.dataset.theme = data.mode;
      },
    });
  }, [channel]);

  const pick = async (): Promise<void> => {
    const result = await channel.invoke({
      command: ShellCommands.GET_TOKEN,
      args: { scope: 'inventory' },
      timeout: { unit: DurationUnits.SECOND, value: 3 },
    });

    setToken(result.token);
    channel.emit({ configs: InventoryContract.events.ITEM_SELECTED, data: { sku: 'A-100' } });
  };

  return (
    <button
      onClick={() => {
        void pick();
      }}
    >
      Pick {token}
    </button>
  );
};

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  contractVersion: '1',
  createApplication: () => {
    return new Application();
  },
  render: ({ container, ipc }) => {
    return renderReact({
      container,
      element: (
        <IPCChannelProvider channel={ipc}>
          <Picker />
        </IPCChannelProvider>
      ),
    });
  },
});
```

The hook returns a handle with `invoke`, `emit` and `listen`. `emit` takes the event entry of the contract and its data (`{ configs, data }`), so the data is typed by the entry. `listen` answers the function that removes the handler. When there is no channel (a plain Module Federation host, or the remote's own page opened alone) `invoke` rejects with 503 `ipc.channel_closed`, `emit` drops the event and `listen` does nothing. The hook throws `ipc.provider_missing` only outside `IPCChannelProvider`. A plain Module Federation host cannot open a channel: only `ForeignMount` and `ForeignOutlet` build one, so a remote loaded by a plain host always runs without it.

A remote that is not an ARDOR application extends `AbstractForeignApplication` and uses `ForeignApplication.from`. `mount` attaches the stylesheets, then calls your `doMount` with the mount element and the portal container. `unmount` calls `doUnmount`, then detaches. `this.ipc` is the channel while mounted.

```tsx
import {
  AbstractForeignApplication,
  ForeignApplication,
  type IForeignDoMountOptions,
} from '@venizia/ardor/remote';
import type { ReactElement } from 'react';

declare function renderReact(opts: { container: HTMLElement; element: ReactElement }): () => void;

class InventoryApplication extends AbstractForeignApplication {
  private unrender: (() => void) | undefined;

  protected doMount(opts: IForeignDoMountOptions): Promise<void> {
    this.unrender = renderReact({
      container: opts.mountElement,
      element: <p>{this.ipc ? 'Connected to the host' : 'No channel'}</p>,
    });

    return Promise.resolve();
  }

  protected doUnmount(): Promise<void> {
    this.unrender?.();
    this.unrender = undefined;

    return Promise.resolve();
  }
}

export default ForeignApplication.from({
  name: 'inventory',
  expose: './application',
  create: (created) => {
    return new InventoryApplication(created);
  },
});
```

| Status | When |
|---|---|
| `IDLE` | Not mounted. A failed `doMount` leaves it here and rethrows |
| `MOUNTING` | `mount` is running |
| `MOUNTED` | Rendered |
| `DETACHING` | `unmount` is running |

| Code | Status | When |
|---|---|---|
| `foreign.application_busy` | 409 | `mount` ran while the status was not `IDLE` |
| `foreign.application_not_mounted` | 409 | `unmount` ran while the status was not `MOUNTED` |
| `foreign.container_taken` | 409 | The host rendered the remote into a container that already holds it |

These three codes belong to `ForeignErrorCodes`, with the other `foreign.*` codes. A `destroy` that runs while the remote is still rendering waits for the render, then unmounts; if the render failed, there is nothing to unmount.

## Serve commands in the remote

A remote that is an ARDOR application serves the host's commands and hears its events with the same
`BaseIPCController` and `IPCComponent` the host uses. Register the component and the controllers in the
remote application as you would in the host. `ForeignApplication.fromArdor` starts the application, finds its
`IPCServer` under `IPCBindingKeys.SERVER` and serves every controller on the channel the host handed over,
before `render` runs. You write no wiring code.

Inside a remote controller, `remote` is `'host'`. `authorize: { remotes: [...] }` works as in the host:
a command whose list does not name `'host'` answers `403 ipc.command_forbidden` to the host.

The side that serves a command checks its args. A route bound with `bindRoute({ configs })` validates the
host's args against `configs.request.args` and answers `422 ipc.invalid`, as the host does, so the remote
bundle carries the schemas of the commands it serves. A remote that is not an ARDOR application serves with
`ipc.handle({ command, handler })`, and its args are not validated. Event data the host sends is not
validated in the remote.

## Ask before the user leaves a remote

Before the host navigates away from a remote, it can ask the remote whether the user may leave, for example because a form has unsaved changes. ARDOR defines the command `CHECK_LEAVE` (`ForeignCommands.CHECK_LEAVE`, value `foreign.check_leave`). It takes no args, and the remote answers `{ isAllowed: boolean }`.

An ARDOR remote answers from a `BaseIPCController`, with the contract entry `ForeignLeaveCommand`:

```ts
import { BaseIPCController } from '@venizia/ardor';
import { ForeignLeaveCommand } from '@venizia/ardor/remote';

export class OrderFormController extends BaseIPCController {
  isDirty = false;

  override bindRoutes(): void {
    this.bindRoute({ configs: ForeignLeaveCommand }).to({
      handler: () => {
        return { isAllowed: !this.isDirty };
      },
    });
  }

  override bindEvents(): void {}
}
```

A remote that is not an ARDOR app answers with `ipc.handle({ command: ForeignCommands.CHECK_LEAVE, handler })` on the `ipc` its `render` receives.

On the host, `ForeignLeave.check({ channel, timeout })` sends it and answers `{ isAllowed }`:

| What happens | `isAllowed` |
|---|---|
| The remote answers `{ isAllowed: false }` | `false`: stay |
| The remote answers `{ isAllowed: true }`, or anything else | `true` |
| No answer within the timeout (`504 ipc.timeout`); 3 seconds unless you pass `timeout` | `true` |
| The remote does not serve the command (`501 ipc.command_unknown`) | `true` |
| The channel is closed (`503 ipc.channel_closed`), or there is none | `true` |
| Any other failure: a handler that throws (`500`), an answer that is not `{ isAllowed }` | `true` |

Only an explicit `false` keeps the user. Every failure lets the user leave, whatever its cause: a timeout, an unserved command, a closed channel, a handler that throws (`500`), a `422` from the remote's own check of the args, or an answer that is not `{ isAllowed }`. The answer itself is never validated. A slow or broken remote never traps the user.

`ForeignOutlet` hands you the check through its `onBeforeLeave` prop. It calls the prop with `{ check }` each time the remote mounts; keep the latest one and call it from your router guard. A check kept from a remote that has since unmounted finds its channel closed and answers `isAllowed: true`. The outlet cannot stop the host's router itself, so the guard is yours. With React Router 7 and a data router, `useBlocker` holds the navigation while the check runs:

```tsx
import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router-dom';
import { ForeignOutlet, type IForeignBeforeLeaveOptions } from '@venizia/ardor/host';

type TCheck = IForeignBeforeLeaveOptions['check'];

export const OrdersPage = () => {
  const checkRef = useRef<TCheck | undefined>(undefined);

  // Hold every navigation that leaves /orders while the remote is asked.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const isLeaving =
      currentLocation.pathname.startsWith('/orders') && !nextLocation.pathname.startsWith('/orders');

    return isLeaving && checkRef.current !== undefined;
  });

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      return;
    }

    const controller = new AbortController();

    const ask = async (): Promise<void> => {
      const { isAllowed } = (await checkRef.current?.({ signal: controller.signal })) ?? {
        isAllowed: true,
      };

      if (controller.signal.aborted) {
        return;
      }

      if (isAllowed) {
        blocker.proceed();
      } else {
        blocker.reset();
      }
    };

    ask();

    return () => {
      controller.abort();
    };
  }, [blocker]);

  return (
    <ForeignOutlet
      remote="orders"
      basePath="/orders"
      onBeforeLeave={({ check }) => {
        checkRef.current = check;
      }}
    />
  );
};
```

When the check answers `isAllowed: false`, `blocker.reset()` keeps the user on the page, and the remote shows its own message, such as "You have unsaved changes". A closing browser tab is not a navigation of the router: it needs the browser's `beforeunload` event, which a remote cannot answer asynchronously.

`check({ timeout })` takes another `IDuration` for one call, for example `{ unit: 'millisecond', value: 500 }`.

## Test a host and a remote

Three levels, from the cheapest. The first two run under `bun test` and need no browser; the third runs the real pair in Chrome.

### Test a command of the remote (args to 422)

Mount your remote application into a host server in the test and call it from the host's end of the channel. The remote's controller then answers as it does in production, so a bad argument shows as `422 ipc.invalid`:

```ts
import { ForeignMount, IPCServer, type IForeignRemotesLike } from '@venizia/ardor/host';

// A loader that serves your ForeignApplication.fromArdor({ ... }) provider under the name 'inventory'.
declare const remotes: IForeignRemotesLike;

const server = new IPCServer();
const mounted = await ForeignMount.mount({
  remotes,
  remote: 'inventory',
  container: document.createElement('div'),
  basePath: '/',
  ipc: server,
});
const [channel] = server.channels; // the host's end of this mount

const failure = await channel
  ?.invoke({ command: 'inventory.count', args: { sku: 1 } })
  .then(
    () => undefined,
    (error: unknown) => error,
  );
// failure carries statusCode 422 and messageCode 'ipc.invalid'

await mounted.destroy();
```

`packages/ardor/src/__tests__/foreign/remote/controllers.test.ts` in the ARDOR repository does this for a token command: a good call, a bad call (`422`), a command limited to another remote (`403`) and a command nobody binds (`501`).

### Test the host with a fake remote

`ForeignMount.mount` takes any object with `get` and `load`, so a host test serves a fake remote whose `render` keeps the channel it is handed. The test then plays the remote: it calls the host's commands and listens for the host's events, with no network and no federation:

```ts
import {
  ForeignMount,
  ForeignRemoteTypes,
  IPCServer,
  type IForeignRemotesLike,
  type IIPCChannel,
} from '@venizia/ardor/host';

let remoteEnd: IIPCChannel | undefined;

const remotes: IForeignRemotesLike = {
  get: () => {
    return Promise.resolve({
      type: ForeignRemoteTypes.FEDERATION,
      name: 'inventory',
      entry: 'http://localhost/mf-manifest.json',
    });
  },
  load: () => {
    return Promise.resolve(() => {
      return {
        render: ({ ipc }) => {
          remoteEnd = ipc;
        },
        destroy: () => {
          remoteEnd = undefined;
        },
      };
    });
  },
};

await ForeignMount.mount({
  remotes,
  remote: 'inventory',
  container: document.createElement('div'),
  basePath: '/',
  ipc: new IPCServer(),
});

const token = await remoteEnd?.invoke({ command: 'shell.get_token', args: { scope: 'read' } });
```

`examples/foreign-host/src/__tests__/shell-controller.test.ts` is the complete version. To test the host's own use of a remote's commands, give the fake `render` a `remoteEnd.handle({ command, handler })` and call `channel.invoke` from the host's side.

### Test the leave check

`ForeignLeave.check({ channel, timeout })` is a plain async function. Test it with a fake remote that serves `foreign.check_leave`:

```ts
import { ForeignLeave, IPCServer } from '@venizia/ardor/host';

declare const server: IPCServer; // the server of a mount whose fake remote serves CHECK_LEAVE

const answer = await ForeignLeave.check({ channel: server.channels[0] });
// { isAllowed: false } when the remote answers that way; every failure gives { isAllowed: true }
```

Cover the failure cases too (see the table in Ask before the user leaves a remote): the answer must be `isAllowed: true` for each. `packages/ardor/src/__tests__/foreign/host/leave.test.ts` has them all.

### Check the real pair in Chrome

`make e2e-foreign` (from the ARDOR repository root, after `make build-all`; it needs Google Chrome, or `CHROME_BIN`) builds `examples/foreign-remote`, serves it with `vite preview` and then `vite dev`, opens `examples/foreign-host` in headless Chrome and asserts, in each mode:

| What | How it is checked |
|---|---|
| The remote mounts | the remote's heading appears in the host page |
| Its CSS stays inside | the remote's text computes to 40px and the host's text stays 16px |
| IPC, remote to host | a button asks the host for a token and the answer shows |
| IPC, host to remote | "Count the items" calls `COUNT_ITEMS` and shows the stock; a `THEME_CHANGED` broadcast turns the remote dark |
| A portal | the remote's dialog is styled by the remote and covers the viewport |
| No leak | 100 hide and show cycles leave listeners, nodes and scope roots at the baseline after a GC |
| No error | no uncaught error and no `console.error` reaches the page |
| Same in both modes | the computed styles of `vite dev` and `vite preview` are equal |

The leak check is exact: a remote that is not destroyed on unmount fails it. Copy `scripts/e2e/foreign.e2e.ts` as a start for your own pair; it drives Chrome through `playwright-core`.

## Errors of the channel

Errors carry a `normalized.code`. They cross the channel with their code and text.

| Code | Status | When |
|---|---|---|
| `ipc.channel_closed` | 503 | The channel is closed, or closes while a call waits |
| `ipc.command_unknown` | 501 | No handler serves the command |
| `ipc.command_forbidden` | 403 | The remote is not in `authorize.remotes` of the command |
| `ipc.handler_failed` | 500 | The handler threw. The text is fixed, never the handler's |
| `ipc.timeout` | 504 | No answer in time. Default 10 seconds, set on the app, on the remote's list entry or on one `invoke` |
| `ipc.cancelled` | 499 | The `signal` of the call aborted |
| `ipc.invalid` | 422 | Args or an event does not match its schema |

The host validates args and events against the schemas; no side validates a result. The error names the paths that failed and never the data. A remote validates the args of the commands its controllers serve; it does not validate events.

The host opens one channel for each mount, so one remote can have several channels at once (two outlets of the same remote), and a second mount never closes the first. A channel is `CONNECTED` or `CLOSED`. It closes with a reason: `HOST_CLOSED` when this end closed it, `PEER_CLOSED` when the other end did. When one end closes, the other end closes at once, and every call still waiting gets 503 `ipc.channel_closed`. `DirectIPCCarrier`, which moves the messages inside one page, passes them by reference: a mutation of args, a result or event data on one side shows on the other.

Some errors have no caller to answer, so the channel hands them to an `onError` option, which `IPCServer` and `IPCComponent` take and pass to every channel. It is called with `{ remote, error, event?, command? }` for event data that fails its schema, for an event handler that throws, and for a command handler that throws (the caller still gets 500 `ipc.handler_failed`). Without `onError` ARDOR logs them with the IGNIS logger, naming the remote and the event or command and never the data. With `onError`, your function replaces that log. An error inside `onError` is logged and never thrown again.

A timeout or an abort only stops the caller from waiting: the handler on the other side keeps running, and no cancel message is sent yet. The remote's end of a channel names the other side `'host'`, so a handler there receives `remote = 'host'`; a handler on the host receives the remote's name from the list.

## What is not built

- `ForeignApplication.fromBridge`.
- The plain CSS set for browsers without `@scope`.
- The iframe path for untrusted apps (`FRAME` entries).
- The handshake of the channel, heartbeats and rate limits.
