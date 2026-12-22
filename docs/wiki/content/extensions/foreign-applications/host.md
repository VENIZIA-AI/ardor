---
title: Open remotes in a shell
description: Tell the shell which remotes exist, and choose where each one appears on the page.
---

# Open remotes in a shell

The shell is the app that stays open. Its job on this page: know which remotes exist, and open the right one when the user needs it. A remote is any app the shell opens inside itself.

## Three pieces

| Piece | The question it answers | Think of it as | Without it |
|---|---|---|---|
| `ForeignComponent` | Which remotes exist, and how are they loaded? | The address book | The provider throws `foreign.component_unconfigured` |
| `ForeignHostProvider` | What does the user see while a remote loads or fails? | The receptionist | An outlet throws `foreign.host_missing` |
| `ForeignOutlet` | Where on the page does the remote appear? | The room the guest sits in | Nothing is shown |

You register the first one once, in your application class. The other two go in your React pages.

You also want [`IPCComponent`](./ipc), the telephone exchange. Without it remotes still open, but the shell and the remotes cannot call each other. A [frame](./frames) does not open at all, because it needs the line from the start.

## The smallest shell

First the address book. Save this as `src/application.ts`:

```ts
import {
  AbstractArdorApplication,
  ForeignComponent,
  type IApplicationInfo,
  IPCComponent,
} from '@venizia/ardor';
import { ForeignFederation } from '@venizia/ardor/federation';

export class Application extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shell', version: '0.0.0', description: 'The host' };
  }

  bindContext(): void {
    this.component(IPCComponent);
    this.component(ForeignComponent, {
      options: {
        remotes: () => {
          return [
            ForeignFederation.remote({
              name: 'inventory',
              entry: 'https://inventory.example.com/mf-manifest.json',
            }),
          ];
        },
      },
    });
  }
}
```

Then the page. Put the outlet where the remote should appear:

```tsx
import { ForeignHostProvider } from '@venizia/ardor';
import { getError } from '@venizia/ignis-inversion';
import { ForeignOutlet } from '@venizia/ardor/host';

export const Page = () => {
  return (
    <ForeignHostProvider
      fallback={{
        loading: <p>Loading</p>,
        error: ({ retry }) => {
          return <button onClick={retry}>Try again</button>;
        },
      }}
      onError={({ remote, error }) => {
        reportError(getError({ message: `remote ${remote} failed`, cause: error }));
      }}
    >
      <ForeignOutlet remote="inventory" basePath="/inventory" />
    </ForeignHostProvider>
  );
};
```

What happens when the user opens this page:

1. The outlet looks up `inventory` in the address book. The user sees `loading`.
2. The shell loads the remote and gives it an empty element on the page.
3. The remote draws itself there.
4. If a step fails, the user sees `error`. Its `retry` tries again from the start.
5. When the user leaves the page, the shell tells the remote to clean up, then empties the element.

## List the remotes

`remotes` is a function. It returns the list, or a promise of it, so you can also fetch the list from your server.

How you write an entry depends on where the remote lives:

| The remote is | Entry |
|---|---|
| In the same build as the shell | `{ name, load: () => import('./inventory/expose') }` |
| Built and deployed on its own | `ForeignFederation.remote({ name, entry, expose? })` |
| Shown in an iframe | `ForeignFrame.remote({ name, url })`, see [Frames](./frames) |

`name` is how the rest of your code calls this remote. It must be unique: a lowercase letter, then lowercase letters, digits, `_` or `-`. Do not use `host`: that is the shell's own name.

Good to know:

- The shell calls the function once and keeps the list until the page reloads. If the call fails, it calls again the next time a remote is needed.
- `retry` in the options covers loading a remote, not this function. Retry inside your function if you need to.

> [!WARNING]
> Fetch the list only from your own server. The shell loads whatever address the list gives it.

### A remote deployed on its own

- `entry` is the `http:` or `https:` address of the remote's `mf-manifest.json`. It is the file that tells the shell which files to load.
- `expose` is which module of the remote to open. Leave it out if the remote uses `'./application'`, as [these pages](./remote) do.
- The remote must be built as ES modules.
- Serve `mf-manifest.json` with `cache-control: no-cache`. Otherwise a browser keeps the old file and opens the old version after a deploy.
- A list that comes from your server is JSON, and JSON cannot hold a `load` function. Check each row, then pass it to `ForeignFederation.remote` or `ForeignFrame.remote`.

### More settings for one remote

