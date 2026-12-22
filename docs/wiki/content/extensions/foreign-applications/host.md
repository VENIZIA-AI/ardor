---
title: Load remotes in a host
description: List remotes, register ForeignComponent and show a remote with ForeignOutlet.
---

# Load remotes in a host

The host keeps a list of remotes, loads the one a user opens and shows it with `ForeignOutlet`. You register `ForeignComponent` once, then render an outlet where the remote should appear.

## The smallest host

Register [`IPCComponent`](./ipc) (it gives each remote a channel) and `ForeignComponent` with the list. Save it as `src/application.ts`:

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

Start the application, then render the outlet inside `ForeignHostProvider`, anywhere in your React tree:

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

The provider gives its outlets the loader and what to show while a remote loads or fails. Without `IPCComponent` a remote gets no channel. `IPCComponent` also accepts `grants` (an `IPCGrantRules`, any `IIPCGrantProvider`, or a `BaseIPCGrantProvider` class built through DI) to grant scopes for scoped shell commands; without `grants`, scoped commands answer `403 ipc.command_forbidden`, see [Scopes and grants](./ipc#scopes-and-grants). To let two federated remotes talk directly, also pass `tunnel: IPCTunnels.with({ ticketTimeout?, canFrameTunnel? })` from `@venizia/ardor/tunnel` (needs `grants` to allow anything; frames are refused unless `canFrameTunnel: true`), see [Tunnels](./ipc#tunnels).

## List the remotes

`remotes` is a function that returns `IForeignRemote[]` or a promise of one.

- The host calls it once and keeps the result. A remote removed from the list stays loadable until the page reloads.
- If the call fails, the host calls it again on the next use.
- `retry` does not cover this call. Retry inside your function if you need it.

Build an entry with the helper for its kind:

| Kind | Entry |
|---|---|
| Federated remote | `ForeignFederation.remote({ name, entry, expose? })` |
| Module in the host's own build | `{ name, load: () => import('./inventory') }` |
| Frame | `ForeignFrame.remote({ name, url })`, see [Frames](./frames) |

For a federated remote:

- `entry` is the `http:` or `https:` URL of the remote's `mf-manifest.json`. Any other scheme throws.
- `expose` names the exposed module, such as `'./application'` or `'application'`. It defaults to `'./application'`, which [`ForeignApplication`](./remote) builds. An empty string throws `foreign.option_invalid`.
- The remote must be an ES module build.

Every entry also takes these fields, checked when the list is read:

| Field | Default | Rule |
|---|---|---|
| `name` | required | Unique. A lowercase letter, then lowercase letters, digits, `_` or `-`. |
| `contractVersion` | none | A string. The remote must state the same one (through `contract.version`), see [Show a remote](#show-a-remote). |
| `timeout` | 10 seconds | An `IDuration` (`{ value, unit }`) above zero: how long a call on this remote's channel waits. |
| `rateLimit` | 100 a second | `{ use: false }` or `{ use: true, limit, window }`: the limit of this remote's channel. |
| `leaveTimeout` | 3 seconds | An `IDuration`: how long the remote has to answer the [leave check](./leave-check). |

The call timeout comes from the first of these that is set: the `invoke` call, the list entry, `IPCComponent`, then 10 seconds. For a frame, the entry's `timeout` sets only the host's calls. The page's own calls use `ForeignFrame.connect({ timeout })`.

A row fetched as JSON cannot carry `load`. Validate each row, then pass it through `ForeignFederation.remote` or `ForeignFrame.remote`. Serve each `mf-manifest.json` with `cache-control: no-cache`, or a cached manifest keeps pointing at the old build after a deploy.

> [!WARNING]
> Fetch the remote list only from your own origin. The host loads whatever URLs the list returns.

## Options of ForeignComponent

| Option | Default | Meaning |
|---|---|---|
| `remotes` | required | The list function. |
| `retry` | one try | The IGNIS retry setting for loading: `{ maxAttempts, backoff }`. `maxAttempts` counts the first try. |
| `leaveTimeout` | 3 seconds | The leave-check wait of every remote, unless its entry sets one. |
| `heartbeat` | off | Notices framed remotes that stop answering, see [Frame options](./frame-options#heartbeat). |
| `identity` | none | `tenantId` and `userId` of every outlet. It is only a remount key and never reaches the remote. |
| `fallback` | none | `loading` and `error({ error, retry })`, shown by every outlet. |
| `onError` | logged | `({ remote, error })`, called for every failure of an outlet. |

On each load try the host calls `load({ isFresh })`. `isFresh` is true on a forced reload and on every try after the first, so a loader that caches can skip its cache.

- `ForeignFederation.remote` registers the remote in a Module Federation instance of its own, and registers it again when `isFresh` is true.
- The host then calls the default export of the module. It returns an object with `render({ dom, basename })` and `destroy({ dom })`, the wire of the Module Federation bridge, so a remote built with the bridge loads too.

## Show a remote

`ForeignHostProvider` takes `identity`, `fallback` and `onError`. A prop that is not `undefined` replaces the same option of `ForeignComponent`; an `undefined` one leaves it in place. When the tenant or the user can change, pass `identity` to the provider, not in the options.

| Prop of `ForeignOutlet` | Default | Meaning |
|---|---|---|
| `remote` | required | The `name` of a list entry. |
| `basePath` | required | The path the remote is mounted under, such as `/inventory`. |
| `location`, `navigate` | none | The shell's route and router, for a remote in the same page, see [Keep the routes in step](./routes). |
| `props` | none | Extra fields for the remote's `render`. |
| `fallback` | the provider's | `loading` and `error({ error, retry })`, merged key by key. |
| `identity` | the provider's | `tenantId` and `userId`, merged key by key. |
| `channel` | none | The handle of a [`ForeignChannelHook`](./ipc#call-a-command-of-the-remote). |
| `onMounted` | none | `({ channel })`, called each time the remote mounts. `channel` is `undefined` without `IPCComponent`. |

The outlet remounts the remote when `remote`, the tenant or the user changes, because its key is `remote:tenantId:userId`. A new `basePath` loads the remote again. A new `location`, `navigate`, `props` or `onMounted` does not remount. The `retry` of the error fallback loads the remote again with `isFresh`. When a remote unmounts or its `render` fails, the host empties its container (`replaceChildren()`) after `destroy`, so a forgotten cleanup leaves nothing on screen.

When an entry has a `contractVersion`, the remote must state the same one (through `contract.version`). If it differs, nothing renders and the outlet fails with `409 foreign.contract_mismatch`. An entry without `contractVersion` is not checked.

## Contract discovery

The host reads each remote's contract at load, before render: from the provider for federated remotes (`ForeignApplication.from` / `fromArdor`), and from the connect handshake (`ardor.frame.connect`) for frames (`ForeignFrame.connect`). It parses the contract with `IPCDescription.parse` (known fields only, capped at 1 MiB of JSON text by default via `describe.maxSize`) and keeps it in memory on `IPCServer` until the remote's last open channel closes.

- Wrong shape or size fails the mount before render with `422 ipc.invalid`.
- If the remote's `contract.version` differs from the list entry's `contractVersion` (or the remote states no contract when `contractVersion` is set), nothing renders and the mount fails with `409 foreign.contract_mismatch`.
- Call `server.describe()` on the host to read `{ host?, remotes }` with each command's `scope`.
- When a remote invokes `foreign.describe` on the host, the response shows every command with its `scope`, and hides other remotes from frames unless `describe: { use: true, canFrameSeeRemotes: true }` is set on `IPCServer` / `IPCComponent`.

See [Describe and discover contracts](./ipc#describe-and-discover-contracts) for the full shape, parser rules, and limits.

## Errors

- Inside `remotes`, every fault of an entry, such as an empty `expose` or a bad URL, reaches the host as `502 foreign.list_unreadable`. Read its `cause` for the reason. Outside that function the helpers throw the specific code themselves, such as `500 foreign.option_invalid`.
- A provider without a configured `ForeignComponent` throws `500 foreign.component_unconfigured`.
- An outlet outside `ForeignHostProvider` throws `foreign.host_missing`.

All codes are in the [reference](./reference#error-codes).
