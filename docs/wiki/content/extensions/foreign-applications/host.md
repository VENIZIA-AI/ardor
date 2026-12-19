---
title: Load remotes in a host
description: List remotes, register ForeignComponent and show a remote with ForeignOutlet.
---

# Load remotes in a host

The host keeps a list of remotes, loads the one a user opens and shows it with `ForeignOutlet`. You register `ForeignComponent` once, then render an outlet where the remote should appear.

## The smallest host

Register `IPCComponent` (it gives each remote a channel) and `ForeignComponent` with the list:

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

Then render the outlet inside `ForeignHostProvider`, inside the application's React context:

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

The provider gives its outlets the loader, the user's identity and what to show while a remote loads or fails. A provider without a registered `ForeignComponent`, or one registered without options, throws `500 foreign.component_unconfigured`. Without `IPCComponent` a remote gets no channel.

## List the remotes

`remotes` is a function that answers a list, or a promise of one: `() => TValueOrPromise<IForeignRemote[]>`. The host calls it once and keeps the result, so a remote removed from the list stays loadable until the page reloads. A failed call is tried again on the next use. `retry` does not cover this call, so retry inside your function if you need it.

Build an entry with the helper for its kind:

| Kind | Entry |
|---|---|
| Federated remote | `ForeignFederation.remote({ name, entry, expose? })` |
| App of the same build | `{ name, load: () => import('./inventory') }` |
| Frame | `ForeignFrame.remote({ name, url })`, see [Frames](./frames) |

`entry` is the URL of the remote's `mf-manifest.json`, `http:` or `https:`. `expose` names the module the remote exposes, written as the build writes it (`./application` or `application`). Without it the host loads `./application`, which is what `ForeignApplication` builds. An empty `expose` throws `foreign.option_invalid`. The remote must be an ES module build.

Every entry also takes these fields, checked when the list is read; a bad entry rejects with `foreign.list_unreadable`:

| Field | Rule |
|---|---|
| `name` | A lower-case letter, then lower-case letters, digits, `_` and `-`. Unique. |
| `contractVersion` | A string. The remote must state the same one, see below. |
| `timeout` | An `IDuration` above zero: how long a call on this remote's channel waits. Default 10 seconds. |
| `rateLimit` | `{ use: false }` or `{ use: true, limit, window }`: the limit of this remote's channel. |
| `leaveTimeout` | An `IDuration`: how long the remote has to answer the [leave check](./ipc#ask-before-the-user-leaves). |

A `timeout` on one `invoke` beats the entry's, and the entry's beats the `timeout` of `IPCComponent`. For a frame, the entry's `timeout` sets only the host's calls; the page's own calls use `ForeignFrame.connect({ timeout })`.

A row fetched as JSON cannot carry `load`: map each checked row through `ForeignFederation.remote` or `ForeignFrame.remote`. Fetch the list from your own origin, because the host loads whatever it returns. Serve each `mf-manifest.json` with `cache-control: no-cache`, or a cached manifest keeps pointing at the old build after a deploy.

## Options of ForeignComponent

| Option | Meaning |
|---|---|
| `remotes` | The list function. Required. |
| `retry` | The IGNIS retry setting for loading a remote. `maxAttempts` counts the first try; without `retry` there is one try. |
| `leaveTimeout` | The leave-check wait of every remote, unless its entry says otherwise. Default 3 seconds. |
| `heartbeat` | Notices framed remotes that stop answering, see [Frames](./frames#a-frame-that-stops-answering). Off by default. |
| `identity` | `tenantId` and `userId`, shared by every outlet. Fixed for the life of the app. |
| `fallback` | `loading` and `error({ error, retry })`, shown by every outlet. |
| `onError` | `({ remote, error })`, called for every failure of an outlet. |

The host calls `load({ isFresh })` inside `retry`. `isFresh` is true on a forced reload and on every try after the first, so a loader that caches can skip its cache. `ForeignFederation.remote` registers the remote in a Module Federation instance of its own, forcing the registration when `isFresh` is true. The host then calls the provider that is the module's default export. A provider has `render({ dom, basename })` and `destroy({ dom })`, the wire of the Module Federation bridge, so a remote built with the bridge loads too.

## Show a remote

`ForeignHostProvider` takes `identity`, `fallback` and `onError`. A prop that is not `undefined` beats the same option of `ForeignComponent`; one that is `undefined` leaves it in place. When the tenant or the user can change, pass `identity` to the provider, not in the options.

| Prop of `ForeignOutlet` | Default | Meaning |
|---|---|---|
| `remote` | none | The `name` of a list entry |
| `basePath` | none | The path the remote is mounted under |
| `props` | none | Extra fields for the remote's `render` |
| `fallback` | the provider's | `loading` and `error({ error, retry })`, merged key by key |
| `identity` | the provider's | `tenantId` and `userId`, merged key by key |
| `channel` | none | The handle of a [`ForeignChannelHook`](./ipc#call-a-command-of-the-remote) |
| `onMounted` | none | `({ channel })`, called each time the remote mounts |

The outlet remounts the remote when `remote`, the tenant or the user changes, because its key is `remote:tenantId:userId`. The identity only forms that key: it is not passed to the remote. A new `basePath` loads the remote again. A new `props` or `onMounted` does not remount. The `retry` of the error fallback loads the remote again with `isFresh`. An outlet outside a provider throws `foreign.host_missing`.

When an entry has a `contractVersion`, the remote must state the same one (the `contractVersion` option of `ForeignApplication`). If it differs, nothing renders and the outlet fails with `409 foreign.contract_mismatch`. An entry without `contractVersion` is not checked.

Errors of loading and listing are in the [reference](./reference#error-codes).
