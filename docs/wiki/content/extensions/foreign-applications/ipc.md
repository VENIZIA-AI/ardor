---
title: Channel between host and remote
description: Define a contract, serve commands and events on both sides, and call across the typed IPC channel.
---

# Channel between host and remote

Host and remote share one typed channel of commands (request/response) and events (one-way). Each mount gets its own channel.

## Define a contract

Put shared contracts in a file both sides import. Any Standard Schema library works (zod shown; ARDOR depends on none). Names live in `ConstClass` subclasses:

```ts file=contracts.ts
import { IPCContract } from '@venizia/ardor/host';
import { ConstClass } from '@venizia/ignis-helpers/common';
import { z } from 'zod';

export class ShellCommands extends ConstClass { static readonly GET_AUTH_TOKEN = 'shell.get_auth_token'; }
export class ShellEvents extends ConstClass { static readonly THEME_CHANGED = 'shell.theme_changed'; }
export class InventoryCommands extends ConstClass { static readonly COUNT_ITEMS = 'inventory.count_items'; }
export class InventoryEvents extends ConstClass { static readonly ITEM_SELECTED = 'inventory.item_selected'; }

export const ShellContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'What the shell serves and sends.',
    commands: {
      GET_AUTH_TOKEN: {
        command: ShellCommands.GET_AUTH_TOKEN,
        description: 'Gives a remote a token for a scope.',
        request: { args: z.object({ scope: z.string() }) },
        response: { schema: z.object({ token: z.string() }) },
        scope: { values: ['shell.token'] },
      },
    },
    events: {
      THEME_CHANGED: {
        event: ShellEvents.THEME_CHANGED,
        description: 'The shell changed its theme.',
        schema: z.object({ mode: z.string() }),
      },
    },
  },
});

export const InventoryContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'What the inventory app serves and sends.',
    commands: {
      COUNT_ITEMS: {
        command: InventoryCommands.COUNT_ITEMS,
        description: 'Counts the items of a sku.',
        request: { args: z.object({ sku: z.string() }) },
        response: { schema: z.object({ sku: z.string(), count: z.number() }) },
      },
    },
    events: {
      ITEM_SELECTED: {
        event: InventoryEvents.ITEM_SELECTED,
        description: 'The user selected an item.',
        schema: z.object({ sku: z.string() }),
      },
    },
  },
});
```

| Command entry | Meaning |
|---|---|
| `command` | Wire name |
| `description` | Required non-blank text of what the command is for (`IPCContract.define` throws `422 ipc.invalid` when blank) |
| `request.args` / `response.schema` | Argument (omit if none) and result schemas |
| `scope.mode` | `IPCScopeModes.ANY` (default: some value granted) or `IPCScopeModes.ALL` (every value granted) |
| `scope.values` | Required non-empty list of non-blank scope strings (callers short of the scope get `403 ipc.command_forbidden`; omit `scope` to open the command to every mounted remote) |
| `rateLimit` | `{ use: false }` or `{ use: true, limit, window }` |

The contract itself also requires a non-blank `description`, and event entries hold `{ event, description, schema }` on the sending side. Only add entries and bump `version`. A remote states its version through `contract.version`; pass the matching version as `contractVersion` on the host's [list entry](./host#list-the-remotes). Servers validate command args (`422 ipc.invalid`, paths only, never values); the host validates incoming event data (remotes do not); results are not validated.

## Serve commands in the host

Extend `BaseIPCController`, decorate with `@controller({ transport: ControllerTransports.IPC, contract })`, bind commands with `bindRoute` in `bindRoutes()`, and bind events with `bindEvent` in `bindEvents()`. Handlers receive one context: `context.req.valid('args')` and `context.json(result)` for commands, or `context.req.valid('data')` for events.

