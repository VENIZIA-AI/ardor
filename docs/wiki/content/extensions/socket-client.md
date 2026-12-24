---
title: Socket.IO client
description: Connect the IGNIS SocketIOClientHelper after sign-in, as the signed-in user, and drop it at sign-out, from a service and the auth provider's session hooks.
---

# Socket.IO client

ARDOR ships no socket client. A browser application uses `SocketIOClientHelper` from `@venizia/ignis-helpers/socket-io/client` and passes it `socket.io-client`. Configure it to connect only after sign-in, send the current user's token, and disconnect at sign-out:

```ts no-check
import { CoreBindings, DefaultAuthService, inject, service } from '@venizia/ardor';
import {
  type IOptions,
  SocketIOClientHelper,
  SocketIOClientStates,
  type TSocketIOEventHandler,
} from '@venizia/ignis-helpers/socket-io/client';
import * as SocketIOClient from 'socket.io-client';
import type { ManagerOptions } from 'socket.io-client';

@service()
export class NotificationSocketService {
  private readonly helper: SocketIOClientHelper;

  constructor(
    @inject({ key: CoreBindings.DEFAULT_AUTH_SERVICE })
    private readonly authService: DefaultAuthService,
  ) {
    const options: IOptions & Partial<ManagerOptions> = {
      path: '/io',
      extraHeaders: {},
      autoConnect: false,
      // Read at every connect and reconnect, so the socket always carries the current token.
      auth: (callback) => {
        callback({ token: this.authService.getAuth()?.value });
      },
    };

    this.helper = new SocketIOClientHelper({
      identifier: 'notifications',
      host: 'https://api.example.com',
      options,
      module: SocketIOClient,
      // The server drops a socket that does not authenticate in time, after every reconnect too.
      onConnected: () => {
        this.helper.authenticate();
      },
      // ... onDisconnected, onError, onAuthenticated, onUnauthenticated as your screens need
    });
  }

  /** Connects again, so a new user or a new token is sent. */
  connect(): void {
    this.helper.disconnect();
    this.helper.connect();
  }

  disconnect(): void {
    this.helper.disconnect();
  }

  isAuthenticated(): boolean {
    return this.helper.getState() === SocketIOClientStates.AUTHENTICATED;
  }

  subscribe(opts: { event: string; handler: TSocketIOEventHandler }): void {
    this.helper.subscribe({ ...opts, ignoreDuplicate: false });
  }

  unsubscribe(opts: { event: string; handler: TSocketIOEventHandler }): void {
    this.helper.unsubscribe(opts);
  }
}
```

Three settings matter here:

- **`autoConnect: false`.** The helper calls `io()` in its constructor. Without it, the socket connects at boot before anyone signs in.
- **`auth` is a function.** The helper keeps `options` for its lifetime, so a static token sends the first user's token on every reconnect.
- **`onConnected` authenticates.** The IGNIS server disconnects a client that does not emit `authenticate` within its `authenticateTimeout`, and the helper does not call it automatically.

Install `socket.io-client` next to `@venizia/ignis-helpers`. Pass the whole namespace (`import * as SocketIOClient`): `module` is typed as `typeof import('socket.io-client')`, so `module: { io }` does not compile.

## Connect at sign-in, disconnect at sign-out

Override the auth provider's session hooks to drive the socket, and bind your subclass under `CoreBindings.DEFAULT_AUTH_PROVIDER`:

