---
title: Let the apps call each other
description: Say what each app offers, answer calls, make calls, and decide who may call what.
---

# Let the apps call each other

The shell and a remote are two separate apps, so one cannot simply call a function of the other. They use a **channel**: a phone line between the shell and one remote. ARDOR opens the line when the remote opens and cuts it when the remote closes.

Two things travel over it:

| | Command | Event |
|---|---|---|
| Think of it as | A phone call: you ask and wait for the answer | An announcement: you say it and move on |
| Example | "How many items do you have?" | "The theme is now dark" |
| Gets an answer | Yes, or an error | No |

## Five pieces

| Piece | The question it answers | Who writes it |
|---|---|---|
| [Contract](#define-a-contract) | What can others ask this app, and what does it announce? | Every app that offers something |
| `IPCComponent` | Who connects the lines? | The shell, and a remote that answers calls |
| [Controller](#serve-commands-in-the-host) | What happens when a call comes in? | The app that answers |
| [Hook](#call-a-command-of-the-remote) | How do I make a call from a React component? | The app that calls |
| [Grants](#scopes-and-grants) | Who may call this? | The shell |

You can start with the first four. Add grants when a command is sensitive.

## Define a contract

A contract is like the menu of a restaurant: what you can order, and what you get. The kitchen is not on it. Other apps read the menu; only the app itself has the kitchen.

Write each app's contract once and put it in a file that both sides import. In this example the shell can give out a token and announces its theme. The inventory app counts items and announces which one the user picked:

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

What to fill in for a command:

| Field | What it is |
|---|---|
| `command` | The name that travels over the line. Unique, such as `inventory.count_items`. |
| `description` | What it does, in words. Required: people and tools read it to find the right command. |
| `request.args` | What the caller must send. Leave `request` out if nothing. |
| `response.schema` | What the caller gets back. |
| `scope` | The permission a caller needs, see [Scopes and grants](#scopes-and-grants). Leave it out and every open remote may call. |
| `rateLimit` | How often it may be called: `{ use: false }` or `{ use: true, limit, window }`. |

An event has `event`, `description` and `schema`. List it in the contract of the app that **sends** it.

The example uses zod. Any Standard Schema library works.

> [!TIP]
> Changing a contract? Add new entries and raise `version`. Do not change or remove old ones: a remote deployed last month may still use them. The shell can [refuse a wrong version](./host#check-the-version).

## Serve commands in the host

The contract says what can be asked. A controller says what happens then. Here the shell answers the token command and listens for the event of the inventory app:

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

- `bindRoute` answers a command, `bindEvent` listens for an event.
- `context.req.valid('args')` gives the arguments, already checked against the contract. A caller that sends something wrong gets `422 ipc.invalid`, and your code does not run.
- `context.json(...)` is the answer.
- `req.from` is who called: the remote's name from the list.

To announce something to every open remote at once, use the server: `server.broadcast({ configs: ShellContract.events.THEME_CHANGED, data: { mode: 'dark' } })`.

Good to know:

- One command, one handler. A second controller for the same command throws `ipc.command_duplicate`. An event may have many listeners.
- If your handler throws, the caller gets a fixed `500 ipc.handler_failed`, never your message. Your `onError` gets the real error.

### Options of IPCComponent

| Option | Default | What it does |
|---|---|---|
| `contract` | none | What this app offers, so others can [discover it](#describe-and-discover-contracts). |
| `grants` | none | Who may call commands that have a `scope`. |
| `timeout` | 10 seconds | How long a call waits for an answer (override order in [Host](./host#more-settings-for-one-remote)). |
| `rateLimit` | 100 a second | How many calls and events one line takes. |
| `onError` | logged | Gets the errors no caller sees. |
| `describe` | on | See [Describe and discover contracts](#describe-and-discover-contracts). |
| `tunnel` | off | Lets two remotes talk directly, see [Tunnels](./tunnels). |

`contract` only describes. A command is answered because a controller binds it, not because it is listed here.

The component creates one `IPCServer` and stores it under `IPCBindingKeys.SERVER`. If you stored one there yourself, it uses yours and these options do nothing.

## Serve commands in the remote

**An ARDOR remote** does it the same way as the shell: a `BaseIPCController`, plus `IPCComponent` in the remote's own application. `ForeignApplication.fromArdor` connects them to the line before your screen is drawn. When the shell calls, `req.from` is `'host'`.

**Any other remote** answers on the line itself, inside `doMount`:

```ts
import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
import { InventoryContract } from './contracts';

export const mountInventory = (opts: IForeignDoMountOptions) => {
  opts.ipc?.bind({
    command: InventoryContract.commands.COUNT_ITEMS.command,
    schema: InventoryContract.commands.COUNT_ITEMS,
    handler: (context) => {
      return context.json({ sku: 'A1', count: 42 });
    },
  });
};
```

`bind` checks the arguments first. `handle({ command, handler })` does the same without the check.

## Call a command of the remote

Now the shell wants to ask the inventory app something. It needs that remote's phone. `ForeignChannelHook` makes one, and you hand it to the outlet so it gets connected:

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
  useEffect(() => {
    return inventory.listen({
      configs: InventoryContract.events.ITEM_SELECTED,
      handler: ({ req }) => { setSelected(req.valid('data').sku); },
    });
  }, [inventory]);

  const count = () => {
    return inventory.invoke({ command: InventoryContract.commands.COUNT_ITEMS.command, args: { sku: 'A1' } });
  };
  const dark = () => {
    return inventory.emit({ configs: ShellContract.events.THEME_CHANGED, data: { mode: 'dark' } });
  };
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

What the phone can do:

| Method | What it does |
|---|---|
| `invoke({ command, args })` | Calls, and returns a promise of the answer |
| `emit({ configs, data })` | Announces an event |
| `listen({ configs, handler })` | Hears an event. Returns the function that stops listening |
| `checkLeave()` | Asks whether the user may leave, see [Leave check](./leave-check) |

`source` is you, `target` is the app you call. With both, TypeScript knows every command, its arguments and its answer. Without them everything is allowed and answers are `unknown`.

Good to know:

- **Nobody on the line yet.** Before the remote opens, after it closes, or without `IPCComponent`: `invoke` fails with `503 ipc.channel_closed`, `emit` and `listen` do nothing.
- **One phone per outlet.** If two outlets share one, the first keeps it and the log has a warning.
- **Put the phone in the `useEffect` dependencies**, as above. It changes when the line opens, and the effect then listens again. An event the remote sends while it is still drawing can be missed.
- **In `onMounted({ channel })`** use the `channel` you are given. Your own phone is connected right after.

## Call the host from the remote

The other direction. The remote uses `IPCChannelHook`:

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
    <button onClick={() => {
      return shell.invoke({ command: ShellContract.commands.GET_AUTH_TOKEN.command, args: { scope: 'read' } });
    }}>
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

With `ForeignReact.render` you do not write the `IPCChannelProvider`; it is already there. You need it only when you draw the remote yourself. A hook without a provider throws `ipc.provider_missing`.

If the remote runs on its own, without a shell, `invoke` fails with `503 ipc.channel_closed`, and `emit` and `listen` do nothing.

## Scopes and grants

Not every remote should get a token. You decide in two steps:

| Step | Where | It says |
|---|---|---|
| **Scope** | On the command, in the contract | "To call me you need `shell.token`" |
| **Grant** | On the shell's `IPCComponent` | "`inventory` has `shell.token`" |

Think of a door with a lock, and a list of who has a key. A lock without a list keeps everybody out: a command with a scope answers `403 ipc.command_forbidden` until you grant it. A command without a scope is a door without a lock: every open remote may call it.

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

// Or dynamic, built by the DI container:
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

Two ways to write the list:

| Use | When |
|---|---|
| `new IPCGrantRules({ rules })` | The list is fixed. `from` is the remote, `to` is `'host'` for the shell's commands. Names must match exactly |
| A class that extends `BaseIPCGrantProvider` | The answer depends on something: the user, the tenant, your server. It is built by the container, so it can `@inject` |

- If a command lists several scopes, one of them is enough. To require all, set `mode: IPCScopeModes.ALL`.
- The shell asks for the grant on every call. A change works at once, but a slow provider makes every call slow, so cache inside it.
- The shell itself is never asked for a scope.
- An empty name or scope throws `422 ipc.invalid`.

### What a handler knows about the call

| `context.req` | What it is |
|---|---|
| `from`, `to` | Who called, and who was called |
| `scope` | The scopes the caller was granted. Empty when the command needs none |
| `via` | `'host'`, or `'tunnel'` when another remote called directly |
| `command`, `id` | Which command, and the number of this call |
| `requestedAt` | When the call arrived, in milliseconds |
| `signal` | Aborts when the line closes |
| `valid('args')` | The arguments |

An event handler gets `event`, `from`, `to`, `via` and `valid('data')`.

## Describe and discover contracts

"Which apps are open, and what can I ask them?" The shell knows, because it reads the contract of every remote before it opens it.

| Who asks | How | Gets |
|---|---|---|
| The shell | `server.describe()` | Its own contract and every open remote's |
| A remote | `invoke` the command `foreign.describe` | The shell's contract and the other open remotes' |
| A [frame](./frames) | The same | The shell's contract only, unless you allow more |

The answer is `{ host?, remotes }`: plain JSON with each command's name, description, arguments, answer and scope. `host` is there only if you gave `IPCComponent` a `contract`.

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

| `describe` | What it does |
|---|---|
| `{ use: true }` | The default. Remotes may ask |
| `{ use: true, canFrameSeeRemotes: true }` | Frames may see the other remotes too |
| `{ use: true, maxSize }` | The largest contract a remote may bring. Default 1 MiB |
| `{ use: false }` | Remotes may not ask |

`IPCContract.describe({ contract })` turns one contract into that JSON. The argument schemas become JSON Schema (draft 2020-12) when your schema library supports it, as zod 4 does. Otherwise they are `true`, which means "anything".

### What the shell accepts from a remote

A remote's contract comes from outside, so the shell checks it before it keeps it:

- It must be plain JSON, no larger than `maxSize`.
- Names and descriptions must not be empty, and scopes and schemas must have the right shape.
- Fields it does not know are dropped.

If the check fails, the remote does not open: `422 ipc.invalid`. The shell keeps a contract in memory only, until the remote closes.

## What is checked, and what is not

| What travels | Checked? |
|---|---|
| Arguments of a command | Yes, by the side that answers. Not when it answers with `handle` |
| Data of an event sent to the shell | Yes, with `bindEvent` and with `listen`. Wrong data does not reach your handler, and `onError` gets the error |
| Data of an event sent to a remote | No |
| The answer of a command | No. Check it yourself if you do not trust the other side |

In the same page, objects are passed as they are, not copied. If one side changes an object it received, the other side sees the change.

## When a line closes or a call fails

- When either side closes, every waiting call fails with `503 ipc.channel_closed`.
- A call without an answer in time fails with `504 ipc.timeout`. The other side is not told to stop: its handler keeps running.
- An error that has no caller, such as a wrong event, goes to `onError({ remote, error, event?, command? })` of `IPCComponent`. Without it, ARDOR writes it to the log, without the data.

All codes are in the [reference](./reference#error-codes).