```ts
import {
  type AbstractArdorApplication,
  BaseIPCController,
  controller,
  ControllerTransports,
  IPCBindingKeys,
  IPCComponent,
} from '@venizia/ardor';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { InventoryContract, ShellContract } from './contracts';

declare const application: AbstractArdorApplication;
declare const reportError: (error: Error) => void;

@controller({ transport: ControllerTransports.IPC, contract: ShellContract })
class ShellController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: ShellContract.commands.GET_AUTH_TOKEN }).to({
      handler: (context) => {
        const { scope } = context.req.valid('args');

        return context.json({ token: `${context.req.from}:${scope}` });
      },
    });
  }

  override bindEvents(): void {
    this.bindEvent({ configs: InventoryContract.events.ITEM_SELECTED }).to({
      handler: ({ req }) => {
        const data = req.valid('data');
        // Handle event from `req.from` with validated `data.sku`.
        void data.sku;
      },
    });
  }
}

application.controller(ShellController);
application.component(IPCComponent, {
  options: {
    timeout: { unit: DurationUnits.SECOND, value: 5 },
    onError: ({ remote, error }) => reportError(getError({ message: `channel of ${remote} failed`, cause: error })),
  },
});
await application.start();
export const server = application.get({ key: IPCBindingKeys.SERVER });
```

`IPCComponent` binds one `IPCServer` at `IPCBindingKeys.SERVER` with default `rateLimit` (100 calls and events per second) and `timeout` (10 s when absent; a remote list entry or `ForeignFrame.connect` overrides it). It also accepts `contract` (the shell's contract), `grants` (an `IPCGrantRules`, any `IIPCGrantProvider`, or a `BaseIPCGrantProvider` class), and `describe` (`{ use: true }` by default; `{ use: false }` turns `foreign.describe` off; `canFrameSeeRemotes: true` lets frames read other remotes; `maxSize` is an `ISize` capping a remote's contract at load, default 1 MiB). If a server is already bound at `IPCBindingKeys.SERVER`, `IPCComponent` leaves it unchanged. Schemas come from `bindRoute`/`bindEvent`; `@controller`'s `contract` is not read by `IPCComponent`.

| Rule | Detail |
|---|---|
| Duplicate command | Throws `ipc.command_duplicate` |
| Multiple event handlers | Each `bindEvent` adds one |
| Non-`BaseIPCController` | Throws `ipc.controller_invalid` at start |
| Handler throws | Caller receives fixed `500 ipc.handler_failed` (never your message); `onError` gets the error |
| `scope` | Checked before the handler runs against what the grant provider answers |

## Scopes and grants

Each command may declare `scope: { mode?, values }`. `mode` is `IPCScopeModes.ANY` (default: at least one listed scope must be granted) or `IPCScopeModes.ALL` (every listed scope must be granted). `values` must be non-empty with no blank text, or `IPCContract.define` and `IPCDescription.parse` throw `422 ipc.invalid`.

Set `grants` on `IPCComponent` or `IPCServer`:

- `new IPCGrantRules({ rules: [{ from, to, scope: [...] }] })`: a fixed list matched exactly (no wildcards; `to` is `'host'` for shell commands). Blank names or scopes throw `422 ipc.invalid`.
- A `BaseIPCGrantProvider` subclass implementing `resolve({ from, to })`: `IPCComponent` builds it through the container as a singleton, so it may `@inject` dependencies.

The shell asks `grants` on every call of a scoped command (no per-channel cache, so changes take effect at once; a slow provider caches inside itself). Granted scopes are kept to those some shell command asks for. Without `grants`, every scoped command answers `403 ipc.command_forbidden`; commands without `scope` stay open to every mounted remote.

```ts
import {
  type AbstractArdorApplication,
  BaseIPCGrantProvider,
  type IIPCGrantQuery,
  IPCComponent,
  IPCGrantRules,
} from '@venizia/ardor';
import { inject } from '@venizia/ignis-inversion';
import { ShellContract } from './contracts';

declare const application: AbstractArdorApplication;

// Static rules (exact match, no wildcards):
const rules = new IPCGrantRules({
  rules: [{ from: 'inventory', to: 'host', scope: ['shell.token'] }],
});

// Or a DI-managed provider:
declare class PolicyService {
  scopesFor(opts: IIPCGrantQuery): string[];
}

class PolicyGrantProvider extends BaseIPCGrantProvider {
  constructor(@inject({ target: PolicyService }) private policy: PolicyService) {
    super();
  }

  override resolve(opts: IIPCGrantQuery): string[] {
    return this.policy.scopesFor(opts);
  }
}

application.component(IPCComponent, {
  options: { contract: ShellContract, grants: PolicyGrantProvider },
});
export { rules };
```

### The handler context

Handlers receive one context object shaped like an IGNIS HTTP handler's:

