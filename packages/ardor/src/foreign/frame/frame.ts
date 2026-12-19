import { HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { type ApplicationError, getError } from '@venizia/ignis-inversion';
import { IPCErrorCodes, IPCMessageTypes, IPCRateLimits } from '../ipc/common/constants/index.ts';
import { IPCRateCounter } from '../ipc/channel/rate-limit.ts';
import { type IIPCTransport } from '../ipc/transports/transport.ts';
import type { TIPCRateLimit } from '../ipc/common/types.ts';
import { FrameHistory } from './history.ts';
import { PortIPCTransport } from '../ipc/transports/port.transport.ts';
import {
  ForeignErrorCodes,
  ForeignFrameMessageTypes,
  ForeignConnectTimeout,
  ForeignScopes,
  type IForeignFrameConnectErrorMessage,
  type IForeignProvider,
  type IForeignRemote,
  type IForeignRenderOptions,
} from '../wire/index.ts';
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
  /** The limit of calls and events the frame may send: 100 in each second when absent. */
  rateLimit?: TIPCRateLimit;
  /**
   * Leaves `allow-same-origin` out: the page has no origin at all, so no cookies and no storage, not even its own. Its
   * messages say origin `null`, which the host accepts only from this frame's window. Content you do not trust at all.
   * @default false
   */
  isFullyIsolated?: boolean;
  /** Permissions beyond the base: the frame can run scripts and keeps its own origin. */
  sandbox?: TForeignFrameSandbox[];
}

const ISOLATED_SANDBOX = ['allow-scripts', 'allow-forms'];

const BASE_SANDBOX = [...ISOLATED_SANDBOX, 'allow-same-origin'];

interface IConnectionOptions {
  name: string;
  origin: string;
  /** The origin the frame's messages state, and the one they are posted to: `'null'` and `'*'` for an isolated page. */
  sender: string;
  target: string;
  contractVersion: string | undefined;
  timeout: IDuration | undefined;
  connectTimeout: number;
  frame: HTMLIFrameElement;
  transport: IIPCTransport;
  basePath: string;
  rateLimit: TIPCRateLimit | undefined;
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
  private readonly pending = new Set<string>();
  private settle: { resolve: () => void; reject: (error: unknown) => void } | undefined;

  constructor(private readonly opts: IConnectionOptions) {
    this.history = new FrameHistory({
      basePath: opts.basePath,
      frame: opts.frame,
      send: ({ message }) => {
        this.port?.send({ message });
      },
    });
    this.rate = new IPCRateCounter({ rateLimit: opts.rateLimit ?? IPCRateLimits.DEFAULT });
    this.unsubscribe = opts.transport.subscribe({
      handler: ({ message }) => {
        if (message.type === IPCMessageTypes.INVOKE && this.port) {
          this.pending.add(message.id);
        }

        this.port?.send({ message });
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
        this.settle = undefined;
      };

      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        this.settle = undefined;
        reject(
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

  close(): void {
    if (this.isClosed) {
      return;
    }

    this.isClosed = true;
    this.settle?.reject(this.closedError());
    this.settle = undefined;
    globalThis.removeEventListener('message', this.listener);
    this.unsubscribe();
    this.history.close();
    this.port?.close();
    this.port = undefined;
    this.opts.transport.close();
  }

  private onMessage(opts: { event: MessageEvent }): void {
    const { event } = opts;
    const { sender, target, frame, contractVersion, name } = this.opts;

    if (event.origin !== sender || event.source !== frame.contentWindow) {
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

    const stated: unknown = Reflect.get(data, 'contractVersion');

    if (contractVersion !== undefined && stated !== contractVersion) {
      const error = getError({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        messageCode: ForeignErrorCodes.CONTRACT_MISMATCH,
        message: `[ForeignFrame] "${name}" was built for contract "${typeof stated === 'string' ? stated : 'none'}" but the remote list states "${contractVersion}" | redeploy the remote or fix the list`,
      });
      const refusal: IForeignFrameConnectErrorMessage = {
        type: ForeignFrameMessageTypes.CONNECT_ERROR,
        code: ForeignErrorCodes.CONTRACT_MISMATCH,
        message: error.message,
      };

      frame.contentWindow?.postMessage(refusal, target);
      this.failPending();
      this.port?.close();
      this.port = undefined;
      this.logger.warn('%s', error.message);
      this.settle?.reject(error);
      this.settle = undefined;

      return;
    }

    this.attach();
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

    const port = new PortIPCTransport({ port: channel.port1 });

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

      frame.contentWindow.postMessage({ type: ForeignFrameMessageTypes.CONNECTED }, target, [
        channel.port2,
      ]);
    } catch (error) {
      port.close();
      this.port = undefined;
      this.settle?.reject(
        getError({
          statusCode: HTTP.ResultCodes.RS_5.BadGateway,
          messageCode: ForeignErrorCodes.FRAME_UNREACHABLE,
          message: `[ForeignFrame] "${this.opts.name}" could not be given the channel | check that the page stays on ${origin}`,
          cause: error,
        }),
      );
      this.settle = undefined;

      return;
    }

    this.settle?.resolve();
    this.settle = undefined;
  }
}

/** Remotes that run in an iframe, for pages the host does not trust. */
export class ForeignFrame {
  /** A remote for the host's list; throws when `url` is not an http(s) URL or has the host's own origin. */
  static remote(opts: IForeignFrameRemoteOptions): IForeignRemote {
    const { name, url, contractVersion, timeout, rateLimit, sandbox, isFullyIsolated } = opts;
    const connectTimeout = ForeignConnectTimeout.read({ name, value: opts.connectTimeout });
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
        contractVersion,
        isRelay: true,
        render: async (renderOptions: IForeignRenderOptions) => {
          const { dom, transport, basename, timeout: resolved, signal } = renderOptions;
          const resolvedLimit = renderOptions.rateLimit ?? rateLimit;

          if (!transport) {
            throw getError({
              statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
              messageCode: ForeignErrorCodes.HOST_MISSING,
              message: `[ForeignFrame] "${name}" needs the host to open a channel | give ForeignHostProvider an ipc server`,
            });
          }

          const element = dom.ownerDocument.createElement('iframe');

          element.setAttribute('sandbox', sandboxValue);
          element.setAttribute('referrerpolicy', 'no-referrer');
          element.setAttribute('title', name);
          element.style.cssText = 'border:0;width:100%;height:100%';
          frame = element;
          connection = new FrameConnection({
            name,
            origin,
            sender: isFullyIsolated ? 'null' : origin,
            target: isFullyIsolated ? '*' : origin,
            contractVersion,
            timeout: timeout ?? resolved,
            connectTimeout,
            frame: element,
            transport,
            basePath: basename ?? '/',
            rateLimit: resolvedLimit,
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
      load: () => {
        return { default: provider };
      },
    };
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
