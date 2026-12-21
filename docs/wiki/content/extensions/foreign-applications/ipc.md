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
        authorize: { remotes: ['inventory'] },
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
| `request.args` / `response.schema` | Argument (omit if none) and result schemas |
| `authorize.remotes` | Allowed remotes (others get `403 ipc.command_forbidden`; omitted allows all) |
| `rateLimit` | `{ use: false }` or `{ use: true, limit, window }` |

Event entries hold `{ event, schema }` on the sending side. Only add entries and bump `version` (pass `ShellContract.version` to both the host's [list entry](./host#list-the-remotes) and the remote). Servers validate command args (`422 ipc.invalid`, paths only, never values); the host validates incoming event data (remotes do not); results are not validated.

## Serve commands in the host

Extend `BaseIPCController`, decorate with `@controller({ transport: ControllerTransports.IPC, contract })`, bind commands with `bindRoute` in `bindRoutes()`, and bind events with `bindEvent` in `bindEvents()`. Handlers receive `{ remote, args, signal }` (commands) or `{ remote, data }` (events).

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
      handler: ({ remote, args }) => ({ token: `${remote}:${args.scope}` }),
    });
  }

  override bindEvents(): void {
    this.bindEvent({ configs: InventoryContract.events.ITEM_SELECTED }).to({
      handler: ({ remote, data }) => {
        // Handle event from `remote` with validated `data.sku`.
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

`IPCComponent` binds one `IPCServer` at `IPCBindingKeys.SERVER` with default `rateLimit` (100 calls and events per second) and `timeout` (10 s when absent; a remote list entry or `ForeignFrame.connect` overrides it). Schemas come from `bindRoute`/`bindEvent`; `@controller`'s `contract` is not read by `IPCComponent`.

| Rule | Detail |
|---|---|
| Duplicate command | Throws `ipc.command_duplicate` |
| Multiple event handlers | Each `bindEvent` adds one |
| Non-`BaseIPCController` | Throws `ipc.controller_invalid` at start |
| Handler throws | Caller receives fixed `500 ipc.handler_failed` (never your message); `onError` gets the error |
| `authorize.remotes` | Checked before the handler runs |

## Serve commands in the remote

ARDOR remotes use the same `BaseIPCController` and `IPCComponent`: `ForeignApplication.fromArdor` serves `IPCBindingKeys.SERVER` before `render` (`remote` is `'host'`). `bindRoute` validates incoming args against `configs.request.args`; host events are not validated on the remote.

Non-ARDOR remotes use `opts.ipc.bind({ command, schema, handler })` (validates args) or `opts.ipc.handle({ command, handler })` (no validation) inside `doMount`:

```ts
import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
import { InventoryContract } from './contracts';

export const mountInventory = (opts: IForeignDoMountOptions) => {
  opts.ipc?.bind({
    command: InventoryContract.commands.COUNT_ITEMS.command,
    schema: InventoryContract.commands.COUNT_ITEMS,
    handler: () => ({ sku: 'A1', count: 42 }),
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
    handler: ({ data }) => setSelected(data.sku),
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

## Closing, errors and timeouts

Channel state is `CONNECTED` or `CLOSED`, with close reasons `HOST_CLOSED`, `TARGET_CLOSED`, or `PING_TIMEOUT` (see [heartbeat](./frame-options#heartbeat)). Closing one end closes the other and rejects pending calls with `503 ipc.channel_closed`.

Errors without a caller (invalid event data, thrown event handler, or thrown command handler) go to `IPCComponent`'s `onError({ remote, error, event?, command? })`; without it, ARDOR logs them without data (errors thrown inside `onError` are logged and swallowed).

- Timeouts and aborts only stop waiting; the remote handler keeps running (no cancel message).
- `remote` is `'host'` in a remote and the remote's name in the host.
- In-page remotes use `DirectIPCTransport` (passes objects by reference, so mutations leak across sides); frames use `MessagePort`.
- Full error codes: [reference](./reference#error-codes).
