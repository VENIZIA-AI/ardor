---
title: Channel between host and remote
description: Define a contract, serve commands and events on both sides, call across the channel and ask a remote before the user leaves.
---

# Channel between host and remote

Host and remote talk over one typed channel of commands (a call with a result) and events (a one-way message). Each mount gets its own channel, so two outlets of the same remote have two channels. Both sides share one contract.

## Define a contract

A contract is a value with a `version`, the commands one side serves and the events one side sends. Each command has an `args` schema (leave out `request` when it takes none) and a `response` schema. Each event has one schema. Names live in `ConstClass` classes, the IGNIS base class for groups of string constants.

Put the contracts in one file that both sides import. Here the host serves `GET_AUTH_TOKEN` and sends `THEME_CHANGED`. The remote serves `COUNT_ITEMS` and sends `ITEM_SELECTED`.

```ts file=contracts.ts
import { IPCContract } from '@venizia/ardor/host';
import { ConstClass } from '@venizia/ignis-helpers/common';
import { z } from 'zod';

export class ShellCommands extends ConstClass {
  static readonly GET_AUTH_TOKEN = 'shell.get_auth_token';
}

export class ShellEvents extends ConstClass {
  static readonly THEME_CHANGED = 'shell.theme_changed';
}

export class InventoryCommands extends ConstClass {
  static readonly COUNT_ITEMS = 'inventory.count_items';
}

export class InventoryEvents extends ConstClass {
  static readonly ITEM_SELECTED = 'inventory.item_selected';
}

export const ShellContract = IPCContract.define({
  contract: {
    version: '1',
    commands: {
      GET_AUTH_TOKEN: {
        command: ShellCommands.GET_AUTH_TOKEN,
        request: { args: z.object({ scope: z.string() }) },
        response: { schema: z.object({ token: z.string() }) },
        authorize: { remotes: ['inventory'] },
      },
    },
    events: {
      THEME_CHANGED: { event: ShellEvents.THEME_CHANGED, schema: z.object({ mode: z.string() }) },
    },
  },
});

export const InventoryContract = IPCContract.define({
  contract: {
    version: '1',
    commands: {
      COUNT_ITEMS: {
        command: InventoryCommands.COUNT_ITEMS,
        request: { args: z.object({ sku: z.string() }) },
        response: { schema: z.object({ sku: z.string(), count: z.number() }) },
      },
    },
    events: {
      ITEM_SELECTED: {
        event: InventoryEvents.ITEM_SELECTED,
        schema: z.object({ sku: z.string() }),
      },
    },
  },
});
```

The other examples on this page import from this file. Any Standard Schema library works in place of zod, such as Valibot or ArkType. ARDOR depends on none of them. `IPCContract.define` keeps the literal names, so the compiler infers each command's `args` and result and each event's `data`.

| Entry of a command | Meaning |
|---|---|
| `command` | The name that crosses the channel. |
| `request.args` | The schema of the args. |
| `response.schema` | The schema of the result. |
| `authorize.remotes` | The remotes that may call it. Any other remote gets `403 ipc.command_forbidden`. Absent: every remote may call it. |

An event entry has `event` (the name) and `schema`. Put each event in the contract of the side that sends it.

