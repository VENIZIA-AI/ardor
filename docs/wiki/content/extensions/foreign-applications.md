---
title: Foreign applications
description: Load an app built by another team or framework into an ARDOR host as a remote, show it with ForeignOutlet, and let host and remote talk over one typed channel of commands and events. What is built and what is not.
---

# Foreign applications

A foreign application is an app that is built and deployed on its own and loaded into a host at run time through Module Federation. It can be an ARDOR app or any other app. The host keeps one list of remotes and loads the one a user opens; the remote keeps its own build, its own release and its own CSS.

This page covers what is built: the remote list and loader of the host, the component that shows a remote, the typed channel between host and remote (commands with an answer, and events), the helpers a remote uses to start, the stylesheet side of the remote, and the Vite plugin that scopes a remote's CSS. An app you do not trust runs in an iframe (see [Show an app you do not trust](#show-an-app-you-do-not-trust)). The repository holds a runnable pair: `examples/foreign-host`, an ARDOR shell, and `examples/foreign-remote`, an ARDOR remote with Tailwind 4; each README gives the run steps.

To start from zero, follow the two examples in this order: build the remote (`examples/foreign-remote`: a `ForeignApplication.fromArdor` entry, its contract and the `foreignScope` plugin), list it in the host (`examples/foreign-host/src/remotes.ts`), show it with `ForeignOutlet`, then call across the channel in both directions (the example remote asks the host for a token with `GET_AUTH_TOKEN`; the host calls `COUNT_ITEMS`, which the remote's `InventoryController` serves, through the typed channel of Call a command of the remote). To test the pair, see Test a host and a remote. Each step has its section below; the examples run as they are. 

| Entry | For | Needs |
|---|---|---|
| `@venizia/ardor` | An ARDOR app: IPC controllers, `IPCComponent`, `ForeignComponent`, `ForeignHostProvider`. They need the IGNIS kernel. | `react` for `ForeignHostProvider` |
| `@venizia/ardor/host` | The app that loads others: `ForeignOutlet`, contract helpers, channel types. No ARDOR core, react-admin or IGNIS kernel. | `react` |
| `@venizia/ardor/federation` | Remotes built apart from the host: `ForeignFederation.remote`. | `@module-federation/runtime` |
| `@venizia/ardor/frame` | Pages that run in an iframe: `ForeignFrame.remote` for the host's list. | none |
| `@venizia/ardor/remote` | The app that is loaded: `ForeignApplication`, `ForeignFrame.connect` and `syncRoute`. Loads no React. | none |
| `@venizia/ardor/remote/react` | The channel hooks of a React remote: `IPCChannelHook`, `IPCChannelProvider`. | `react` |
| `@venizia/ardor/vite` | The build of the remote. | `vite`; `postcss` only when you use `foreignScope` |

> [!WARNING]
> A remote runs as code of the host's page: it reads the same DOM, cookies and tokens as the host. List only remotes you trust. Whoever can change the list the function returns, or the files of a listed remote, can run code in the host. An app you do not trust belongs in an iframe: see [Show an app you do not trust](#show-an-app-you-do-not-trust).

## List the remotes

The host reads its remotes from a function you give it: `remotes: () => TValueOrPromise<IForeignRemote[]>`. The function returns a literal list or fetches one. Each entry is `{ name, load, contractVersion?, timeout?, rateLimit?, leaveTimeout? }`. `load` receives `{ isFresh }` and returns the remote's module (or a promise of it); the module's default export is the provider.

An app of the same build lists itself with a dynamic import: `{ name: 'inventory', load: () => import('./inventory') }`.

A remote built apart comes from `ForeignFederation.remote` in `@venizia/ardor/federation`, which needs `@module-federation/runtime`:

```ts
import { ForeignFederation } from '@venizia/ardor/federation';

ForeignFederation.remote({ name: 'inventory', entry: 'https://inventory.example.com/mf-manifest.json' });
```

`ForeignFederation.remote({ name, entry, contractVersion?, timeout?, rateLimit?, leaveTimeout?, expose? })` throws when `entry` is not an `http:` or `https:` URL, the URL of the remote's `mf-manifest.json`. `expose` is the module the remote build exposes, written as the build writes it (`./application` or `application`); without it the host loads `./application`, which is what `ForeignApplication` is built for, and an empty value throws `foreign.option_invalid`. The remote must be an ES module build.

Every entry the function returns is checked when the list is read, and a bad entry rejects with `foreign.list_unreadable`:

| Field | Rule |
|---|---|
| `name` | Starts with a lower-case letter; then lower-case letters, digits, `_` and `-`. Names are unique. |
| `load` | A function |
| `contractVersion` | A string, when present |
| `timeout` | When present, an `IDuration` (`{ unit, value }`) with a known unit and a value above 0 |
| `rateLimit` | When present, `{ use: false }` or `{ use: true, limit, window }`; the limit of this remote's channel |
| `leaveTimeout` | When present, an `IDuration` like `timeout`; how long this remote has to answer the leave check |

`timeout` sets how long a call on this remote's channel waits for an answer, in both directions for a remote of the same build or a federated one (a framed remote sets only the host's calls here; the page's own calls use `ForeignFrame.connect({ timeout })`): `{ name: 'inventory', load, timeout: { unit: 'second', value: 30 } }`. A `timeout` passed to one `invoke` beats it, and it beats the `timeout` of `IPCComponent`. Without any of them a call waits 10 seconds.

Serve each `mf-manifest.json` with `cache-control: no-cache`. A cached manifest keeps pointing the host at the old build after a deploy. The host calls the function once and keeps the result: a remote removed from the list stays loadable until the page is reloaded.

## Register the host

Register `ForeignComponent` in the host application with the list and the options every outlet shares. The component builds the loader itself, named after the application's `name`.

```tsx
import {
  AbstractArdorApplication,
  ForeignComponent,
  type IApplicationInfo,
  IPCComponent,
} from '@venizia/ardor';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { RetryBackoffStrategies, RetryJitterModes } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';
import { ForeignFederation } from '@venizia/ardor/federation';

export class Application extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shell', version: '0.0.0', description: 'The host' };
  }

  bindContext(): void {
    this.component(IPCComponent);
    this.component(ForeignComponent, {
      options: {
        remotes: async () => {
          const response = await fetch('/api/remotes');
          const rows: unknown = await response.json();

          if (!Array.isArray(rows)) {
            throw getError({ message: '[remotes] the list must be an array' });
          }

          return rows.map((row) => {
            const name = Reflect.get(Object(row), 'name');
            const entry = Reflect.get(Object(row), 'entry');

            if (typeof name !== 'string' || typeof entry !== 'string') {
              throw getError({ message: '[remotes] a row needs a name and an entry' });
            }

            return ForeignFederation.remote({ name, entry });
          });
        },
        retry: {
          maxAttempts: 3,
          backoff: {
            strategy: RetryBackoffStrategies.FIXED,
            initialDelay: { value: 500, unit: DurationUnits.MILLISECOND },
            jitter: RetryJitterModes.NONE,
          },
        },
        fallback: { loading: <p>Loading</p> },
      },
    });
  }
}
```

| Option | Meaning |
|---|---|
| `remotes` | The function above; required |
| `retry` | The IGNIS retry setting for loading; `maxAttempts` counts the first try, no `retry` is one try |
| `leaveTimeout` | How long a remote has to answer the leave check, unless its list entry says otherwise. Without it, 3 seconds |
| `heartbeat` | `{ use: true, interval?, timeout? }` notices every framed remote that stops answering; off by default; a remote's own `heartbeat` beats it |
| `identity` | `tenantId` and `userId`, shared by every outlet |
| `fallback` | `loading` and `error({ error, retry })`, shown by every outlet |
| `onError` | `({ remote, error })`, called for every failure of an outlet |

`remotes` is called once, and a failed call is tried again on the next use; `retry` covers the loading of a remote, not this call, so retry inside your function if you need it. Fetch the list from your own origin: the host loads whatever it returns. `response.json()` answers `any`, so check each row before you use it. JSON cannot carry `load`, so map each checked row through `ForeignFederation.remote` (or `ForeignFrame.remote`) as above; a row without `load` is refused with `foreign.list_unreadable`. A literal list works as well: `remotes: () => [{ name: 'inventory', load: () => import('./inventory') }]`. The host calls `load({ isFresh })` inside `retry`: `isFresh` is true on a forced reload and on every try after the first, so a loader that caches can skip its cache. `ForeignFederation.remote` registers the remote in a Module Federation instance made for that remote, forcing the registration when `isFresh` is true, and loads its `application` module. The host then calls the provider factory that is the module's default export. A provider has two functions, `render({ dom, basename })` and `destroy({ dom })`: this is the wire of the Module Federation bridge, so a remote built with the bridge loads too.

Loading and listing fail with a `normalized.code`:

| Code | Status | When |
|---|---|---|
| `foreign.remote_unknown` | 404 | The name is not in the list |
| `foreign.list_unreadable` | 502 | The list cannot be read, or an entry breaks a rule above |
| `foreign.load_failed` | 502 | Every try to load the remote failed; `cause` holds the last error |
| `foreign.provider_invalid` | 502 | The module exports no function, or the function returns no `{ render, destroy }` |

## Scope a remote's CSS

The CSS of a remote must not leak into the host. ARDOR scopes the remote's CSS when it is built, with native `@scope`. This keeps styles apart; it is not a security boundary.

What a browser run on the built package showed, so you can plan for it:

- The host's CSS still reaches the remote for any property the remote does not set itself, for example a host rule `.shared { display: flex }` also applies to a `.shared` inside the remote. `@scope` fences only the remote's own rules.
- Every build of a remote with one name uses the same scope attribute. A new build restyles the older instances of that remote that are still alive, and the last stylesheet loaded wins.
- The `<link>` that Vite's preload helper adds for the remote's CSS is never removed. It stays in `<head>` after the last unmount, and it does not grow over repeated mounts. The links the remote adds are removed. In `vite dev` the remote's CSS arrives as `<style>` tags, which ARDOR does not manage: they are scoped, so the host is unaffected, but they stay in `<head>` after unmount.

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

`ForeignApplication` attaches the stylesheets when the remote mounts; you write no code for it. It adds one `<link>` per stylesheet of the build, shared by every mount of the same remote and expose and removed when the last one leaves, and it prepares the elements the app renders into.

It creates a mount element inside the container and a portal container at the end of `<body>`, gives both the `data-foreign-scope` attribute, and copies the `class` and `data-*` attributes of `<html>` onto them, so `:root.dark`, `html.dark` and `.dark` rules keep matching. `render` gets both as `container` and `portalContainer`: render menus, dialogs and tooltips into `portalContainer`. A stylesheet that cannot be loaded rejects the mount with `foreign.stylesheet_unreadable` (502) and leaves no `<link>`.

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

An event entry has `event` (the name) and `schema`. Put an event in the contract of the side that sends it. Here the host sends `THEME_CHANGED` and the remote sends `ITEM_SELECTED`. Change a contract only by adding to it, and raise `version` when you do. Nothing reads `version` by itself: the host compares the `contractVersion` of the list entry with the one the remote states, so pass `MyContract.version` to both and the number lives in one place.

## Serve commands in the host

A host serves a contract with a controller. Extend `BaseIPCController`, bind each command in `bindRoutes()` with `bindRoute` and each event in `bindEvents()` with `bindEvent`, then mark the class with `@controller({ transport: ControllerTransports.IPC, contract })`. The handler of a command gets the caller's name, the args as the schema parsed them, and a signal that aborts when the channel closes. `BaseIPCController`, `IPCComponent`, `IPCBindingKeys`, `controller` and `ControllerTransports` all come from `@venizia/ardor`, so an app imports nothing from `@venizia/ignis-kernel/metadata`. `@venizia/ardor/host` and `@venizia/ardor/remote` carry no IGNIS kernel: the host entry exports `ForeignOutlet`, `IPCContract` and the contract and channel types; the remote entry exports `ForeignApplication`, `AbstractForeignApplication`, `ForeignFrame` and the types of a hand-written remote, and `@venizia/ardor/remote/react` holds `IPCChannelHook` and `IPCChannelProvider`.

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

`IPCComponent` finds every controller whose metadata names the IPC transport and ignores the others. It builds one `IPCServer`, binds it under `IPCBindingKeys.SERVER` and gives it each controller. The option `timeout` sets the default timeout of the calls of both ends on every channel; a remote's list entry with its own `timeout` replaces it for that remote. The option `onError` is described under the errors of the channel below. The `contract` in `@controller` is not read by `IPCComponent`: the controller's own `bindRoute` and `bindEvent` entries carry the schemas, and nobody validates the result of a command the host invokes.

| Rule | Detail |
|---|---|
| One handler per command | Binding a command twice throws `ipc.command_duplicate` |
| Many handlers per event | Each `bindEvent` adds one |
| A class that is not a `BaseIPCController` | Throws `ipc.controller_invalid` when the component starts |
| A handler that throws | The remote gets `500 ipc.handler_failed` with a fixed text, never the text of your error; `onError` hears the error |
| `authorize.remotes` | Checked before the handler runs |

## Show a remote

`ForeignHostProvider` gives the outlets below it what `ForeignComponent` holds: the loader, who the user is and what to show while a remote loads or fails. It also gives them the channel server `IPCComponent` binds; without `IPCComponent` a remote gets no channel. `ForeignOutlet` shows one remote. Render the provider inside the application's React context.

```tsx
import { ForeignHostProvider } from '@venizia/ardor';
import { ForeignOutlet } from '@venizia/ardor/host';

export const Page = (props: { tenantId: string; userId: string }) => {
  return (
    <ForeignHostProvider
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

The provider takes `identity`, `fallback` and `onError`, and a prop that is not `undefined` beats the same option of `ForeignComponent`. The `identity` in the options is fixed for the life of the application; when the tenant or the user can change, pass the `identity` prop instead. A provider without a registered `ForeignComponent`, or one registered without options, throws `500 foreign.component_unconfigured`.

| Prop of `ForeignOutlet` | Default | Meaning |
|---|---|---|
| `remote` | none | The `name` of a list entry |
| `basePath` | none | The path the remote is mounted under |
| `props` | none | Extra fields for the remote's `render` |
| `fallback` | the provider's | `loading` and `error({ error, retry })`, merged key by key |
| `identity` | the provider's | `tenantId` and `userId`, merged key by key |
| `channel` | none | The handle of a `ForeignChannelHook`, filled while the remote is mounted |
| `onMounted` | none | `({ channel })`, called each time the remote mounts; `channel` is the host's end (`undefined` without `IPCComponent`) |

A prop that is `undefined` leaves the provider's value in place; it does not wipe it. The outlet remounts the remote when `remote`, the tenant or the user changes, because its key is `remote:tenantId:userId`. The identity only forms that key: it is not passed to the remote. A change of `basePath` loads it again. A change of `props` or `onMounted` does not remount. The `retry` of the error fallback loads the remote again with `isFresh`. `onError({ remote, error })` hears every failure. An outlet outside a provider throws `foreign.host_missing`.

When a list entry has a `contractVersion`, the remote must report the same one (the `contractVersion` option of `ForeignApplication`). If it differs, nothing renders and the outlet fails with 409 `foreign.contract_mismatch`. An entry without `contractVersion` is not checked.

### Call a command of the remote

Each mount has its own channel. The host reaches it through a handle that `ForeignChannelHook` makes: declare the hook once with the contract of the host (`source`) and the contract of the remote (`target`), call it in the component that shows the outlet, and pass the handle to the outlet as `channel`. `handle.invoke({ command, args })` calls a command the remote serves, `handle.emit` sends an event of the host's contract and `handle.listen` hears an event of the remote's. The compiler checks the command name, the args and the result type. The contract adds nothing at run time: the side that serves a command checks its own args, and the host does not check the result.

```tsx
import { ForeignChannelHook, ForeignOutlet, IPCContract } from '@venizia/ardor/host';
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


const ShellContract = IPCContract.define({ contract: { version: '1', commands: {}, events: {} } });

const useShellToInventoryChannel = ForeignChannelHook.create<{
  source: typeof ShellContract;
  target: typeof InventoryContract;
}>();

export const Inventory = () => {
  const inventory = useShellToInventoryChannel();

  const refresh = async (): Promise<void> => {
    const count = await inventory.invoke({
      command: InventoryCommands.COUNT,
      args: { sku: 'A1' },
    });

    console.info(count);
  };

  return (
    <>
      <button onClick={refresh}>Refresh</button>
      <ForeignOutlet remote="inventory" basePath="/inventory" channel={inventory} />
    </>
  );
};
```

- The outlet fills the handle each time the remote mounts and empties it when the remote unmounts. Before the mount and after the unmount `invoke` rejects with `503 ipc.channel_closed`, `emit` drops the event and `listen` does nothing; an effect that calls `listen` runs again when the channel arrives, because the hook then answers a new handle.
- One handle serves one outlet. Two outlets of the same remote each call the hook. Giving one handle to two outlets logs a warning, and the first outlet keeps the handle.
- Without `IPCComponent` there is no channel, and the handle stays empty.
- The handle changes each time a channel arrives or leaves, so a guard that outlives one render (a callback with empty dependencies, a router loader defined outside React) must read the latest handle, for example by listing it in the dependencies as the example below does. An event the remote sends while it renders, before the host's effect has run `listen` again, is not heard: have the remote answer a command instead, or send the event after its first render.
- `onMounted({ channel })` still runs once each time the remote mounts, with the host's end of that channel. Use that argument inside `onMounted`: the handle is filled just after it returns. The outlet reads the prop from its latest render, so a new function on each render does not remount.
- A command the remote does not serve rejects with `501 ipc.command_unknown`.
- Without a type argument the channel accepts any command name and any args, and the result is `unknown`.
- A remote that is not an ARDOR app serves the command with `ipc.bind({ command, schema, handler })` on the `ipc` its `render` receives: `schema` is the contract entry (`InventoryContract.commands.COUNT_ITEMS`), and the channel checks the args against it before your handler runs. `ipc.handle({ command, handler })` is the same without a schema, and checks nothing.

The contract above is the remote's, written the way the page writes the host's. A real project imports both from one shared file.

## Write the remote application

A remote exposes a module whose default export is a provider. `ForeignApplication.fromArdor` makes one for a remote that is an ARDOR application: it starts the application, calls your `render`, and stops the application on destroy. `render` gets the container, the portal container, the base path, the props and `ipc`, the remote's end of the channel, which is absent when the host opens none. It answers the function that removes what it rendered. `IPCChannelHook.create` returns the React hook itself, typed by two contracts: `target` is the host's, whose commands it calls and whose events it listens to, and `source` is its own, whose events it emits. `IPCChannelProvider` is one component for every hook: give it the `ipc` that `render` received.

Each application is its own DI container, and a host and a remote share one page. An application registers only what its `artifacts()` and `features()` list, so neither binds the other's classes. The host and the remote each return `[AutoArtifacts]` from `artifacts()`, which lists the classes of their own `src`, and each adds `IgnisArtifactsVitePlugin.create()` to its own vite config.

The remote validates the args of the commands its controllers serve (see Serve commands in the remote); the host checks the args of its own commands and the events it receives, and nobody checks a result, so the data a remote's `listen` handler gets is trusted as the host sent it. The remote needs the contract only for its types. The example below repeats the contracts so it runs alone. In a project both sides import them from one package. `renderReact` stands for your own function that renders into the container.

```tsx
import { ForeignApplication } from '@venizia/ardor/remote';
import { IPCChannelHook, IPCChannelProvider } from '@venizia/ardor/remote/react';
import { IPCContract } from '@venizia/ardor/host';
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

const useInventoryToShellChannel = IPCChannelHook.create<{
  source: typeof InventoryContract;
  target: typeof ShellContract;
}>();

const Picker = () => {
  const channel = useInventoryToShellChannel();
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

The hook returns a handle with `invoke`, `emit` and `listen`. `emit` takes the event entry of the contract and its data (`{ configs, data }`), so the data is typed by the entry. `listen` answers the function that removes the handler. When there is no channel (a plain Module Federation host, or the remote's own page opened alone) `invoke` rejects with 503 `ipc.channel_closed`, `emit` drops the event and `listen` does nothing. The hook throws `ipc.provider_missing` only outside `IPCChannelProvider`. A plain Module Federation host cannot open a channel: only `ForeignOutlet` builds one, so a remote loaded by a plain host always runs without it.

These codes belong to the `foreign.*` family:

| Code | Status | When |
|---|---|---|
| `foreign.container_taken` | 409 | The host rendered the remote into a container that already holds it |

A `destroy` that runs while the remote is still rendering waits for the render, then unmounts; if the render failed, there is nothing to unmount.

## Write a remote in another framework

A remote needs no React. `ForeignApplication.from` takes a `create` function that answers an application, and `AbstractForeignApplication` is that application with the hard part done: `mount` attaches the stylesheets and makes the mount element and the portal container, `unmount` removes them. You write two methods. `doMount` renders the framework's app into `mountElement` and serves commands with `ipc.bind` and the contract entry; `doUnmount` calls the framework's own unmount. `ipc` is the same channel a React remote gets: `invoke`, `listen`, `emit`, `bind` and `handle`, with no hook or provider. The examples `examples/foreign-vue-remote` (Vue 3) and `examples/foreign-svelte-remote` (Svelte 5) and `examples/foreign-preact-remote` (Preact) do it. A framework that cannot be federated, such as the Next.js App Router, goes in a frame instead: `examples/foreign-next-app`.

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

The build is the same as for a React remote: `foreignScope`, `federation` with `cssInjection: 'manual'`, and your framework's Vite plugin. Remove everything the app added outside its elements in `doUnmount`: a `window` listener it never removes stays for every mount (the Vue example's browser test fails when one does, in a Chromium engine).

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
`ipc.bind({ command, schema, handler })`, which checks the args against `schema` the same way; `ipc.handle({ command, handler })` has no schema, and its args are not validated. Event data the host sends is not
validated in the remote.

## Ask before the user leaves a remote

Before the host navigates away from a remote, it can ask the remote whether the user may leave, for example because a form has unsaved changes. ARDOR defines the command `foreign.check_leave` for it. It takes no args, and the remote answers `{ isAllowed: boolean }`.

A remote serves it with the option `canLeave` of `ForeignApplication.from` and `ForeignApplication.fromArdor`: a function that answers a boolean, or a promise of one. The application registers the command when it renders, on the channel the host handed over. A remote without `canLeave` serves no such command, and the host reads that as yes. A controller of the remote that also serves the command `CHECK_LEAVE` replaces `canLeave`: the last handler registered wins, so use one of the two.

```tsx
import { ForeignApplication } from '@venizia/ardor/remote';
import type { AbstractArdorApplication } from '@venizia/ardor';

declare const form: { isDirty: boolean };
declare function createApplication(): AbstractArdorApplication;

export default ForeignApplication.fromArdor({
  name: 'orders',
  expose: './application',
  canLeave: () => {
    return !form.isDirty;
  },
  createApplication,
  render: () => {
    return () => undefined;
  },
});
```

The host asks with `checkLeave()` on the channel handle of the outlet. It answers `{ isAllowed }`:

| What happens | `isAllowed` |
|---|---|
| The remote answers `{ isAllowed: false }` | `false`: stay |
| The remote answers `{ isAllowed: true }`, or anything else | `true` |
| No answer within the timeout (`504 ipc.timeout`); 3 seconds unless a `leaveTimeout` or a `timeout` of the call says otherwise | `true` |
| The remote does not serve the command (`501 ipc.command_unknown`) | `true` |
| The channel is closed (`503 ipc.channel_closed`), or there is none | `true` |
| Any other failure: a handler that throws (`500`), an answer that is not `{ isAllowed }` | `true` |


Only an explicit `false` keeps the user. Every failure lets the user leave, whatever its cause: a timeout, an unserved command, a closed channel, a handler that throws (`500`), a `422` from the remote's own check of the args, or an answer that is not `{ isAllowed }`. The answer itself is never validated. A slow or broken remote never traps the user.

Call `handle.checkLeave()` from your router guard. A handle whose remote has unmounted, or has not mounted yet, has no channel and answers `isAllowed: true`. The outlet cannot stop the host's router itself, so the guard is yours. With React Router 7 and a data router, `useBlocker` holds the navigation while the check runs:

```tsx
import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { ForeignChannelHook, ForeignOutlet, IPCContract } from '@venizia/ardor/host';

const ShellContract = IPCContract.define({ contract: { version: '1', commands: {}, events: {} } });
const OrdersContract = IPCContract.define({ contract: { version: '1', commands: {}, events: {} } });

const useShellToOrdersChannel = ForeignChannelHook.create<{
  source: typeof ShellContract;
  target: typeof OrdersContract;
}>();

const isOrders = (pathname: string): boolean => {
  return pathname === '/orders' || pathname.startsWith('/orders/');
};

export const OrdersPage = () => {
  const orders = useShellToOrdersChannel();

  // Hold every navigation that leaves /orders while the remote is asked.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    return (
      isOrders(currentLocation.pathname) && !isOrders(nextLocation.pathname)
    );
  });

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      return;
    }

    const controller = new AbortController();

    const ask = async (): Promise<void> => {
      const { isAllowed } = await orders.checkLeave({ signal: controller.signal });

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
  }, [blocker, orders]);

  return <ForeignOutlet remote="orders" basePath="/orders" channel={orders} />;
};
```

When the remote answers `isAllowed: false`, `blocker.reset()` keeps the user on the page, and the remote shows its own message, such as "You have unsaved changes". A closing browser tab is not a navigation of the router: it needs the browser's `beforeunload` event, which a remote cannot answer asynchronously.

`checkLeave({ timeout })` takes another `IDuration` for one call, for example `{ unit: 'millisecond', value: 500 }`. The wait comes from the first of these that is set: the `timeout` of the call, the `leaveTimeout` of the remote's list entry, the `leaveTimeout` option of `ForeignComponent`, then 3 seconds.

## Show an app you do not trust

An app you do not trust (another team, another site) runs in an `<iframe>` with a sandbox and talks to the host over the same typed channel. The host lists it with `ForeignFrame.remote` from `@venizia/ardor/frame`; the framed page calls `ForeignFrame.connect` from `@venizia/ardor/remote`.

```ts
import { ForeignFrame } from '@venizia/ardor/frame';

export const remotes = () => {
  return [
    ForeignFrame.remote({ name: 'notes', url: 'https://notes.example/app', contractVersion: '1' }),
  ];
};
```

```tsx
import { ForeignFrame } from '@venizia/ardor/remote';
import { IPCChannelProvider } from '@venizia/ardor/remote/react';

const channel = await ForeignFrame.connect({ contractVersion: '1' });

export const App = () => {
  return (
    <IPCChannelProvider channel={channel}>
      <main>Notes</main>
    </IPCChannelProvider>
  );
};
```

| Option of `ForeignFrame.remote` | Meaning |
|---|---|
| `name` | The name in the list, as for any remote. |
| `url` | The framed page: `http:` or `https:`, on another origin than the host (the host's own is refused). |
| `contractVersion` | The version the page must state in `connect`; a different one rejects with `409 foreign.contract_mismatch`. |
| `connectTimeout` | How long the frame has to connect, as an `IDuration`. Zero or less throws. Without it, 30 seconds. |
| `timeout` | The default timeout of the host's calls to the frame. Without it, 10 seconds. The page's own calls use `timeout` of `ForeignFrame.connect`. It does not set the connect time. |
| `leaveTimeout` | How long the frame has to answer the leave check. Without it, the app's, else 3 seconds. |
| `iframe` | The attributes of the `<iframe>`: `allow`, `className`, `id`, `loading`, `title`, `referrerPolicy` and `style`. `loading: 'lazy'` keeps a frame below the visible part unloaded; it then sends no `CONNECT`, and the connect timer, which starts when `src` is set, ends in `504 foreign.frame_unreachable` after `connectTimeout`. Raise `connectTimeout` or leave `loading` out. (Run in Chrome by `make e2e-frame`.) A value given here wins over ARDOR's own (`title` is the remote's name, `referrerPolicy` is `no-referrer`); `style` is merged over `border:0;width:100%;height:100%`, so `{ height: '600px' }` keeps the border and the width. `src` and `sandbox` have their own options. |
| `heartbeat` | `{ use: true, interval?, timeout? }` notices a frame that stops answering; off by default; the entry beats the app's option. See [A frame that stops answering](#a-frame-that-stops-answering). |
| `history` | `{ use: false }` leaves the host's address bar alone: no route is written and no `NAVIGATE` is sent, while `RESIZE` and `ERROR` still work. `{ use: true, pushInterval }` sets how long a route waits before it adds an entry instead of replacing the last: 500 milliseconds without it, and 0 makes every route add one. A negative or not finite value throws. |
| `isFullyIsolated` | `true` leaves `allow-same-origin` out: the page has no origin, so no cookies and no storage, not even its own. Without it, `false`. See [A page with no origin](#a-page-with-no-origin). |
| `rateLimit` | `{ use: true, limit, window }` or `{ use: false }`: the most calls and events a frame sends. Default: 100 a second. |
| `sandbox` | Permissions beyond the base, from `ForeignFrameSandboxes`: `POPUPS`, `POPUPS_TO_ESCAPE_SANDBOX`, `DOWNLOADS`, `MODALS`, `POINTER_LOCK`, `PRESENTATION`, `ORIENTATION_LOCK`, `STORAGE_ACCESS_BY_USER_ACTIVATION`. `STORAGE_ACCESS_BY_USER_ACTIVATION` needs the page's own origin, so it does nothing with `isFullyIsolated`. Top navigation (`allow-top-navigation` and its `by-user-activation` form) has no constant: a frame that could move the host's window would undo the sandbox, so a value like that is dropped. |

The frame gets `allow-scripts allow-forms allow-same-origin` (its own origin, never the host's; `isFullyIsolated` leaves the last one out) and `referrerpolicy="no-referrer"`. The host accepts the first message from the frame's own origin and window only, then hands it one `MessagePort`; every call after that runs on the port. The host's `IPCServer` checks calls from the frame (schemas, `authorize`, timeout) as it does for a federated remote, and the framed page checks the commands it serves. A frame that reloads connects again and replaces the old port; call `connect` once in a page. The host does not check what a frame answers to a host call: check a result before you use it. The page does not know the host's origin, so its `frame-ancestors` header is what keeps other sites from framing it. A frame that does not connect in time rejects with `504 foreign.frame_unreachable`, and a page that is not in a frame with `503 foreign.frame_unreachable`; the outlet shows its fallback.

A login or a payment page that the frame opens in a new tab inherits the sandbox, so it cannot sign in. Add `ForeignFrameSandboxes.POPUPS` and `ForeignFrameSandboxes.POPUPS_TO_ESCAPE_SANDBOX` to `sandbox` for a framed page you trust with that: the new tab then runs without the sandbox.

The frame shares no cookies or storage with the host: ask the host for a token with a command. A call over the limit is answered `429 ipc.rate_limited` and an event over it is dropped; the limit is per channel, so one frame never slows another. Set it for every channel with the `rateLimit` option of `IPCComponent`, for one remote with `rateLimit` on its list entry, and for one command with `rateLimit` on its contract entry; the narrower one wins. Servers decide who may frame whom: the host's `Content-Security-Policy` `frame-src` lists the frame's origin, and the frame's `frame-ancestors` lists the host. Put an untrusted app on another site than the host: a frame on the same site shares the host's process, so a busy loop in it can freeze the host.

### What the framed page passes to `connect`

```ts
import { ForeignFrame, IPCContract } from '@venizia/ardor/remote';
import { DurationUnits } from '@venizia/ignis-helpers/common';

const InventoryContract = IPCContract.define({
  contract: { version: '1', commands: {}, events: {} },
});

declare const form: { isDirty: boolean };

const channel = await ForeignFrame.connect({
  contractVersion: InventoryContract.version,
  canLeave: () => !form.isDirty,
  connectTimeout: { value: 60, unit: DurationUnits.SECOND },
});
```

| Option of `ForeignFrame.connect` | Meaning |
|---|---|
| `contractVersion` | The version this page was built for. Pass `MyContract.version`, so the contract is the one place the number lives; the list entry and the page read the same value. |
| `canLeave` | Answers the host's leave check, as `canLeave` of `ForeignApplication.from` does; without it the host is told the page may be left. |
| `connectTimeout` | How long the host has to answer the handshake, as on `ForeignFrame.remote`. Without it, 30 seconds; zero or less throws. |
| `timeout` | The default timeout of the channel's calls. Without it, 10 seconds. |
| `rateLimit` | `{ use: true, limit, window }` or `{ use: false }`: the most calls and events the host may send on this channel. Default: 100 a second. |
| `onError` | Gets the errors that have no caller to answer, as `IPCComponent`'s `onError` does on the host. Without it ARDOR logs them. |

A framed page that does not use React needs nothing from `@venizia/ardor/host`: `@venizia/ardor/remote` also exports `ForeignContract`, `ForeignCommands`, `IPCContract` and `IPCChannelHandle`, which hold no React. The package still lists React as a peer, so a package manager installs it for a Vue, Svelte or Preact remote too.

### Serve a federated remote from its own origin

A remote loaded with Module Federation is fetched from the host's page, so its chunks must load from the remote's origin and the host must be allowed to read them. Three settings of the remote's Vite config do it; `examples/foreign-remote/.configs/builders/vite.config.ts` has all three:

| Setting | Why |
|---|---|
| `base` | An absolute URL (`http://localhost:5174/`), so a chunk loads from the remote and not from the host's page. |
| `server.origin` | The same origin, so the dev server writes absolute URLs for its assets. |
| `server.cors` and `preview.cors` | `true`, so the host's page may fetch the manifest and the chunks. |

### An ARDOR app, a Vue app or a Next.js app in a frame

The framed page of `examples/foreign-remote` (`framed.html`) is a React app with a memory router and `ForeignFrame.syncRoute`, as above. Two frameworks need a part more:

- **Vue.** `vue-router` names its parts differently from a react-router data router. `examples/foreign-vue-remote/src/framed.ts` wraps it in a small object with `state`, `subscribe` (from `afterEach`, skipping a failed navigation) and `navigate`, and passes that as `router`.
- **Next.js.** The App Router always writes the address bar with `pushState`, which would add entries to the history the host owns. `examples/foreign-next-app/app/frame-history.ts` makes `pushState` replace the entry inside a frame (`keepFrameHistoryInPlace`), and `frame-router.ts` gives `syncRoute` the router object the App Router lacks. React runs an effect twice in development: connect once for the page, because a second `connect` makes the host close the first channel.

### A page with no origin

Set `isFullyIsolated: true` for content you do not trust at all. The sandbox is then `allow-scripts allow-forms`, and the page has an opaque origin. What changes:

- What was seen (Chrome 159 and Firefox 162, in a real frame; WebKit is not tested): the page connects and answers a command, reading `localStorage` throws `SecurityError`, and `history.pushState` with another path on the same URL still works, so the page may keep a normal router. `examples/foreign-vue-remote/sealed.html` is that page, and `make e2e-frame` checks it.
- The page sends messages with the origin `null`. The host accepts `null` only from this frame's own window, and posts to `'*'`, because a page without an origin cannot be addressed. The host cannot check the address of the page.
- A login inside the page does not work: it has no cookies and no storage, and reading its own `localStorage` throws.
- Its module scripts, fonts and other fetches need CORS (`Access-Control-Allow-Origin`), because the origin is `null`.
- Do not give such a page a privileged command. The host knows only that the message came from the frame's window; `authorize.remotes` still names the remote, so list it only for commands that are safe for a page you do not trust.
- The host's `Content-Security-Policy` `frame-src` must still list the frame's URL. The page's own server answers its fetches with `Access-Control-Allow-Origin: *`, because the origin `null` cannot be named.
- A `url` on the host's own origin is still refused: with `POPUPS_TO_ESCAPE_SANDBOX` a popup would get the host's whole origin.

## Test a host and a remote

Two levels. The first runs under `bun test` and needs no browser; the second runs the real pair in Chrome.

### Test the host application

Start the host application in the test and check that its channel server is bound. `assertArdorApplicationBoots` from `@venizia/ardor/testing` starts the application and resolves everything it bound, with no network:

```ts
import { type AbstractArdorApplication, IPCBindingKeys } from '@venizia/ardor';
import { assertArdorApplicationBoots } from '@venizia/ardor/testing';

declare function createApplication(): AbstractArdorApplication;

const application = await assertArdorApplicationBoots(createApplication);
const server = application.get({ key: IPCBindingKeys.SERVER });
```

`examples/foreign-host/src/__tests__/application.test.ts` does this for the example host. The channel itself, the token command and the theme broadcast are checked in Chrome.

### Test the leave answer

`canLeave` is a plain function, so test it as one: call it with the form in each state and check the boolean. The 3 second default and the failure rules of the host's check are in Ask before the user leaves a remote; the answer must be `isAllowed: true` for each failure.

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
| `ipc.rate_limited` | 429 | A call went over the channel limit (100 a second by default); an event over it is dropped |

The host validates args and events against the schemas; no side validates a result. The error names the paths that failed and never the data. A remote validates the args of the commands its controllers serve; it does not validate events.

The host opens one channel for each mount, so one remote can have several channels at once (two outlets of the same remote), and a second mount never closes the first. A channel is `CONNECTED` or `CLOSED`. It closes with a reason: `HOST_CLOSED` when this end closed it, `TARGET_CLOSED` when the other end did, `PING_TIMEOUT` when a framed page stopped answering (see [A frame that stops answering](#a-frame-that-stops-answering)). When one end closes, the other end closes at once, and every call still waiting gets 503 `ipc.channel_closed`. `DirectIPCTransport`, which moves the messages inside one page, passes them by reference: a mutation of args, a result or event data on one side shows on the other.

Some errors have no caller to answer, so the channel hands them to an `onError` option, which `IPCComponent` takes and passes to every channel. It is called with `{ remote, error, event?, command? }` for event data that fails its schema, for an event handler that throws, and for a command handler that throws (the caller still gets 500 `ipc.handler_failed`). Without `onError` ARDOR logs them with the IGNIS logger, naming the remote and the event or command and never the data. With `onError`, your function replaces that log. An error inside `onError` is logged and never thrown again.

A timeout or an abort only stops the caller from waiting: the handler on the other side keeps running, and no cancel message is sent yet. The remote's end of a channel names the other side `'host'`, so a handler there receives `remote = 'host'`; a handler on the host receives the remote's name from the list.

### Events and history of a framed app

A framed app and its host share five events, named in `ForeignEvents` (from `@venizia/ardor/host` and `@venizia/ardor/remote`) and described by `ForeignContract` (from `@venizia/ardor/host`). An app that needs more declares its own events in its own contract.

| Event | Direction | What the host does |
|---|---|---|
| `ROUTE` `{ path }` | frame to host | Writes one history entry under the remote's `basename`. |
| `NAVIGATE` `{ path }` | host to frame | Sent when the user goes Back or Forward, and when the page says `READY`; the page moves to `path`. |
| `READY` `{}` | frame to host | The page listens for `NAVIGATE`; the host answers with the page of the address bar. `syncRoute` sends it. |
| `RESIZE` `{ height }` | frame to host | Sets the height of the `<iframe>` in pixels. |
| `ERROR` `{ message }` | frame to host | Logs the message. |

The host owns the browser history, because a frame cannot write the host's address bar. A link of the host inside the base path (`<Link to="/notes/7">`, `pushState`) reaches an open frame in a browser with the Navigation API (Chrome and Firefox do; WebKit is not tested); a browser without it follows the Back and Forward buttons only. A path from a frame is never trusted: it is a plain path: it starts with one `/`, has no query, fragment, control character, backslash or `.` and `..` segment (also percent-encoded) and is at most 2048 characters long; any other path is dropped. The host writes at most one write in each animation frame and the last path wins. It adds a new entry at most every `pushInterval` (500 ms without the option): a route sooner than that replaces the last entry, so a page cannot fill the Back button. `RESIZE` takes any finite height above zero, because a long list is taller than any number worth fixing; a page you do not trust gets a cap from the host, with `iframe: { style: { maxHeight: '2000px' } }`. When the browser refuses a write with a `SecurityError`, the host keeps the path and writes it a second later; nothing is thrown to the frame.

### A frame that stops answering

A framed page that crashed, hangs, or moved to a page that never calls `ForeignFrame.connect` stays on screen, and each call to it waits for its timeout. The heartbeat finds such a frame. It is **off by default**; turn it on for the app or for one frame:

```ts
import { ForeignComponent } from '@venizia/ardor';
import { ForeignFrame } from '@venizia/ardor/frame';
import { DurationUnits } from '@venizia/ignis-helpers/common';

// every frame of the app, in `bindContext` of the application:
// this.component(ForeignComponent, { options: { remotes, heartbeat: { use: true } } });

// one frame; its entry beats the app, so `{ use: false }` switches one frame off
export const ledger = ForeignFrame.remote({
  name: 'ledger',
  url: 'https://ledger.example/app',
  heartbeat: { use: true, interval: { unit: DurationUnits.SECOND, value: 10 } },
});

export const app = ForeignComponent;
```

The host sends a `PING` over the frame's port as soon as the frame connects (not while the tab is hidden), then one every `interval` (30 seconds without the option). The framed page answers each one with a `PONG` by itself: it writes no code, and only the page answers: a `PING` that a page sends to the host gets no reply. After `timeout` without any `PONG`, counted as `ceil(timeout / interval)` unanswered pings in a row, the frame is lost. Without `timeout` it is three intervals, so 90 seconds for the default interval. The frame is lost: the host closes the channel with the reason `PING_TIMEOUT`, so each call still waiting gets `503 ipc.channel_closed`, removes the `<iframe>`, and the outlet shows its error view with `504 foreign.frame_unreachable`, calls `onError` once, and mounts the page again when `retry` is called. A frame that reloads with another contract version after it connected is lost the same way, with the `409` and the close reason `TARGET_CLOSED`, whether the heartbeat is on or off; so is a reload whose channel cannot be handed to the page.

| Rule | What it means |
|---|---|
| `interval`, `timeout` | `IDuration`s; a bad value, or a `timeout` shorter than the `interval`, throws `foreign.option_invalid` when the app starts or the remote is listed. Without `timeout` it is three intervals |
| A hidden tab, a sleeping laptop, a late timer | no ping is sent while the tab is hidden. Any `PONG` sets the count to zero, so a healthy page has one open ping at most, and a frame is closed only after at least two unanswered pings: with `timeout` equal to `interval`, a frame that is dead from the start is closed one interval later than that |
| The host closes the channel | the heartbeat stops with it: no more pings, and no error view for a channel the host closed on purpose |
| Rate limit | `PING` and `PONG` never count against it |
| Off | no `PING` and no timer |

A `PONG` proves that the page's port is open and that its main thread is not blocked. It does not prove that the app works: a page that shows a blank screen still answers. A page that calls `channel.close()` stops answering, so with the heartbeat on the host sees it as silence; with it off nothing is seen. Leave the heartbeat off for a frame that opens `alert` or `confirm` dialogs, blocks for long, or runs under a debugger: it cannot answer meanwhile. A federated remote or a remote of the same build shares the host's page, so it has no heartbeat.

### An ARDOR app in a frame

A framed page owns no address bar: the host does. Make the page's router a memory router when it runs in a frame, and tie it to the host with `ForeignFrame.syncRoute`:

```tsx
import { ForeignFrame } from '@venizia/ardor/remote';
import { createBrowserRouter, createMemoryRouter } from 'react-router-dom';

const routes = [{ path: '/', element: <h1>Home</h1> }];
const router = ForeignFrame.isFramed() ? createMemoryRouter(routes) : createBrowserRouter(routes);

if (ForeignFrame.isFramed()) {
  const channel = await ForeignFrame.connect({ contractVersion: '1' });

  ForeignFrame.syncRoute({ channel, router });
}
```

| Member | What it does |
|---|---|
| `ForeignFrame.isFramed()` | `true` when the page runs inside any frame, not only an ARDOR host's. |
| `ForeignFrame.syncRoute({ channel, router })` | Sends `ROUTE` for each new route, moves the router on `NAVIGATE`, sends `READY`. Answers the stop function. |

A page that listens for `NAVIGATE` by hand, without `syncRoute`, must send `READY` itself once it listens: the host sends the deep link only after `READY`.

`router` is the router of `react-router-dom` (any object with `state.location.pathname`, `subscribe` and `navigate`). When the page sends `READY` (connect or reload), the host answers with `NAVIGATE` for the page the address bar shows, so a deep link or a reload opens the right page. The `examples/foreign-remote` page `framed.html` is a three-page app that does this; `make e2e-frame` drives it in Chrome, Edge, Firefox and WebKit.

### The ARDOR shell in a frame

`ArdorApplication` is the react-admin shell. react-admin 5 has no `history` prop: it makes its own router only when it finds none above it. So the page makes the memory router itself, puts the shell inside it, and hands the same router to `syncRoute`. The application is started (`await application.start()`) before the shell renders, and it has the REST and i18n options bound, as in [`admin-application.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-remote/src/admin-application.ts) and [`admin-configuration.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-remote/src/admin-configuration.ts):

```tsx
import 'reflect-metadata';

import { ArdorApplication } from '@venizia/ardor';
import { ForeignFrame } from '@venizia/ardor/remote';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

const application = new Application();

await application.start();

const channel = await ForeignFrame.connect({ contractVersion: '1' });

const router = createMemoryRouter([
  {
    path: '*',
    element: (
      <ArdorApplication
        container={application}
        suspense={<p>Loading</p>}
        resources={[{ name: 'orders', list: () => <h1>Orders</h1> }]}
      />
    ),
  },
]);

ForeignFrame.syncRoute({ channel, router });

// Render it with `createRoot(root).render(page)`: the checker of these snippets has no types for `react-dom`.
export const page = <RouterProvider router={router} />;
```

[`examples/foreign-remote/admin-framed.html`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-remote/admin-framed.html) is this page with a list and a detail page, and `make e2e-frame` drives it in Chrome: the address bar of the host follows the shell, Back works, and showing and hiding the frame twice writes no error and no warning to the console, except Chrome's notice about the base sandbox. The same page is framed four times with different options: `iframe` (`className`, `allow`, `style` merged with the base style), `history: { use: false }` (the frame moves, the address bar stays), `history` with a `pushInterval` of zero (every route adds an entry) and `loading: 'lazy'` below the fold (no request for the page, no connect and no error until it is scrolled to). The example has no sign-in: the page trusts the host that framed it, and the framework does not hand the host's user to the shell's auth provider. A framed page has [no cookies or storage shared with the host](#show-an-app-you-do-not-trust), so it asks the host for a token with a command of its own.

## Defaults of Foreign applications

Every default below can be changed, and nothing is forced. A duration is a finite value above zero (zero or more for `pushInterval`) and at most 2147483647 milliseconds, about 24 days: that is the longest delay a browser timer takes, and a longer one would fire at once, so it is refused with `foreign.option_invalid`. A value that is not in the table is a protocol value or a security rule, and the reason stands beside it.

| What | Default | Set it | At which level |
|---|---|---|---|
| Wait for a call | 10 seconds | `timeout` | `IPCComponent`, a list entry, one `invoke`; `ForeignFrame.connect` for the frame's own end |
| Calls and events of a channel | 100 in each second | `rateLimit` | `IPCComponent`, a list entry, a contract command; `ForeignFrame.connect` for the frame's own end |
| Wait for a frame to connect | 30 seconds | `connectTimeout` | `ForeignFrame.remote`; `ForeignFrame.connect` for the wait for the host |
| Wait for the leave check | 3 seconds | `leaveTimeout` | `ForeignComponent`, a list entry (`ForeignFederation.remote`, `ForeignFrame.remote`), `checkLeave({ timeout })` |
| Tries to load a remote | 1 (no retry) | `retry` | `ForeignComponent` |
| Module a federated remote exposes | `./application` | `expose` | `ForeignFederation.remote` |
| Errors without a caller | logged | `onError` | `IPCComponent`, `ForeignComponent`, `ForeignHostProvider`, `ForeignFrame.connect` |
| `<iframe>` attributes | `title` is the remote's name, `referrerPolicy` is `no-referrer`, `border:0;width:100%;height:100%` | `iframe` | `ForeignFrame.remote` |
| History sync of a frame | on, a new entry every 500 ms at most | `history` | `ForeignFrame.remote` |
| Sandbox | `allow-scripts allow-forms allow-same-origin` | `sandbox`, `isFullyIsolated` | `ForeignFrame.remote` |
| Frame without an origin | off | `isFullyIsolated` | `ForeignFrame.remote` |
| Heartbeat of a frame | off; with `use: true` a ping every 30 seconds, lost after three intervals (90 seconds) | `heartbeat` | `ForeignComponent`, `ForeignFrame.remote` (the entry wins) |

Fixed, with the reason:

| What | Value | Why |
|---|---|---|
| Length of a route a frame sends | 2048 characters | A longer route is a fault of the page; the host writes it into its address bar. |
| Sandbox tokens a frame always has | `allow-scripts allow-forms` | The frame is a page that runs; `allow-same-origin` is the one `isFullyIsolated` takes away. |
| Wait before a refused history write is tried again | 1 second | The browser refuses writes in a loop (`SecurityError`); a fixed pause keeps the host from retrying hard. |
| Module type of a federated remote | `module` | ARDOR loads the remote's exposed module as an ES module; build the remote as one. |
| Name of a remote | a lower-case letter, then lower-case letters, digits, `_` and `-` | The name builds scope and attribute names. |
| Top navigation by a frame | never allowed | A frame that moves the host's window undoes the sandbox. |
| Text of a frame's error in the host's log | 1000 characters, no control characters | A frame cannot forge a log line or fill the log. |
| Attributes of the stylesheet links | fixed by ARDOR | The scope plugin and the cleanup find the links by them. |
| The origin of the frame's `url` | never the host's | A page on the host's origin escapes the sandbox. |

## What is not built

- `ForeignApplication.fromBridge`.
- The plain CSS set for browsers without `@scope`.
