import { HTTP, type IDuration, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { IPCChannel } from '../../ipc/channel/channel.ts';
import { IPCRateCounter } from '../../ipc/channel/rate-limit.ts';
import { ForeignEvents, IPCErrorCodes } from '../../ipc/common/constants/index.ts';
import type { IIPCChannel, TIPCErrorHandler, TIPCRateLimit } from '../../ipc/common/types.ts';
import {
  type IIPCContract,
  type IIPCContractDescription,
  IPCContract,
} from '../../ipc/contracts/contract.ts';
import { ForeignContract } from '../../ipc/contracts/foreign.contract.ts';
import { ForeignEventData } from '../../ipc/contracts/foreign.event.ts';
import { PortIPCTransport } from '../../ipc/transports/port.transport.ts';
import {
  ForeignCommands,
  ForeignErrorCodes,
  ForeignFrameMessageTypes,
  ForeignScopes,
} from '../../wire/common/constants/index.ts';
import { ForeignDurations } from '../../wire/durations.ts';
import type { TForeignTunnelServe } from '../common/types.ts';

/** What `ForeignFrame.connect` takes. */
export interface IForeignFrameConnectOptions {
  /** The contract this page exposes: it goes to the host in the handshake, which compares its `version` with its list entry and keeps its description. */
  contract?: IIPCContract;
  /** Answers the host's leave check (`ForeignCommands.CHECK_LEAVE`); without it the host is told the page may be left. */
  canLeave?: () => TValueOrPromise<boolean>;
  /** How long the host has to answer the handshake. @default 30 seconds */
  connectTimeout?: IDuration;
  /** The default `invoke` timeout of the channel. @default 10 seconds */
  timeout?: IDuration;
  /** The limit of calls and events the host may send on the channel. @default 100 in each second */
  rateLimit?: TIPCRateLimit;
  /** Gets the errors that have no caller to answer; without it ARDOR logs them. */
  onError?: TIPCErrorHandler;
  /** Takes tunnels from other remotes: `ForeignTunnel.serve({ accept, onOpen })` from `@venizia/ardor/remote/tunnel`. Needs `contract`, and the shell's `IPCTunnels.with({ canFrameTunnel: true })`. */
  tunnel?: TForeignTunnelServe;
}

/** The part of a react-router data router (`createMemoryRouter`, `createBrowserRouter`) that `syncRoute` uses. */
export interface IForeignFrameRouter {
  readonly state: { readonly location: { readonly pathname: string } };
  subscribe: (
    listener: (state: { readonly location: { readonly pathname: string } }) => void,
  ) => () => void;
  navigate: (to: string) => unknown;
}

/** What `ForeignFrame.syncRoute` takes. */
export interface IForeignFrameSyncRouteOptions {
  /** The channel `ForeignFrame.connect` answered. */
  channel: IIPCChannel;
  router: IForeignFrameRouter;
}

/** The framed page's side of an iframe remote. */
export class ForeignFrame {
  /**
   * True when this page runs inside any frame, not only an ARDOR host's: use a memory router then, because the host
   * owns the address bar.
   */
  static isFramed(): boolean {
    const host = globalThis.parent;

    return Boolean(host) && host !== globalThis.window;
  }

  /**
   * Keeps the page's router and the host's history in step: every route the router reaches goes to the host as
   * `ROUTE`, and a `NAVIGATE` from the host (Back, Forward, a deep link) moves the router. Call it after
   * `connect`. It sends `READY` once it listens, and the host answers with the deep link (`NAVIGATE`), so an `await`
   * between `connect` and `syncRoute` no longer loses it. Answers the function that stops it.
   */
  static syncRoute(opts: IForeignFrameSyncRouteOptions): () => void {
    const { channel, router } = opts;
    let last = router.state.location.pathname;

    const stopRouter = router.subscribe((state) => {
      const { pathname } = state.location;

      if (pathname === last) {
        return;
      }

      last = pathname;
      channel.emit({ configs: ForeignContract.events.ROUTE, data: { path: pathname } });
    });
    const stopHost = channel.listen({
      event: ForeignEvents.NAVIGATE,
      handler: ({ req }) => {
        const path = ForeignEventData.path({ data: req.valid('data') });

        if (path !== undefined && path !== last) {
          last = path;
          router.navigate(path);
        }
      },
    });

    channel.emit({ configs: ForeignContract.events.READY, data: {} });

    return () => {
      stopRouter();
      stopHost();
    };
  }

  /**
   * Answers the host's handshake and gives the page its end of the channel, to pass to `IPCChannelProvider`.
   * Rejects with `503 foreign.frame_unreachable` when the page is not in a frame, with `504
   * foreign.frame_unreachable` when the host does not answer in time, and with `409 foreign.contract_mismatch` when the host refuses the contract version.
   */
  static connect(opts?: IForeignFrameConnectOptions): Promise<IIPCChannel> {
    const milliseconds = ForeignDurations.read({
      name: 'this page',
      option: 'the connect timeout',
      value: opts?.connectTimeout,
      fallback: ForeignDurations.CONNECT,
    });

    if (opts?.timeout) {
      ForeignDurations.check({ name: 'this page', option: 'the timeout', value: opts.timeout });
    }

    if (opts?.rateLimit) {
      new IPCRateCounter({ rateLimit: opts.rateLimit });
    }

    const host = globalThis.parent;

    if (!ForeignFrame.isFramed()) {
      return Promise.reject(
        getError({
          statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
          messageCode: ForeignErrorCodes.FRAME_UNREACHABLE,
          message:
            '[ForeignFrame] this page is not inside a frame | open it from a host that lists it with ForeignFrame.remote',
        }),
      );
    }

    let stated: IIPCContractDescription | undefined;

    try {
      stated = opts?.contract ? IPCContract.describe({ contract: opts.contract }) : undefined;
    } catch (error) {
      return Promise.reject(error);
    }

    return new Promise<IIPCChannel>((resolve, reject) => {
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort();
        reject(
          getError({
            statusCode: HTTP.ResultCodes.RS_5.GatewayTimeout,
            messageCode: ForeignErrorCodes.FRAME_UNREACHABLE,
            message:
              '[ForeignFrame] the host did not answer in time | check that the host lists this page with ForeignFrame.remote',
          }),
        );
      }, milliseconds);

      const listener = (event: MessageEvent): void => {
        if (event.source !== host) {
          return;
        }

        const data: unknown = event.data;

        if (typeof data !== 'object' || data === null) {
          return;
        }

        const type: unknown = Reflect.get(data, 'type');

        if (type === ForeignFrameMessageTypes.CONNECT_ERROR) {
          clearTimeout(timer);
          controller.abort();
          const isInvalid = Reflect.get(data, 'code') === IPCErrorCodes.INVALID;

          reject(
            getError({
              statusCode: isInvalid
                ? HTTP.ResultCodes.RS_4.UnprocessableEntity
                : HTTP.ResultCodes.RS_4.Conflict,
              messageCode: isInvalid ? IPCErrorCodes.INVALID : ForeignErrorCodes.CONTRACT_MISMATCH,
              message: String(Reflect.get(data, 'message')),
            }),
          );

          return;
        }

        const [port] = event.ports;

        if (type !== ForeignFrameMessageTypes.CONNECTED || !port) {
          return;
        }

        clearTimeout(timer);
        controller.abort();

        try {
          const name: unknown = Reflect.get(data, 'name');
          const transport = new PortIPCTransport({ port, isAnsweringPing: true });
          const channel = new IPCChannel({
            remote: ForeignScopes.HOST,
            name: typeof name === 'string' ? name : undefined,
            transport,
            timeout: opts?.timeout,
            rateLimit: opts?.rateLimit,
            onError: opts?.onError,
          });
          const { canLeave } = opts ?? {};

          if (canLeave) {
            channel.handle({
              command: ForeignCommands.CHECK_LEAVE,
              handler: async () => {
                const result = await canLeave();

                return { isAllowed: result };
              },
            });
          }

          if (opts?.contract) {
            const stop = opts.tunnel?.({ channel, contract: opts.contract });

            if (stop) {
              transport.onClose({ handler: stop });
            }
          }

          resolve(channel);
        } catch (error) {
          port.close();
          reject(error);
        }
      };

      globalThis.addEventListener('message', listener, { signal: controller.signal });
      host.postMessage(
        {
          type: ForeignFrameMessageTypes.CONNECT,
          contract: stated,
        },
        '*',
      );
    });
  }
}