- **Commands:** `context.req` carries `command`, `from` (the old `remote`), `to`, `via` (`'host'` or `'tunnel'`), `scope` (the granted scopes kept for this side; `[]` for an unscoped command), `id`, `requestedAt` (ms since the epoch), `signal`, and `valid('args')`. Return `context.json(result)`.
- **Events:** `{ req }` carries `event`, `from`, `to`, `via`, and `valid('data')`.

## Serve commands in the remote

ARDOR remotes use the same `BaseIPCController` and `IPCComponent`: `ForeignApplication.fromArdor` serves `IPCBindingKeys.SERVER` before `render` (`req.from` is `'host'`). `bindRoute` validates incoming args against `configs.request.args`; host events are not validated on the remote.

Non-ARDOR remotes use `opts.ipc.bind({ command, schema, handler })` (validates args) or `opts.ipc.handle({ command, handler })` (no validation) inside `doMount`:

```ts
import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
import { InventoryContract } from './contracts';

export const mountInventory = (opts: IForeignDoMountOptions) => {
  opts.ipc?.bind({
    command: InventoryContract.commands.COUNT_ITEMS.command,
    schema: InventoryContract.commands.COUNT_ITEMS,
    handler: (context) => context.json({ sku: 'A1', count: 42 }),
  });
};
```

## Call a command of the remote

Create a typed hook with `ForeignChannelHook.create<{ source, target }>()`, call it in the component rendering `<ForeignOutlet>`, and pass the handle as `channel`:

```tsx
import React, { useEffect, useState } from 'react';

import { ForeignChannelHook, ForeignOutlet } from '@venizia/ardor/host';
import { InventoryContract, ShellContract } from './contracts';

const useShellToInventoryChannel = ForeignChannelHook.create<{
  source: typeof ShellContract;
  target: typeof InventoryContract;
}>();

export const Inventory = () => {
  const [selected, setSelected] = useState('');
  const inventory = useShellToInventoryChannel();
  useEffect(() => inventory.listen({
    event: InventoryContract.events.ITEM_SELECTED.event,
    handler: ({ req }) => { setSelected(req.valid('data').sku); },
  }), [inventory]);

  const count = () => inventory.invoke({ command: InventoryContract.commands.COUNT_ITEMS.command, args: { sku: 'A1' } });
  const dark = () => inventory.emit({ configs: ShellContract.events.THEME_CHANGED, data: { mode: 'dark' } });
  return (
    <>
      <p>{selected}</p>
      <button onClick={count}>Count</button>
      <button onClick={dark}>Dark</button>
      <ForeignOutlet remote="inventory" basePath="/inventory" channel={inventory} />
    </>
  );
};
```

Handle methods: `invoke({ command, args })`, `emit({ configs, data })`, `listen({ event, handler })` (returns unsubscribe), and `checkLeave()` (see [Ask before the user leaves](./leave-check)).

- Before mount, after unmount, or without `IPCComponent`, `invoke` rejects with `503 ipc.channel_closed`, `emit` drops, and `listen` is a no-op.
- One handle per outlet (reusing logs a warning; the first outlet keeps it).
- Include the handle in `useEffect` deps; events emitted during render before `listen` re-subscribes are missed.
- Inside `onMounted({ channel })`, use the argument (the handle fills right after `onMounted` returns).
- Without a type argument, any command/args are accepted and results are `unknown`.

## Call the host from the remote

In React remotes, create a hook with `IPCChannelHook.create<{ source, target }>()` (`target` = host, `source` = remote) and wrap the root in `<IPCChannelProvider channel={props.ipc}>`. Calling the hook outside the provider throws `ipc.provider_missing`; without a channel (plain Module Federation host or standalone page), `invoke` rejects with `503 ipc.channel_closed`, `emit` drops, and `listen` does nothing.

```tsx
import React from 'react';

import { IPCChannelHook, IPCChannelProvider } from '@venizia/ardor/remote/react';
import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
import { InventoryContract, ShellContract } from './contracts';

const useInventoryToShellChannel = IPCChannelHook.create<{
  source: typeof InventoryContract;
  target: typeof ShellContract;
}>();

const Picker = () => {
  const shell = useInventoryToShellChannel();

  return (
    <button onClick={() => shell.invoke({ command: ShellContract.commands.GET_AUTH_TOKEN.command, args: { scope: 'read' } })}>
      Token
    </button>
  );
};

export const Root = (props: { ipc: IForeignDoMountOptions['ipc'] }) => (
  <IPCChannelProvider channel={props.ipc}>
    <Picker />
  </IPCChannelProvider>
);
```

