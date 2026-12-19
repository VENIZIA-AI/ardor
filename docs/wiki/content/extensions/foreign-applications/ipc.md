---
title: Channel between host and remote
description: Define a contract, serve commands and events on both sides, call across the channel and ask a remote before the user leaves.
---

# Channel between host and remote

Host and remote talk over one typed channel of commands (a call with an answer) and events (a message with none). The host opens one channel for each mount, so two outlets of the same remote have two channels. Both sides share one contract.

## Define a contract

A contract is a value: a `version`, the commands one side answers, and the events one side sends. Each command has an `args` schema (leave out `request` when it takes none) and a `response` schema. Each event has one schema. Names live in `ConstClass` classes.

```ts
import { IPCContract, type TIPCContract } from '@venizia/ardor/host';
import { ConstClass } from '@venizia/ignis-helpers/common';
import { z } from 'zod';

class ShellCommands extends ConstClass {
  static readonly GET_AUTH_TOKEN = 'shell.get_auth_token';
}

class ShellEvents extends ConstClass {
  static readonly THEME_CHANGED = 'shell.theme_changed';
}

class InventoryCommands extends ConstClass {
  static readonly COUNT_ITEMS = 'inventory.count_items';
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
    events: {},
  },
});

export type TShellContract = TIPCContract<typeof ShellContract>;
```

A schema is any object in the Standard Schema shape, so zod, valibot and arktype all work. ARDOR depends on none of them. `IPCContract.define` keeps the literal names, so the types are inferred, and `TIPCContract<typeof ShellContract>` gives each command its `args` and `result` and each event its `data`.

| Entry of a command | Meaning |
|---|---|
| `command` | The name that crosses the channel |
| `request.args` | Schema of the args |
| `response.schema` | Schema of the result |
| `authorize.remotes` | The remotes that may call it; any other gets `403 ipc.command_forbidden`. Absent: every remote may. |

An event entry has `event` (the name) and `schema`. Put an event in the contract of the side that sends it: here the host sends `THEME_CHANGED`. Change a contract only by adding to it, and raise `version` when you do. Nothing reads `version` by itself: the host compares the `contractVersion` of the list entry with the one the remote states, so pass `MyContract.version` to both and keep the number in one place. In a project, both sides import the contracts from one shared file.

The side that serves a command checks its args; nobody checks a result. The error names the paths that failed and never the data.

## Serve commands in the host

Extend `BaseIPCController`, bind each command in `bindRoutes()` with `bindRoute` and each event in `bindEvents()` with `bindEvent`, and mark the class with `@controller({ transport: ControllerTransports.IPC, contract })`. A handler gets the caller's name (`remote`), the args as the schema parsed them, and a signal that aborts when the channel closes.

