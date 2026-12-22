---
title: Foreign applications
description: Split one big app into a shell and small apps, and let them open each other's screens and call each other.
---

# Foreign applications

Your admin app has grown: orders, inventory, billing, all in one place. You want to split it, but the user should still see **one** app.

Foreign applications do that. One app stays open all the time and shows the menu: the **shell**, also called the host. The others open inside it when the user needs them: the **remotes**.

## Two questions, two components

A shell has to answer two questions, and each has its own component:

| | `ForeignComponent` | `IPCComponent` |
|---|---|---|
| The question | Which remotes exist, and how do I open them? | Who may call what, and who answers? |
| Think of it as | An address book that also opens the door | A telephone exchange |
| Registered in | The shell only | The shell, and a remote that answers calls |
| You give it | `remotes`, and what to show on loading or failure | `contract` (the commands) and `grants` (who may call) |
| Without it | `ForeignHostProvider` throws: nothing opens | Remotes still open, but nobody can call anybody. A frame does not open |

They are separate because an app often needs only one of them. A remote answers calls but opens no other app, so it never registers `ForeignComponent`.

**Who registers what:**

| App | `ForeignComponent` | `IPCComponent` |
|---|---|---|
| The shell | Yes | Yes |
| A remote that other apps call | No | Yes |
| A remote that only calls the shell | No | Not needed: the shell gives it a line when it opens |

## What it looks like

First the remote. This one file is all the shell needs from it. Here it is an app called "inventory":

```tsx file=inventory.tsx
import type { AbstractArdorApplication } from '@venizia/ardor';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ForeignReact } from '@venizia/ardor/remote/react';

// Your own factory, such as `() => new InventoryApplication()`.
declare function createApplication(): AbstractArdorApplication;

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  createApplication,
  render: ForeignReact.render({
    component: () => <p>Inventory</p>,
  }),
});
```

The shell registers both components:

```ts
import {
  AbstractArdorApplication,
  ForeignComponent,
  type IApplicationInfo,
  IPCComponent,
} from '@venizia/ardor';

export class ShellApplication extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shell', version: '0.0.0', description: 'The shell' };
  }

  bindContext(): void {
    // The telephone exchange.
    this.component(IPCComponent);

    // The address book: one remote, called "inventory".
    this.component(ForeignComponent, {
      options: {
        remotes: () => {
          return [
            {
              name: 'inventory',
              load: () => {
                return import('./inventory');
              },
            },
          ];
        },
      },
    });
  }
}
```

Then it says where the remote appears on the page:

```tsx
import { ForeignHostProvider } from '@venizia/ardor';
import { ForeignOutlet } from '@venizia/ardor/host';

export const InventoryPage = () => {
  return (
    <ForeignHostProvider>
      <ForeignOutlet remote="inventory" basePath="/inventory" />
    </ForeignHostProvider>
  );
};
```

What happens when the user opens that page:

1. `ForeignOutlet` asks the address book for `inventory` and loads it.
2. It gives the remote an empty box on the page, and a line to the exchange.
3. The remote draws itself in the box. From now on both sides can call each other.
4. The user leaves the page: the remote is removed and its line is closed.

## Where does the remote come from?

Three ways. Pick by one question: **do you trust the app, and who builds it?**

| The app is | Think of it as | Use |
|---|---|---|
| Yours, in the same build as the shell | Another room in your house | A [local import](./host#list-the-remotes) |
| Yours, but built and deployed on its own | A trusted guest with a key | A [federated remote](./remote) |
| Not yours, or not trusted | A visitor behind glass | A [frame](./frames) |

Not sure? If one team builds everything and releases it together, start with the local import. It needs no extra build setup.

> [!WARNING]
> The first two run inside the shell's page. They can read its DOM, cookies and tokens, so anyone who can change their files can run code in your shell. Put an app you do not trust in a [frame](./frames).

## I want to...

| I want to | Read |
|---|---|
| Open a remote in my shell | [Host](./host) |
| Turn my app into a remote | [Remote](./remote) |
| Let the apps call each other | [Channel](./ipc) |
| Let two remotes talk without the shell in between | [Tunnels](./tunnels) |
| Keep the address bar and the remote on the same screen | [Routes](./routes) |
| Ask "you have unsaved changes" before the user leaves | [Leave check](./leave-check) |
| Show an app I do not trust | [Frames](./frames) and their [options](./frame-options) |
| Test a shell and a remote | [Testing](./testing) |
| Look up a default, an error code or a limit | [Reference](./reference) |

To see it run first, open the examples in the repository: `foreign-same-build` (local import), or `foreign-host` with `foreign-remote` (federated).

## Which import path

| Import from | When you write | Needs |
|---|---|---|
| `@venizia/ardor` | The components, IPC controllers and grants of an ARDOR app | The IGNIS kernel; `react` |
| `@venizia/ardor/host` | The shell: `ForeignOutlet`, contracts, channel hooks | `react` |
| `@venizia/ardor/federation` | The list entry of a federated remote | `@module-federation/runtime` |
| `@venizia/ardor/frame` | The list entry of a frame | none |
| `@venizia/ardor/remote` | A remote: `ForeignApplication`, route sync | Nothing at run time; `react` only has to be installed |
| `@venizia/ardor/remote/react` | A React remote: `ForeignReact`, channel hooks | `react` |
| `@venizia/ardor/vite` | The build of a remote: keeps its CSS to itself | `vite`; `postcss` for `foreignScope` |
| `@venizia/ardor/tunnel` | The shell, when remotes talk directly to each other | none |
| `@venizia/ardor/remote/tunnel` | A remote that opens or accepts such a tunnel | none |