## Describe and discover contracts

`IPCContract.describe({ contract })` returns plain JSON (no functions): `{ version, description, commands, events }`, matching `IIPCContractDescription`. Each command has `name` (wire name), `description`, `input` (omitted when the command has no `request`), `output`, and `scope` (`{ mode, values }`, omitted when every remote may call the command). Each event has `name`, `description`, and `data`.

- Schemas use Standard JSON Schema draft 2020-12 (`~standard.jsonSchema.input` / `output`, which zod 4 provides). When a schema has no `jsonSchema` member or conversion throws (for example `z.custom()`), the value is `true` (JSON Schema "any value").
- Both `IPCContract.define` and `IPCContract.describe` throw `422 ipc.invalid` synchronously when any `description` is blank, naming every blank entry.
- `IIPCContractDescription`, `IIPCCommandDescription`, `IIPCEventDescription`, and `TIPCJSONSchema` are exported from `@venizia/ardor`, `@venizia/ardor/host`, and `@venizia/ardor/remote`. `IPCScopeModes` and `IIPCScope` are exported from `@venizia/ardor/host` and `@venizia/ardor/remote`; `IPCGrantRules`, `BaseIPCGrantProvider`, `IIPCGrantProvider`, `IIPCGrantRule`, and `IIPCGrantQuery` are exported from `@venizia/ardor`. See the [0.5.2 changelog](../../changelogs/0.5.2/log.md) for migration notes.

```ts
import { type AbstractArdorApplication, IPCComponent } from '@venizia/ardor';
import { IPCContract } from '@venizia/ardor/host';
import { InventoryContract, ShellContract } from './contracts';

declare const application: AbstractArdorApplication;
application.component(IPCComponent, {
  options: { contract: ShellContract, describe: { use: true, canFrameSeeRemotes: true } },
});

const description = IPCContract.describe({ contract: InventoryContract });
export const countInput = description.commands[0]?.input;
```

### Built-in `foreign.describe` command

The host reads each remote's contract at load (before render) from the provider or connect handshake and stores it in `IPCServer` until the remote's last channel closes (in memory only; no persistence). Remotes do not serve `foreign.describe`; every channel opened by `IPCServer` serves `foreign.describe` to remotes unless `describe: { use: false }` is set. The response (`IIPCServerDescription`) contains `{ host?, remotes }` (`host` is omitted when the server has no `contract`):

| Caller | `host` | `remotes` |
|---|---|---|
| Direct remote | Every shell command with its `scope`, all events | Other mounted remotes (not itself), complete with each command's `scope` |
| Frame remote (default) | Same as direct | `{}` |
| Frame remote with `describe: { use: true, canFrameSeeRemotes: true }` | Same as direct | Same as direct |

On the host itself, `server.describe()` returns `IIPCServerDescription` with each command's `scope` for both `host` and every loaded remote.

### Contract parsing limits (`IPCDescription.parse`)

Because a remote or frame contract is untrusted and can be shown to other remotes, the host parses it at load with `IPCDescription.parse`:

- Must succeed with `JSON.stringify` (cycles or `BigInt` throw) and fit within `describe.maxSize` (an `ISize`, default 1 MiB of UTF-8 JSON bytes).
- Parsed into a new object containing only `version`, `description`, `commands[{ name, description, input?, output, scope? }]`, and `events[{ name, description, data }]`. Extra keys are dropped.
- Strings must be non-blank, `scope.mode` must be `'any'` or `'all'` and `scope.values` must be non-empty strings without blank text, and schemas must be a plain object or `true` (missing `output`/`data` becomes `true`). Anything else fails the mount before render with `422 ipc.invalid`.

## Tunnels

Two federated remotes can talk directly over a `MessageChannel` allocated by the shell. Both halves live in their own entries so apps without tunnels do not bundle them: `@venizia/ardor/tunnel` (`IPCTunnels`) for the shell, and `@venizia/ardor/remote/tunnel` (`ForeignTunnel`) for remotes.