```ts
import {
  BaseIPCController,
  controller,
  ControllerTransports,
  IPCBindingKeys,
  IPCComponent,
} from '@venizia/ardor';
import { IPCContract } from '@venizia/ardor/host';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { z } from 'zod';

const ShellContract = IPCContract.define({
  contract: {
    version: '1',
    commands: {
      GET_AUTH_TOKEN: {
        command: 'shell.get_auth_token',
        request: { args: z.object({ scope: z.string() }) },
        response: { schema: z.object({ token: z.string() }) },
      },
    },
    events: {},
  },
});

@controller({ transport: ControllerTransports.IPC, contract: ShellContract })
class ShellController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: ShellContract.commands.GET_AUTH_TOKEN }).to({
      handler: ({ remote, args }) => {
        return { token: `${remote}:${args.scope}` };
      },
    });
  }

  override bindEvents(): void {}
}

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

`IPCComponent` finds every controller that names the IPC transport, builds one `IPCServer`, binds it under `IPCBindingKeys.SERVER` and gives it each controller. Its `timeout` is the default for the calls of both ends on every channel; a list entry's own `timeout` replaces it. It does not read the `contract` of `@controller`: the `bindRoute` and `bindEvent` entries carry the schemas.

| Rule | Detail |
|---|---|
| One handler per command | Binding a command twice throws `ipc.command_duplicate` |
| Many handlers per event | Each `bindEvent` adds one |
| A class that is not a `BaseIPCController` | Throws `ipc.controller_invalid` when the component starts |
| A handler that throws | The caller gets `500 ipc.handler_failed` with a fixed text, never your error's; `onError` hears the error |
| `authorize.remotes` | Checked before the handler runs |

## Serve commands in the remote

A remote that is an ARDOR app uses the same `BaseIPCController` and `IPCComponent`. `ForeignApplication.fromArdor` finds the `IPCServer` under `IPCBindingKeys.SERVER` and serves every controller on the channel the host handed over, before `render` runs. Inside a remote controller, `remote` is `'host'`, and `authorize.remotes` works as in the host: a list that does not name `'host'` answers `403`.

A route bound with `bindRoute({ configs })` checks the host's args against `configs.request.args` and answers `422 ipc.invalid` when they do not match. Event data the host sends is not validated in the remote.

A remote that is not an ARDOR app serves a command with `ipc.bind({ command, schema, handler })` on the `ipc` its `render` receives. `schema` is the contract entry and the channel checks the args before your handler runs. `ipc.handle({ command, handler })` is the same without a schema and checks nothing.

## Call a command of the remote

The host reaches a mount through a handle that `ForeignChannelHook` makes. Declare the hook once with the contract of the host (`source`) and of the remote (`target`), call it in the component that shows the outlet, and pass the handle to the outlet as `channel`. The compiler then checks the command name, the args and the result type.

```tsx
import { ForeignChannelHook, ForeignOutlet, IPCContract } from '@venizia/ardor/host';
import { z } from 'zod';

const ShellContract = IPCContract.define({ contract: { version: '1', commands: {}, events: {} } });

const InventoryContract = IPCContract.define({
  contract: {
    version: '1',
    commands: {
      COUNT_ITEMS: {
        command: 'inventory.count_items',
        request: { args: z.object({ sku: z.string() }) },
        response: { schema: z.object({ sku: z.string(), count: z.number() }) },
      },
    },
    events: {},
  },
});

const useShellToInventoryChannel = ForeignChannelHook.create<{
  source: typeof ShellContract;
  target: typeof InventoryContract;
}>();

export const Inventory = () => {
  const inventory = useShellToInventoryChannel();

  const count = async (): Promise<void> => {
    const result = await inventory.invoke({
      command: InventoryContract.commands.COUNT_ITEMS.command,
      args: { sku: 'A1' },
    });

    console.info(result.count);
  };

  return (
    <>
      <button onClick={count}>Count</button>
      <ForeignOutlet remote="inventory" basePath="/inventory" channel={inventory} />
    </>
  );
};
```

The handle has `invoke({ command, args })`, `emit({ configs, data })` for an event of the host's contract, `listen({ event, handler })` for an event of the remote's (it answers the function that removes the handler), and `checkLeave`.

- The outlet fills the handle each time the remote mounts and empties it when the remote unmounts. Before the mount and after the unmount, `invoke` rejects with `503 ipc.channel_closed`, `emit` drops the event and `listen` does nothing. Without `IPCComponent` there is no channel and the handle stays empty.
- One handle serves one outlet. Two outlets of one remote each call the hook; giving one handle to both logs a warning and the first outlet keeps it.
- The handle changes when a channel arrives or leaves, so list it in the dependencies of an effect that calls `listen`.
- An event the remote sends while it renders, before the host's effect has run `listen` again, is not heard. Have the remote answer a command, or send the event after its first render.
- `onMounted({ channel })` runs once for each mount with the host's end of the channel. Use that argument inside `onMounted`: the handle is filled just after it returns.
- Without a type argument, the channel accepts any command name and any args, and the result is `unknown`.

## Call the host from the remote

In a React remote, `IPCChannelHook.create` returns a hook typed by two contracts: `target` is the host's, whose commands it calls and whose events it hears, and `source` is its own, whose events it emits. Give `IPCChannelProvider` the `ipc` that `render` received.

```tsx
import { IPCContract } from '@venizia/ardor/host';
import { IPCChannelHook } from '@venizia/ardor/remote/react';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { useState } from 'react';
import { z } from 'zod';