| Field | Default | What it does |
|---|---|---|
| `contractVersion` | none | Opens the remote only if it states this version, see [Check the version](#check-the-version). |
| `timeout` | 10 seconds | How long a call to this remote waits for an answer. |
| `rateLimit` | 100 a second | How many calls and events its line takes: `{ use: false }` or `{ use: true, limit, window }`. |
| `leaveTimeout` | 3 seconds | How long the remote has to answer the [leave check](./leave-check). |

A time is an `IDuration`, such as `{ value: 5, unit: DurationUnits.SECOND }`.

More than one place can set the call timeout. The closest one wins: the `invoke` call, then the list entry, then `IPCComponent`, then 10 seconds. For a frame, the entry's `timeout` covers the shell's calls only; the page sets its own in `ForeignFrame.connect`.

## Show a remote

`ForeignOutlet` needs two things: which remote, and the path it lives under. The rest is optional.

| Prop | Default | What it does |
|---|---|---|
| `remote` | required | The `name` in your list. |
| `basePath` | required | The path the remote lives under, such as `/inventory`. |
| `location`, `navigate` | none | Keep the address bar and the remote on one screen, see [Routes](./routes). |
| `channel` | none | Lets this page call the remote, see [Channel](./ipc#call-a-command-of-the-remote). |
| `props` | none | Extra values for the remote's `render`. |
| `fallback` | the provider's | What to show while loading and on failure, for this outlet only. |
| `identity` | the provider's | Who is using the app, for this outlet only. |
| `onMounted` | none | Called with `{ channel }` each time the remote opens. |

### When does the remote start over?

Starting over means the remote closes and opens again, and loses what the user typed.

| Changes | Starts over? |
|---|---|
| `remote`, the tenant or the user | Yes: another customer's data must not stay on screen |
| `basePath` | Yes |
| `location`, `navigate`, `props`, `onMounted` | No |

So pass the fixed part as `basePath` (`/inventory`), never the whole current path.

`identity` holds `tenantId` and `userId`. The shell uses it only to decide when to start over; the remote never receives it. If the user can switch tenant while the app is open, pass `identity` to `ForeignHostProvider`, not in the options of `ForeignComponent`.

## Check the version

A remote is deployed on its own, so it can be newer or older than the shell expects. A version check stops a wrong pair before the user sees a broken screen.

The remote states a version in its [contract](./ipc#define-a-contract). Put the version you expect in the list, as `contractVersion`. If they differ, or the remote states none, nothing opens and the outlet fails with `409 foreign.contract_mismatch`. Without `contractVersion`, nothing is checked.

The shell reads the contract before it opens the remote. A contract with a wrong shape, or one that is too large, also stops the remote, with `422 ipc.invalid`. To see what every open remote offers, read [Describe and discover contracts](./ipc#describe-and-discover-contracts).

## Options of ForeignComponent

| Option | Default | What it does |
|---|---|---|
| `remotes` | required | The function that returns the list. |
| `retry` | one try | How often to try loading a remote: `{ maxAttempts, backoff }`. The first try counts. |
| `fallback` | none | `loading` and `error({ error, retry })` for every outlet. |
| `onError` | logged | Called with `{ remote, error }` for every failure. With an `error` view and no `onError`, nothing is logged. |
| `identity` | none | `tenantId` and `userId` for every outlet. |
| `leaveTimeout` | 3 seconds | The leave-check wait for every remote. |
| `heartbeat` | off | Notices a frame that stopped answering, see [Heartbeat](./frame-options#heartbeat). |

`ForeignHostProvider` takes `identity`, `fallback` and `onError` too. What you pass there wins over these options. A prop that is `undefined` changes nothing.

## Errors

| You see | It usually means |
|---|---|
| `500 foreign.component_unconfigured` | `ForeignComponent` is not registered, or has no options |
| `500 foreign.host_missing` | The outlet is not inside `ForeignHostProvider` |
| `502 foreign.list_unreadable` | Your `remotes` function failed, or one entry is wrong. The reason is in `cause` or in the message |
| `409 foreign.contract_mismatch` | The remote has another version than the list expects |

All codes are in the [reference](./reference#error-codes).

## Write your own loader

You need this only when none of the three kinds of entry fits.

`load({ isFresh })` returns the remote's module. `isFresh` is `true` when an earlier load failed and the shell wants a new copy. That is the case after the user presses the button of your error view that calls `retry()`, and on each automatic second or later try, when you set the `retry` option. If your loader caches, skip the cache then. The module's default export is a function that returns an object with `render({ dom, basename })` and `destroy({ dom })`. This is the shape of the Module Federation bridge, so a remote built with that bridge opens too.