Built-in commands (`IPCTunnelNames`):

- `foreign.tunnel`: caller asks the shell for a tunnel to another remote (`to`).
- `foreign.tunnel_offer`: shell offers the callee's port, granted scopes, and a one-time ticket.
- `foreign.tunnel_close`: shell notifies the surviving side when the other remote unmounts.

How it runs:

1. The shell verifies `to` is mounted once (`404 ipc.tunnel_not_found`, `409 ipc.tunnel_ambiguous`), resolves `grants` fresh for `{ from, to }`, and keeps only scopes used by some command of the callee's contract. If none remain, it returns `403 ipc.command_forbidden` before creating a `MessageChannel`.
2. The shell offers the callee `foreign.tunnel_offer`. A callee without a `tunnel` option, still starting, or whose `accept({ from, scope })` returns `false` answers `403`.
3. The shell returns the caller its port and one-time ticket and keeps no port reference. On the raw port, the caller sends `ardor.tunnel.hello` with `{ ticket, from, contractVersion }`; the callee replies `ardor.tunnel.ready` or `ardor.tunnel.denied` within `ticketTimeout` (default 10 s), otherwise the caller rejects with `409 ipc.tunnel_failed`.
4. Both sides run with `context.req.via === 'tunnel'`. A tunnel serves only commands with a `scope`, checked against the scopes it was opened with (unscoped commands answer `403`, built-ins answer `501`).
5. The caller validates every result against the callee's response schema and returns the validated value (`422 ipc.invalid` on mismatch). The returned handle also has `close()`.

Tunnel names are never `'host'`, and self-tunnels fail with `422 ipc.invalid`. A framed page can be either end of a tunnel only when the shell sets `IPCTunnels.with({ canFrameTunnel: true })` (off by default: a framed caller is refused with `403 ipc.command_forbidden` before any lookup so it cannot probe mounted remotes). Over a frame's `MessagePort` wire, the tunnel's `MessagePort` crosses in an explicit `transfer` list (the offer to the callee and the answer to the caller); nothing scans args or results. There is no count cap on open tunnels; the channel's `rateLimit` bounds how fast a remote can ask.

> [!NOTE]
> Inside one page, a tunnel adds no encryption. The protection comes from the shell's grant, one `MessageChannel` per pair, and checks on both ends.

```ts
import { type AbstractArdorApplication, IPCComponent, IPCGrantRules } from '@venizia/ardor';
import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
import { ForeignTunnel } from '@venizia/ardor/remote/tunnel';
import { IPCTunnels } from '@venizia/ardor/tunnel';
import { InventoryContract, ShellContract } from './contracts';

declare const application: AbstractArdorApplication;
application.component(IPCComponent, {
  options: {
    contract: ShellContract,
    grants: new IPCGrantRules({
      rules: [{ from: 'shop', to: 'inventory', scope: ['inventory.read'] }],
    }),
    tunnel: IPCTunnels.with(),
  },
});

export const openInventory = async (ipc: NonNullable<IForeignDoMountOptions['ipc']>) => {
  const handle = await ForeignTunnel.open({ channel: ipc, to: 'inventory', contract: InventoryContract });
  const result = await handle.invoke({ command: InventoryContract.commands.COUNT_ITEMS.command, args: { sku: 'A1' } });
  handle.close();

  return result;
};
```

## Closing, errors and timeouts

Channel state is `CONNECTED` or `CLOSED`, with close reasons `HOST_CLOSED`, `TARGET_CLOSED`, or `PING_TIMEOUT` (see [heartbeat](./frame-options#heartbeat)). Closing one end closes the other and rejects pending calls with `503 ipc.channel_closed`.

Errors without a caller (invalid event data, thrown event handler, or thrown command handler) go to `IPCComponent`'s `onError({ remote, error, event?, command? })`; without it, ARDOR logs them without data (errors thrown inside `onError` are logged and swallowed).

- Timeouts and aborts only stop waiting; the remote handler keeps running (no cancel message).
- `req.from` is `'host'` in a remote and the remote's name in the host.
- In-page remotes use `DirectIPCTransport` (passes objects by reference, so mutations leak across sides); frames use `MessagePort`.
- Full error codes: [reference](./reference#error-codes).
