---
title: Let two remotes talk directly
description: Open a direct line between two remotes, with the shell deciding who may.
---

# Let two remotes talk directly

Normally every line runs between the shell and one remote. When the shop app needs something from the inventory app, the shell would have to pass every message on.

A **tunnel** is a direct line between the two remotes. The shell only introduces them: it checks that the shop may call the inventory, hands each side one end of the line, and steps out. After that the shell does not see their messages.

## Do you need one?

| The situation | Use |
|---|---|
| A remote asks the shell for something | The normal [channel](./ipc) |
| A remote announces something the shell should react to | The normal channel |
| One remote calls another, and the shell adds nothing | A tunnel |

Start without. Add a tunnel when the shell only passes messages on.

## Four parts

| Who | Does what |
|---|---|
| The inventory app's contract | Gives the command a `scope` |
| The shell | Turns tunnels on, and grants that scope to the shop |
| The inventory app | Says it accepts tunnels |
| The shop app | Opens one and calls |

If one is missing, the tunnel does not open: see [the errors](#if-it-does-not-open). A tunnel serves **only** commands with a `scope`: talking directly must always be a decision somebody made.

### 1. The contract asks for a scope

```ts file=contracts.ts
import { IPCContract } from '@venizia/ardor/host';
import { z } from 'zod';

export const InventoryContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'What the inventory app serves.',
    commands: {
      COUNT_ITEMS: {
        command: 'inventory.count_items',
        description: 'Counts the items of a sku.',
        request: { args: z.object({ sku: z.string() }) },
        response: { schema: z.object({ sku: z.string(), count: z.number() }) },
        scope: { values: ['inventory.read'] },
      },
    },
    events: {},
  },
});
```

### 2. The shell allows it

```ts
import { type AbstractArdorApplication, IPCComponent, IPCGrantRules } from '@venizia/ardor';
import { IPCTunnels } from '@venizia/ardor/tunnel';

declare const application: AbstractArdorApplication;

application.component(IPCComponent, {
  options: {
    // The shop may use "inventory.read" at the inventory app.
    grants: new IPCGrantRules({
      rules: [{ from: 'shop', to: 'inventory', scope: ['inventory.read'] }],
    }),
    tunnel: IPCTunnels.with(),
  },
});
```

### 3. The inventory app accepts it

```tsx
import type { AbstractArdorApplication } from '@venizia/ardor';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ForeignReact } from '@venizia/ardor/remote/react';
import { ForeignTunnel } from '@venizia/ardor/remote/tunnel';
import { InventoryContract } from './contracts';

declare function createApplication(): AbstractArdorApplication;

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  contract: InventoryContract,
  tunnel: ForeignTunnel.serve({
    // Optional: a last word for the inventory app itself.
    accept: ({ from }) => {
      return from === 'shop';
    },
  }),
  createApplication,
  render: ForeignReact.render({
    component: () => <p>Inventory</p>,
  }),
});
```

The controllers of the inventory app answer the tunnel too, so it needs `IPCComponent` and a [controller](./ipc#serve-commands-in-the-remote) for the command, as for any call. You write no second handler. In such a handler `context.req.via` is `'tunnel'` and `context.req.from` is `'shop'`.

A remote made with `ForeignApplication.from` has no controllers. It answers in `ForeignTunnel.serve({ accept, onOpen })`: `onOpen` receives the `channel`, and you call `channel.handle({ command, scope, handler })` on it.

### 4. The shop opens it and calls

```ts
import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
import { ForeignTunnel } from '@venizia/ardor/remote/tunnel';
import { InventoryContract } from './contracts';

export const countItems = async (ipc: NonNullable<IForeignDoMountOptions['ipc']>) => {
  const inventory = await ForeignTunnel.open({
    channel: ipc,
    to: 'inventory',
    contract: InventoryContract,
  });

  try {
    return await inventory.invoke({
      command: InventoryContract.commands.COUNT_ITEMS.command,
      args: { sku: 'A1' },
    });
  } finally {
    inventory.close();
  }
};
```

In a React remote, `ipc` is a prop of your component. It is absent when the shell opened no line, so check it first.

If you call often, keep the tunnel open and close it when your screen closes.

## What happens when it opens

1. The shop asks the shell for a tunnel to `inventory`.
2. The shell checks that `inventory` is open, and which scopes the shop has there.
3. The shell offers the line to the inventory app, which accepts or refuses.
4. Each side gets one end, and the shop shows a one-time ticket to prove it is the one the shell sent.
5. They talk. The shell keeps no end of the line.

When one remote closes, the shell tells the other, and its tunnel closes too.

## If it does not open

| Error | It usually means |
|---|---|
| `403 ipc.command_forbidden` | No grant, no `scope` on the commands, no `tunnel` option on the other remote, or `accept` said no |
| `501 ipc.command_unknown` | The shell has no `tunnel` option |
| `404 ipc.tunnel_not_found` | The other remote is not open, or it has no `contract` |
| `409 ipc.tunnel_ambiguous` | The other remote is open twice, so the shell cannot choose |
| `409 ipc.tunnel_failed` | The handshake was denied (different contract version, ticket or sender mismatch, or `onOpen` threw), or the other side did not answer in time |
| `422 ipc.invalid` | A remote tried to open a tunnel to itself or to `'host'` |

An answer that does not match the contract also gives `422 ipc.invalid`: unlike a normal call, a tunnel checks answers too.

## Options and limits

| `IPCTunnels.with` | Default | What it does |
|---|---|---|
| `ticketTimeout` | 10 seconds | How long the two sides have to meet |
| `canFrameTunnel` | `false` | Lets a [frame](./frames) open and accept tunnels |

- A frame is refused before the shell looks anything up, so it cannot find out which remotes are open. With `canFrameTunnel: true` a framed page passes `tunnel` to `ForeignFrame.connect`, next to `contract`.
- The scopes are fixed when a tunnel opens. If you take a grant away, open tunnels keep it; only a new tunnel is refused.
- The number of tunnels is not limited. The `rateLimit` of the line to the shell limits how fast a remote can ask for them.
- The tunnel code has import paths of its own, so an app without tunnels does not load it.

> [!NOTE]
> A tunnel does not encrypt anything. Two remotes in one page already share that page. What it gives you is order: the shell's permission, a line that only these two use, and checks on both ends.