```ts
import AutoArtifacts from '@venizia/ignis-boot/auto';
import {
  BaseArdorApplication,
  configuration,
  CoreBindings,
  DefaultAuthProvider,
  DefaultAuthService,
  type IApplicationInfo,
  type IDataProvider,
  inject,
  type IRestDataProviderOptions,
  provide,
  type TArtifactIndexInput,
  type TAuthProviderOptions,
} from '@venizia/ardor';
import { BindingScopes } from '@venizia/ignis-inversion';

// Stands for the service of the first example.
declare class NotificationSocketService {
  connect(): void;
  disconnect(): void;
}

export class SocketAuthProvider extends DefaultAuthProvider {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
    restDataProvider: IDataProvider,
    @inject({ key: CoreBindings.AUTH_PROVIDER_OPTIONS, isOptional: true })
    authProviderOptions: TAuthProviderOptions | undefined,
    @inject({ key: CoreBindings.DEFAULT_AUTH_SERVICE })
    authService: DefaultAuthService,
    @inject({ target: NotificationSocketService })
    private readonly socket: NotificationSocketService,
  ) {
    super(restDataProvider, authProviderOptions, authService);
  }

  protected override onSessionStarted(): void {
    this.socket.connect();
  }

  protected override onSessionCleared(): void {
    this.socket.disconnect();
  }
}

@configuration()
export class ShopConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: '/api', noAuth: { paths: ['/auth/sign-in'] } };
  }

  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  authProviderOptions(): TAuthProviderOptions {
    return { use: true };
  }
}

export class Application extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'The shop admin' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.DEFAULT_AUTH_PROVIDER })
      .toProvider(SocketAuthProvider)
      .setScope(BindingScopes.SINGLETON);
  }
}
```

`AutoArtifacts` requires `@venizia/ignis-boot` and its Vite plugin; see [Auto boot](../guides/core-concepts/auto-boot). Without it, return `{ configurations: [ShopConfiguration], services: [NotificationSocketService] }` from `artifacts()`.

`onSessionStarted` reconnects on a refreshed token, a sign-in or a user switch, and `onSessionCleared` disconnects at sign-out; both also follow other browser tabs. See [Session hooks](../references/auth-provider#session-hooks).

## Listen in a component

Resolve the service with `Ardor.useService({ target })`, subscribe in `useEffect`, and unsubscribe with the same handler in cleanup. Network payloads are untrusted, so accept `unknown` and narrow before use:

```tsx
import { Ardor } from '@venizia/ardor';
import type { TSocketIOEventHandler } from '@venizia/ignis-helpers/socket-io/client';
import { useEffect, useState } from 'react';

// The service of the first example.
declare class NotificationSocketService {
  subscribe(opts: { event: string; handler: TSocketIOEventHandler }): void;
  unsubscribe(opts: { event: string; handler: TSocketIOEventHandler }): void;
}

interface IOrderCreated {
  id: string;
  total: number;
}

const isOrderCreated = (data: unknown): data is IOrderCreated => {
  return (
    typeof data === 'object' &&
    data !== null &&
    'id' in data &&
    typeof data.id === 'string' &&
    'total' in data &&
    typeof data.total === 'number'
  );
};

export const OrderFeed = () => {
  const socket = Ardor.useService({ target: NotificationSocketService });
  const [orders, setOrders] = useState<Array<IOrderCreated>>([]);

  useEffect(() => {
    const handler: TSocketIOEventHandler = (data) => {
      if (!isOrderCreated(data)) {
        return;
      }

      setOrders((previous) => {
        return [data, ...previous];
      });
    };

    socket.subscribe({ event: 'order.created', handler });

    return () => {
      socket.unsubscribe({ event: 'order.created', handler });
    };
  }, [socket]);

  return <p>{orders.length} new orders</p>;
};
```

## IGNIS limits

- **`emit` with a `callback` throws in a browser after sending.** The helper runs the callback via `setImmediate`, which browsers lack. Omit `callback`, or call `getSocketClient().emit` directly.
- **`subscribe` drops a second handler for an event by default.** `ignoreDuplicate` defaults to `true`, so pass `ignoreDuplicate: false` as above.
- **`extraHeaders` reach the server only over HTTP long-polling.** Browsers cannot set headers on a WebSocket; send the token in `auth`.
- **`unsubscribe` takes a handler typed for `unknown`.** Keep handlers on `unknown` and narrow inside them to avoid casts.
- **`getState()`** returns `unauthorized`, `authenticating`, or `authenticated` (`SocketIOClientStates`), resetting to `unauthorized` on every disconnect.

Other helper methods (`subscribeMany`, `unsubscribeMany`, `joinRooms`, `leaveRooms`, `getSocketClient`, `shutdown`) are documented by IGNIS.

## Related

- [Auth provider](../references/auth-provider): the session hooks
- [Network](../references/network): the HTTP transport
- [Application](../references/application): where services are bound