const ShellContract = IPCContract.define({
  contract: {
    version: '1',
    commands: {
      GET_AUTH_TOKEN: {
        command: 'shell.get_auth_token',
        request: { args: z.object({ scope: z.string() }) },
        response: { schema: z.object({ token: z.string() }) },
      },
    },
    events: {},
  },
});

const InventoryContract = IPCContract.define({ contract: { version: '1', commands: {}, events: {} } });

const useInventoryToShellChannel = IPCChannelHook.create<{
  source: typeof InventoryContract;
  target: typeof ShellContract;
}>();

export const Picker = () => {
  const channel = useInventoryToShellChannel();
  const [token, setToken] = useState('');

  const pick = async (): Promise<void> => {
    const result = await channel.invoke({
      command: ShellContract.commands.GET_AUTH_TOKEN.command,
      args: { scope: 'inventory' },
      timeout: { unit: DurationUnits.SECOND, value: 3 },
    });

    setToken(result.token);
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
```

`channel.listen({ event, handler })` hears an event of the host and answers the function that removes the handler. `channel.emit({ configs, data })` sends an event of the remote's own contract.

With no channel (a plain Module Federation host, or the remote's own page opened alone), `invoke` rejects with `503 ipc.channel_closed`, `emit` drops the event and `listen` does nothing. The hook throws `ipc.provider_missing` only outside `IPCChannelProvider`. Only `ForeignOutlet` opens a channel, so a remote loaded by a plain host always runs without one.

## Ask before the user leaves

Before the host navigates away from a remote, it can ask whether the user may leave, for example because a form has unsaved changes. The command is `foreign.check_leave`; it takes no args and answers `{ isAllowed: boolean }`.

A remote serves it with `canLeave` on `ForeignApplication.from` or `fromArdor`: a function that answers a boolean, or a promise of one. A remote without `canLeave` serves no such command, and the host reads that as yes. A controller that also serves `CHECK_LEAVE` replaces `canLeave` (the last handler registered wins), so use one of the two.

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
| The remote answers `{ isAllowed: false }` | `false`: stay |
| It answers `true`, or anything that is not `{ isAllowed }` | `true` |
| No answer in time (`504 ipc.timeout`) | `true` |
| The command is not served (`501`), the channel is closed (`503`) or there is none | `true` |
| Any other failure, such as a handler that throws (`500`) or a `422` | `true` |

A slow or broken remote never traps the user. A handle whose remote has unmounted, or has not mounted yet, answers `isAllowed: true`. The wait comes from the first of these that is set: the `timeout` of `checkLeave({ timeout })`, the `leaveTimeout` of the list entry, the `leaveTimeout` of `ForeignComponent`, then 3 seconds.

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

    ask();

    return () => {
      controller.abort();
    };
  }, [blocker, orders]);

  return <ForeignOutlet remote="orders" basePath="/orders" channel={orders} />;
};
```

When the remote answers `false`, `blocker.reset()` keeps the user on the page and the remote shows its own message. A closing browser tab is not a navigation of the router: it needs `beforeunload`, which a remote cannot answer asynchronously.

## Closing, errors and timeouts

A channel is `CONNECTED` or `CLOSED`. It closes with a reason: `HOST_CLOSED` when this end closed it, `TARGET_CLOSED` when the other end did, `PING_TIMEOUT` when a [framed page stopped answering](./frames#a-frame-that-stops-answering). When one end closes, the other closes at once, and each call still waiting gets `503 ipc.channel_closed`.

Some errors have no caller to answer: event data that fails its schema, an event handler that throws, a command handler that throws (the caller still gets `500`). The channel hands them to the `onError` option of `IPCComponent`, called with `{ remote, error, event?, command? }`. Without it ARDOR logs them, naming the remote and the event or command and never the data. With it, your function replaces that log. An error inside `onError` is logged and never thrown again.

A timeout or an abort only stops the caller from waiting: the handler on the other side keeps running, and no cancel message is sent. The remote's end names the other side `'host'`; a handler on the host receives the remote's name from the list. `DirectIPCTransport`, which moves messages inside one page, passes them by reference, so a mutation of args or data on one side shows on the other.

The codes of the channel are in the [reference](./reference#error-codes).
