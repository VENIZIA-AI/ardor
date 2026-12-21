import { HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { type ApplicationError, getError } from '@venizia/ignis-inversion';
import { IPCRateCounter } from '../ipc/channel/rate-limit.ts';
import {
  IPCCloseReasons,
  IPCErrorCodes,
  IPCMessageTypes,
  IPCRateLimits,
} from '../ipc/common/constants/index.ts';
import type { TIPCCloseReason, TIPCRateLimit } from '../ipc/common/types.ts';
import { PortIPCTransport } from '../ipc/transports/port.transport.ts';
import { type IIPCTransport } from '../ipc/transports/transport.ts';
import { ForeignDurations } from '../wire/durations.ts';
import {
  ForeignErrorCodes,
  ForeignFrameMessageTypes,
  ForeignScopes,
  type IForeignFrameConnectErrorMessage,
  type IForeignProvider,
  type IForeignRemote,
  type IForeignRenderOptions,
  type TForeignHeartbeat,
} from '../wire/index.ts';
import { FrameHistory } from './history.ts';
import { ForeignFrameSandboxes, type TForeignFrameSandbox } from './sandboxes.ts';

/** What `ForeignFrame.remote` takes. */
export interface IForeignFrameRemoteOptions {
  name: string;
  /** The URL of the framed page: `http:` or `https:`, on another origin than the host. */
  url: string;
  /** The version the framed page must state; a different one is refused with `409 foreign.contract_mismatch`. */
  contractVersion?: string;
  /** How long the frame has to connect. @default 30 seconds */
  connectTimeout?: IDuration;
  /** The default `invoke` timeout of its channel. @default 10 seconds */
  timeout?: IDuration;
  /** How long the frame has to answer the leave check; beats the app's, a call's own beats it. @default 3 seconds */
  leaveTimeout?: IDuration;
  /** The limit of calls and events the frame may send: 100 in each second when absent. */
  rateLimit?: TIPCRateLimit;
  /**
   * Leaves `allow-same-origin` out: the page has no origin at all, so no cookies and no storage, not even its own. Its
   * messages say origin `null`, which the host accepts only from this frame's window. Content you do not trust at all.
   * @default false
   */
  isFullyIsolated?: boolean;
  /**
   * Notices a frame that stopped answering: the host pings every `interval` (30 seconds) and a frame silent for
   * `timeout` (three intervals, 90 seconds; at least two unanswered pings, so with `timeout` equal to `interval` a dead frame is closed one interval later) is closed with `PING_TIMEOUT`, its iframe removed, its calls answered with
   * `503 ipc.channel_closed`, and the outlet shows its error view. The entry beats the app's option. Leave it off for a
   * frame that blocks for long (dialogs, a debugger). A hidden tab counts nothing. @default `{ use: false }`
   */
  heartbeat?: TForeignHeartbeat;
  /** The attributes of the `<iframe>`; a value given here wins over ARDOR's own. `src` and `sandbox` have their own options. */
  iframe?: IForeignFrameIframeOptions;
  /**
   * Keeps the host's address bar in step with the frame's routes: `{ use: false }` leaves the address bar alone, and
   * `pushInterval` is how long a route waits before it adds an entry instead of replacing the last. @default `{ use: true }`, 500 ms
   */
  history?: TForeignFrameHistory;
  /** Permissions beyond the base: the frame can run scripts and keeps its own origin. */
  sandbox?: TForeignFrameSandbox[];
}

/** What `ForeignFrame.remote` lets the host set on the `<iframe>`. */
export interface IForeignFrameIframeOptions {
  /** The permissions policy of the frame, such as `camera; clipboard-write`. */
  allow?: string;
  className?: string;
  id?: string;
  /**
   * `lazy` keeps a frame below the visible part unloaded, so it sends no `CONNECT` and the connect timer (it starts when
   * the `src` is set) ends in `504 foreign.frame_unreachable`; raise `connectTimeout` or leave `loading` out.
   */
  loading?: HTMLIFrameElement['loading'];
  /** @default the name of the remote */
  title?: string;
  /** @default `no-referrer` */
  referrerPolicy?: ReferrerPolicy;
  /** @default `border:0;width:100%;height:100%` */
  style?: Partial<Omit<CSSStyleDeclaration, 'cssText'>>;
}

/** The history sync of a frame. */
export type TForeignFrameHistory = { use: false } | { use: true; pushInterval?: IDuration };

const ISOLATED_SANDBOX = ['allow-scripts', 'allow-forms'];

const BASE_SANDBOX = [...ISOLATED_SANDBOX, 'allow-same-origin'];

interface IConnectionOptions {
  name: string;
  origin: string;
  /** The origin the frame's messages state, and the one they are posted to: `'null'` and `'*'` for an isolated page. */
  sender: string;
  target: string;
  /** The version the list entry expects of the page's contract; absent when the entry states none. */
  contractVersion: string | undefined;
  /** Reads and keeps the contract the page states in its handshake (`IForeignRenderOptions.onContract`); answers it. */
  onContract: IForeignRenderOptions['onContract'];
  connectTimeout: number;
  frame: HTMLIFrameElement;
  transport: IIPCTransport;
  basePath: string;
  rateLimit: TIPCRateLimit | undefined;
  pushGap: number;
  isRouting: boolean;
  /** The milliseconds of the ping interval and of the silence that closes the frame; absent when the heartbeat is off. */
  heartbeat: { pingGap: number; silenceGap: number } | undefined;
  /** Called once when the frame is lost for good; the connection closes its transport after it. */
  onDisconnect: ((opts: { reason: TIPCCloseReason; error?: unknown }) => void) | undefined;
}

/** One framed page wired to the host's transport; a reloaded frame replaces the port. */
class FrameConnection {
  private port: PortIPCTransport | undefined;
  private readonly unsubscribe: () => void;
  private readonly history: FrameHistory;
  private readonly rate: IPCRateCounter;
  private readonly logger = LoggerFactory.getLogger([ForeignScopes.FRAME]);
  private readonly listener: (event: MessageEvent) => void;
  private isClosed = false;
  private readonly stopWatching: () => void;
  private unanswered = 0;
  private beat: ReturnType<typeof setInterval> | undefined;
  private readonly pending = new Set<string>();
  private settle: { resolve: () => void; reject: (error: unknown) => void } | undefined;

  constructor(private readonly opts: IConnectionOptions) {
    this.history = new FrameHistory({
      basePath: opts.basePath,
      frame: opts.frame,
      pushGap: opts.pushGap,
      isRouting: opts.isRouting,
      send: ({ message }) => {
        this.port?.send({ message });
      },
    });
    this.stopWatching = opts.transport.onClose({
      handler: () => {
        this.close();
      },
    });
    this.rate = new IPCRateCounter({ rateLimit: opts.rateLimit ?? IPCRateLimits.DEFAULT });
    this.unsubscribe = opts.transport.subscribe({
      handler: ({ message, transfer }) => {
        if (message.type === IPCMessageTypes.INVOKE && this.port) {
          this.pending.add(message.id);
        }

        this.port?.send({ message, transfer });
      },
    });

    this.listener = (event) => {
      this.onMessage({ event });
    };

    globalThis.addEventListener('message', this.listener);
  }

  /** Resolves when the frame has connected once; rejects on a refused frame or on the timeout. */
  async ready(opts?: { signal?: AbortSignal }): Promise<void> {
    const { name, connectTimeout: milliseconds } = this.opts;

    await new Promise<void>((resolve, reject) => {
      const signal = opts?.signal;

      const onAbort = (): void => {
        this.settle?.reject(this.closedError());
      };

      const timer = setTimeout(() => {
        this.settle?.reject(
          getError({
            statusCode: HTTP.ResultCodes.RS_5.GatewayTimeout,
            messageCode: ForeignErrorCodes.FRAME_UNREACHABLE,
            message: `[ForeignFrame] "${name}" did not connect in time | check the url and that the page calls ForeignFrame.connect`,
          }),
        );
      }, milliseconds);

      const finish = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        this.settle = undefined;
      };

      this.settle = {
        resolve: () => {
          finish();
          resolve();
        },
        reject: (error) => {
          finish();
          reject(error);
        },
      };

      if (signal?.aborted) {
        onAbort();

        return;
      }

      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private closedError(): ApplicationError {
    return getError({
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      messageCode: IPCErrorCodes.CHANNEL_CLOSED,
      message: `[ForeignFrame] "${this.opts.name}" was closed before it connected`,
    });
  }

  close(opts?: { isKeepingTransport?: boolean }): void {
    if (this.isClosed) {
      return;
    }

    this.isClosed = true;
    this.stopWatching();
    clearInterval(this.beat);
    this.settle?.reject(this.closedError());
    globalThis.removeEventListener('message', this.listener);
    this.unsubscribe();
    this.history.close();
    this.port?.close();
    this.port = undefined;

    if (!opts?.isKeepingTransport) {
      this.opts.transport.close();
    }
  }

  private onMessage(opts: { event: MessageEvent }): void {
    const { event } = opts;
    const { sender, target, frame } = this.opts;

    if (!frame.contentWindow || event.source !== frame.contentWindow || event.origin !== sender) {
      return;
    }

    const data: unknown = event.data;

    if (
      typeof data !== 'object' ||
      data === null ||
      Reflect.get(data, 'type') !== ForeignFrameMessageTypes.CONNECT
    ) {
      return;
    }

    const error = this.refuse({ stated: Reflect.get(data, 'contract') });

    if (error !== undefined) {
      const refusal: IForeignFrameConnectErrorMessage = {
        type: ForeignFrameMessageTypes.CONNECT_ERROR,
        code: String(
          Reflect.get(Object(Reflect.get(Object(error), 'normalized')), 'code') ??
            ForeignErrorCodes.CONTRACT_MISMATCH,
        ),
        message: String(Reflect.get(Object(error), 'message')),
      };

      frame.contentWindow?.postMessage(refusal, target);
      this.logger.warn('%s', refusal.message);

      if (this.settle) {
        this.settle.reject(error);
      } else {
        this.lose({ reason: IPCCloseReasons.TARGET_CLOSED, error });
      }

      return;
    }

    this.attach();
  }

  /**
   * Reads what the page stated in its handshake and compares its version with the list entry's. Answers the error that
   * refuses the page (`422 ipc.invalid` for a wrong shape, `409 foreign.contract_mismatch` for another version), or nothing.
   */
  private refuse(opts: { stated: unknown }): unknown {
    const { contractVersion, name, onContract } = this.opts;
    const { stated } = opts;

    try {
      const description = onContract?.({ contract: stated });

      if (contractVersion === undefined || description?.version === contractVersion) {
        return undefined;
      }

      return getError({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        messageCode: ForeignErrorCodes.CONTRACT_MISMATCH,
        message: `[ForeignFrame] "${name}" was built for contract "${description?.version ?? 'none'}" but the remote list states "${contractVersion}" | redeploy the remote or fix the list`,
      });
    } catch (error) {
      return error;
    }
  }

  /** The calls the old page never answered: a reload would leave them waiting for the timeout. */
  private failPending(): void {
    const ids = [...this.pending];

    this.pending.clear();

    for (const id of ids) {
      this.opts.transport.send({
        message: {
          type: IPCMessageTypes.ERROR,
          id,
          error: {
            statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
            code: IPCErrorCodes.CHANNEL_CLOSED,
            message: `[ForeignFrame] "${this.opts.name}" reloaded before it answered`,
          },
        },
      });
    }
  }

  private attach(): void {
    const { frame, origin, target } = this.opts;
    const channel = new MessageChannel();

    if (this.port) {
      this.failPending();
    }

    this.port?.close();

    const port = new PortIPCTransport({
      port: channel.port1,
      onPong: this.opts.heartbeat
        ? () => {
            this.unanswered = 0;
          }
        : undefined,
    });

    port.subscribe({
      handler: ({ message }) => {
        if (message.type === IPCMessageTypes.RESULT || message.type === IPCMessageTypes.ERROR) {
          this.pending.delete(message.id);
        }

        if (message.type === IPCMessageTypes.EMIT && this.rate.take()) {
          this.history.handle({ message });
        }

        this.opts.transport.send({ message });
      },
    });
    this.port = port;

    try {
      if (!frame.contentWindow) {
        throw getError({ message: 'the frame has no window' });
      }

      frame.contentWindow.postMessage(
        { type: ForeignFrameMessageTypes.CONNECTED, name: this.opts.name },
        target,
        [channel.port2],
      );
    } catch (error) {
      port.close();
      this.port = undefined;
      const unreachable = getError({
        statusCode: HTTP.ResultCodes.RS_5.BadGateway,
        messageCode: ForeignErrorCodes.FRAME_UNREACHABLE,
        message: `[ForeignFrame] "${this.opts.name}" could not be given the channel | check that the page stays on ${origin}`,
        cause: error,
      });

      if (this.settle) {
        this.settle.reject(unreachable);
      } else {
        this.lose({ reason: IPCCloseReasons.TARGET_CLOSED, error: unreachable });
      }

      return;
    }

    this.settle?.resolve();
    this.startBeat({ port });
  }

  private startBeat(opts: { port: PortIPCTransport }): void {
    const { heartbeat, frame } = this.opts;

    clearInterval(this.beat);
    this.unanswered = 0;

    if (!heartbeat) {
      return;
    }

    const limit = Math.max(2, Math.ceil(heartbeat.silenceGap / heartbeat.pingGap));

    const tick = (): void => {
      if (frame.ownerDocument.visibilityState === 'hidden') {
        return;
      }

      if (this.unanswered >= limit) {
        this.lose({
          reason: IPCCloseReasons.PING_TIMEOUT,
          error: getError({
            statusCode: HTTP.ResultCodes.RS_5.GatewayTimeout,
            messageCode: ForeignErrorCodes.FRAME_UNREACHABLE,
            message: `[ForeignFrame] "${this.opts.name}" stopped answering | check that the page is alive and calls ForeignFrame.connect`,
          }),
        });

        return;
      }

      this.unanswered += 1;
      opts.port.ping();
    };

    this.beat = setInterval(tick, heartbeat.pingGap);
    tick();
  }

  /** The frame is gone for good: stops everything, removes the iframe, tells the host, then closes the transport. */
  private lose(opts: { reason: TIPCCloseReason; error: unknown }): void {
    if (this.isClosed) {
      return;
    }

    const { transport, frame, onDisconnect } = this.opts;

    this.close({ isKeepingTransport: true });
    frame.remove();
    onDisconnect?.(opts);
    transport.close();
  }
}

/** Remotes that run in an iframe, for pages the host does not trust. */
export class ForeignFrame {
  /** A remote for the host's list; throws when `url` is not an http(s) URL or has the host's own origin. */
  static remote(opts: IForeignFrameRemoteOptions): IForeignRemote {
    const {
      name,
      url,
      contractVersion,
      timeout,
      rateLimit,
      leaveTimeout,
      sandbox,
      isFullyIsolated,
    } = opts;
    const connectTimeout = ForeignDurations.read({
      name,
      option: 'the connect timeout',
      value: opts.connectTimeout,
      fallback: ForeignDurations.CONNECT,
    });
    const pushInterval = opts.history?.use === true ? opts.history.pushInterval : undefined;

    const pushMs = ForeignDurations.read({
      name,
      option: 'the push interval',
      value: pushInterval,
      fallback: ForeignDurations.PUSH,
      isZeroAllowed: true,
    });
    const isRouting = opts.history?.use !== false;
    const ownHeartbeat = ForeignDurations.heartbeat({ name, heartbeat: opts.heartbeat });
    const origin = ForeignFrame.readOrigin({ name, url });
    const sandboxValue = [
      ...(isFullyIsolated ? ISOLATED_SANDBOX : BASE_SANDBOX),
      ...(sandbox ?? []).filter((item) => {
        return ForeignFrameSandboxes.isValid(item);
      }),
    ].join(' ');

    const provider = (): IForeignProvider => {
      let connection: FrameConnection | undefined;
      let frame: HTMLIFrameElement | undefined;

      return {
        isRelay: true,
        render: async (renderOptions: IForeignRenderOptions) => {
          const { dom, transport, basename, signal } = renderOptions;
          const resolvedLimit = renderOptions.rateLimit ?? rateLimit;

          if (!transport) {
            throw getError({
              statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
              messageCode: ForeignErrorCodes.HOST_MISSING,
              message: `[ForeignFrame] "${name}" needs the host to open a channel | give ForeignHostProvider an ipc server`,
            });
          }

          const element = dom.ownerDocument.createElement('iframe');

          element.style.cssText = 'border:0;width:100%;height:100%';
          element.setAttribute('title', name);
          element.setAttribute('referrerpolicy', 'no-referrer');
          ForeignFrame.style({ element, iframe: opts.iframe });
          element.setAttribute('sandbox', sandboxValue);
          frame = element;
          connection = new FrameConnection({
            name,
            origin,
            sender: isFullyIsolated ? 'null' : origin,
            target: isFullyIsolated ? '*' : origin,
            contractVersion,
            onContract: renderOptions.onContract,
            connectTimeout,
            frame: element,
            transport,
            basePath: basename ?? '/',
            rateLimit: resolvedLimit,
            pushGap: pushMs,
            isRouting,
            heartbeat: opts.heartbeat
              ? ownHeartbeat
              : ForeignDurations.heartbeat({ name, heartbeat: renderOptions.heartbeat }),
            onDisconnect: renderOptions.onDisconnect,
          });
          dom.append(element);
          element.setAttribute('src', url);

          try {
            await connection.ready({ signal });
          } catch (error) {
            connection.close();
            element.remove();
            throw error;
          }
        },
        destroy: () => {
          connection?.close();
          frame?.remove();
        },
      };
    };

    return {
      name,
      ...(contractVersion === undefined ? {} : { contractVersion }),
      ...(timeout === undefined ? {} : { timeout }),
      ...(rateLimit === undefined ? {} : { rateLimit }),
      ...(leaveTimeout === undefined ? {} : { leaveTimeout }),
      load: () => {
        return { default: provider };
      },
    };
  }

  private static style(opts: {
    element: HTMLIFrameElement;
    iframe: IForeignFrameIframeOptions | undefined;
  }): void {
    const { element, iframe } = opts;

    if (!iframe) {
      return;
    }

    const { style, className, id } = iframe;
    const attributes: Record<string, string | undefined> = {
      allow: iframe.allow,
      loading: iframe.loading,
      title: iframe.title,
      referrerpolicy: iframe.referrerPolicy,
    };
    const entries = Object.entries(attributes);

    for (const [name, value] of entries) {
      if (value !== undefined) {
        element.setAttribute(name, value);
      }
    }

    if (className !== undefined) {
      element.className = className;
    }

    if (id !== undefined) {
      element.id = id;
    }

    Object.assign(element.style, style);
  }

  private static readOrigin(opts: { name: string; url: string }): string {
    const { name, url } = opts;

    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.LIST_UNREADABLE,
        message: `[ForeignFrame] the url of "${name}" must be an http: or https: URL | give the address of the framed page`,
      });
    }

    const { origin } = new URL(url);

    if (origin === globalThis.location?.origin) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.LIST_UNREADABLE,
        message: `[ForeignFrame] "${name}" has the host's own origin | an untrusted page must live on another origin, and a framed page of the same origin escapes the sandbox`,
      });
    }

    return origin;
  }
}