Change a contract only by adding entries, and raise `version` when you do. Nothing reads `version` by itself. The host compares the `contractVersion` of the [list entry](./host#list-the-remotes) with the one the remote states, so pass `ShellContract.version` to both.

The side that serves a command checks its args and returns `422 ipc.invalid` on a mismatch. The error names the failing paths, never the values. The host also checks the data of the events it receives. A remote does not. Nobody checks a result.

## Serve commands in the host

Extend `BaseIPCController` and mark the class with `@controller({ transport: ControllerTransports.IPC, contract })`. Bind each command in `bindRoutes()` with `bindRoute` and each event in `bindEvents()` with `bindEvent`. A command handler receives `remote` (the caller's name), the parsed `args` and a `signal` that aborts when the channel closes. An event handler receives `remote` and `data`.

```ts
import {
  BaseIPCController,
  controller,
  ControllerTransports,
  IPCBindingKeys,
  IPCComponent,
} from '@venizia/ardor';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { InventoryContract, ShellContract } from './contracts';

@controller({ transport: ControllerTransports.IPC, contract: ShellContract })
class ShellController extends BaseIPCController {
  private readonly selected = new Map<string, string>();

  override bindRoutes(): void {
    this.bindRoute({ configs: ShellContract.commands.GET_AUTH_TOKEN }).to({
      handler: ({ remote, args }) => {
        return { token: `${remote}:${args.scope}` };
      },
    });
  }

  override bindEvents(): void {
    this.bindEvent({ configs: InventoryContract.events.ITEM_SELECTED }).to({
      handler: ({ remote, data }) => {
        this.selected.set(remote, data.sku);
      },
    });
  }
}

// `Application` is your own application class, see [Host](./host#the-smallest-host).
const application = new Application();

application.controller(ShellController);
application.component(IPCComponent, {
  options: {
    timeout: { unit: DurationUnits.SECOND, value: 5 },
    onError: ({ remote, error }) => {
      reportError(new Error(`channel of ${remote} failed`, { cause: error }));
    },
  },
});

await application.start();

export const server = application.get({ key: IPCBindingKeys.SERVER });
```

`IPCComponent` finds every controller that names the IPC transport, builds one `IPCServer`, binds it under `IPCBindingKeys.SERVER` and gives it each controller. Its `timeout` is the default for calls on every channel, and a [list entry](./host#list-the-remotes) `timeout` replaces it. A framed page sets its own default in `ForeignFrame.connect`. The schemas come from `bindRoute` and `bindEvent`. The `contract` of `@controller` is not read by `IPCComponent`.

| Rule | Detail |
|---|---|
| One handler per command | Binding a command twice throws `ipc.command_duplicate`. |
| Many handlers per event | Each `bindEvent` adds one. |
| A class that is not a `BaseIPCController` | Throws `ipc.controller_invalid` when the component starts. |
| A handler that throws | The caller gets `500 ipc.handler_failed` with a fixed text, never your error's. `onError` receives the error. |
| `authorize.remotes` | Checked before the handler runs. |

## Serve commands in the remote

A remote that is an ARDOR app uses the same `BaseIPCController` and `IPCComponent`. `ForeignApplication.fromArdor` finds the `IPCServer` under `IPCBindingKeys.SERVER` and serves every controller on the channel the host handed over, before `render` runs. Inside a remote controller, `remote` is `'host'`, and `authorize.remotes` works as in the host.

```ts
import { BaseIPCController, controller, ControllerTransports } from '@venizia/ardor';
import { InventoryContract } from './contracts';

@controller({ transport: ControllerTransports.IPC, contract: InventoryContract })
export class InventoryController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: InventoryContract.commands.COUNT_ITEMS }).to({
      handler: ({ args }) => {
        return { sku: args.sku, count: 42 };
      },
    });
  }

  override bindEvents(): void {}
}
```

`bindRoute({ configs })` checks the host's args against `configs.request.args`, so the remote's bundle carries the schemas of the commands it serves. The events the host sends are not checked in the remote.

A remote that is not an ARDOR app serves a command with `ipc.bind({ command, schema, handler })` on the `opts.ipc` its `doMount` receives. `schema` is the contract entry of the command, and the channel checks the args against it before your handler runs. `ipc.handle({ command, handler })` is the same without a schema and checks nothing.

```ts
import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
import { InventoryContract } from './contracts';

export const serve = (opts: IForeignDoMountOptions): void => {
  opts.ipc?.bind({
    command: InventoryContract.commands.COUNT_ITEMS.command,
    schema: InventoryContract.commands.COUNT_ITEMS,
    handler: () => {
      return { sku: 'A1', count: 42 };
    },
  });
};
```

## Call a command of the remote

The host reaches a mount through a handle that `ForeignChannelHook` makes. Declare the hook once with the contract of the host (`source`) and of the remote (`target`), call it in the component that shows the outlet, and pass the handle to the outlet as `channel`. The compiler then checks the command name, the args and the result type.

```tsx
import { ForeignChannelHook, ForeignOutlet } from '@venizia/ardor/host';
import { useEffect, useState } from 'react';
import { InventoryContract, ShellContract } from './contracts';

const useShellToInventoryChannel = ForeignChannelHook.create<{
  source: typeof ShellContract;
  target: typeof InventoryContract;
}>();

export const Inventory = () => {
  const inventory = useShellToInventoryChannel();
  const [selected, setSelected] = useState('');

  useEffect(() => {
    return inventory.listen({
      event: InventoryContract.events.ITEM_SELECTED.event,
      handler: ({ data }) => {
        setSelected(data.sku);
      },
    });
  }, [inventory]);

  const count = async (): Promise<void> => {
    const result = await inventory.invoke({
      command: InventoryContract.commands.COUNT_ITEMS.command,
      args: { sku: 'A1' },
    });

    console.info(result.count);
  };

  return (
    <>
      <button
        onClick={() => {
          void count();
        }}
      >
        Count
      </button>
      <button
        onClick={() => {
          inventory.emit({ configs: ShellContract.events.THEME_CHANGED, data: { mode: 'dark' } });
        }}
      >
        Dark
      </button>
      <p>Selected: {selected}</p>
      <ForeignOutlet remote="inventory" basePath="/inventory" channel={inventory} />
    </>
  );
};
```

| Method of the handle | What it does |
|---|---|
| `invoke({ command, args })` | Calls a command of the remote and returns its result. |
| `emit({ configs, data })` | Sends an event of the host's contract. |
| `listen({ event, handler })` | Receives an event of the remote's contract. Returns the function that removes the handler. |
| `checkLeave()` | Asks the remote whether the user may leave, see [Ask before the user leaves](#ask-before-the-user-leaves). |

- The outlet fills the handle each time the remote mounts and empties it when the remote unmounts. Before the mount and after the unmount, `invoke` rejects with `503 ipc.channel_closed`, `emit` drops the event and `listen` does nothing. Without `IPCComponent` there is no channel and the handle stays empty.
- One handle serves one outlet. Two outlets of one remote each call the hook. Giving one handle to both logs a warning and the first outlet keeps it.
- The handle changes when a channel arrives or leaves, so list it in the dependencies of an effect that calls `listen`. A callback with an empty dependency list keeps the first handle and goes stale.
- An event the remote sends while it renders, before the host's effect has called `listen` again, is not received. Have the remote return the data from a command, or send the event after its first render.
- `onMounted({ channel })` of the outlet runs once for each mount with the host's end of the channel. Use that argument inside `onMounted`: the handle is filled just after it returns.
- Without a type argument, the handle accepts any command name and any args, and the result is `unknown`.

## Call the host from the remote

In a React remote, `IPCChannelHook.create` returns a hook typed by two contracts. `target` is the host's: its commands the remote calls and its events the remote receives. `source` is the remote's own: its events the remote emits. Wrap the remote's root in `IPCChannelProvider` with the channel that `render` received (the `ipc` option), or that `ForeignFrame.connect` returned.

```tsx
import { IPCChannelHook, IPCChannelProvider } from '@venizia/ardor/remote/react';
import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { useEffect, useState } from 'react';
import { InventoryContract, ShellContract } from './contracts';

const useInventoryToShellChannel = IPCChannelHook.create<{
  source: typeof InventoryContract;
  target: typeof ShellContract;
}>();

const Picker = () => {
  const channel = useInventoryToShellChannel();
  const [token, setToken] = useState('');

  useEffect(() => {
    return channel.listen({
      event: ShellContract.events.THEME_CHANGED.event,
      handler: ({ data }) => {
        document.documentElement.dataset.theme = data.mode;
      },
    });
  }, [channel]);

  const pick = async (): Promise<void> => {
    const result = await channel.invoke({
      command: ShellContract.commands.GET_AUTH_TOKEN.command,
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

export const Root = (props: { ipc: IForeignDoMountOptions['ipc'] }) => {
  return (
    <IPCChannelProvider channel={props.ipc}>
      <Picker />
    </IPCChannelProvider>
  );
};
```

With no channel (a plain Module Federation host, or the remote's own page opened alone), `invoke` rejects with `503 ipc.channel_closed`, `emit` drops the event and `listen` does nothing. The hook throws `ipc.provider_missing` only outside `IPCChannelProvider`. Only `ForeignOutlet` opens a channel, so a remote loaded by a plain host always runs without one.

## Ask before the user leaves

Before the host navigates away from a remote, it can ask whether the user may leave, for example because a form has unsaved changes. The command is `ForeignCommands.CHECK_LEAVE` (`foreign.check_leave`). It takes no args and returns `{ isAllowed: boolean }`.

A remote serves it with `canLeave` on `ForeignApplication.from` or `fromArdor`: a function that returns a boolean or a promise of one. A remote without `canLeave` serves no such command, and the host reads that as yes. A controller that also serves `ForeignCommands.CHECK_LEAVE` replaces `canLeave` (the last handler registered wins), so use only one.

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

The host asks with `checkLeave()` on the channel handle. Only an explicit `false` keeps the user:

| What happens | `isAllowed` |
|---|---|
| The remote returns `{ isAllowed: false }` | `false`: stay |
| It returns `true`, or anything that is not `{ isAllowed }` | `true` |
| No answer in time (`504 ipc.timeout`) | `true` |
| The command is not served (`501`) | `true` |
| The channel is closed (`503`) or there is none | `true` |
| Any other failure, such as a handler that throws (`500`) or a `422` | `true` |

A slow or broken remote never traps the user. A handle whose remote has unmounted, or has not mounted yet, returns `isAllowed: true`. The wait is an `IDuration` and comes from the first of these that is set:

1. The `timeout` of `checkLeave({ timeout })`.
2. The `leaveTimeout` of the list entry.
3. The `leaveTimeout` of `ForeignComponent`.
4. 3 seconds.

The outlet cannot stop the host's router, so the guard is yours. With React Router 7 and a data router, `useBlocker` holds the navigation while the check runs:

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

    void ask();

    return () => {
      controller.abort();
    };
  }, [blocker, orders]);

  return <ForeignOutlet remote="orders" basePath="/orders" channel={orders} />;
};
```

When the remote returns `false`, `blocker.reset()` keeps the user on the page and the remote shows its own message. A closing browser tab is not a navigation of the router. It needs `beforeunload`, which a remote cannot answer asynchronously.

## Closing, errors and timeouts

A channel is `CONNECTED` or `CLOSED`. It closes with a reason: `HOST_CLOSED` when this end closed it, `TARGET_CLOSED` when the other end did, `PING_TIMEOUT` when a [framed page stopped answering](./frame-options#heartbeat). When one end closes, the other closes at once, and each call still waiting gets `503 ipc.channel_closed`.

Some errors have no caller to reply to, and the channel hands them to the `onError` option of `IPCComponent`. It is called with `{ remote, error, event?, command? }`:

- Event data that fails its schema.
- An event handler that throws.
- A command handler that throws. The caller still gets `500 ipc.handler_failed`.

Without `onError`, ARDOR logs these errors with the remote and the event or command name, never the data. With it, your function replaces that log. An error thrown inside `onError` is logged and not thrown again.

- A timeout or an abort only stops the caller from waiting. The handler on the other side keeps running, and no cancel message is sent.
- In a remote, `remote` is `'host'`. In the host, it is the remote's name from the list.
- `DirectIPCTransport` moves messages inside one page and passes args, results and event data by reference, so a mutation on one side shows on the other.

The codes of the channel are in the [reference](./reference#error-codes).
